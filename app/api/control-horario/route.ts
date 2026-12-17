import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { puede } from '@/lib/permisosServer';
import { Prisma } from '@prisma/client';
import {
    horasEntre,
    horasTramos,
    round2,
    toMinutes,
    validarTramos,
    type AjusteDia,
    type ControlHorarioRow,
    type TramoDia,
    type TramoHorario,
} from '@/lib/controlHorario';

export const dynamic = 'force-dynamic';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_DIAS = 186;

const querySchema = z.object({
    from: z.string().regex(FECHA, 'Fecha desde inválida'),
    to: z.string().regex(FECHA, 'Fecha hasta inválida'),
    operatorId: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
});

const tramoSchema = z.object({
    ingreso: z.string().regex(HORA, 'Ingreso inválido (HH:mm)'),
    egreso: z.string().regex(HORA, 'Egreso inválido (HH:mm)'),
});

/** Un ajuste es un ingreso y un egreso, o varios tramos si la jornada es cortada. */
const ajusteSchema = z
    .object({
        operatorId: z.string().min(1),
        fecha: z.string().regex(FECHA, 'Fecha inválida'),
        horaIngreso: z.string().regex(HORA, 'Ingreso inválido (HH:mm)').optional(),
        horaEgreso: z.string().regex(HORA, 'Egreso inválido (HH:mm)').optional(),
        tramos: z.array(tramoSchema).min(1, 'Cargá al menos un tramo').max(6, 'Como máximo 6 tramos por jornada').optional(),
        observacion: z.string().trim().max(500).optional().nullable(),
    })
    .refine(d => (d.tramos && d.tramos.length > 0) || (d.horaIngreso && d.horaEgreso), { message: 'Completá ingreso y egreso' });

const borrarSchema = z.object({
    operatorId: z.string().min(1),
    fecha: z.string().regex(FECHA, 'Fecha inválida'),
});

function forbidden() {
    return NextResponse.json({ error: 'Solo supervisores y administradores pueden usar el control horario.' }, { status: 403 });
}

/** La tabla de ajustes todavía no existe en la base (falta aplicar el esquema). */
function isMissingTable(err: any) {
    return err?.code === 'P2021' || /does not exist/i.test(err?.message || '');
}

const SIN_TABLA = 'Los ajustes no están disponibles: falta crear la tabla ControlHorarioAjuste en la base de datos.';
const SIN_TRAMOS = 'Los ajustes con jornada cortada no están disponibles: falta crear la columna de tramos en la base (prisma/sql/20261217_ajuste_tramos).';

/** Falta la columna tramos (código desplegado antes que la migración). */
function isMissingTramos(err: any) {
    return err?.code === 'P2022' || (/column/i.test(err?.message || '') && /tramos/i.test(err?.message || ''));
}

/** Columnas del ajuste, sin `tramos` si la columna todavía no existe. */
const ajusteSelect = (conTramos: boolean) => ({
    id: true, operatorId: true, fecha: true, horaIngreso: true, horaEgreso: true, horas: true,
    observacion: true, ajustadoPorId: true, ajustadoPorNombre: true, createdAt: true, updatedAt: true,
    ...(conTramos ? { tramos: true } : {}),
});

/** Lee los tramos guardados (JSON) y descarta lo que no tenga forma de tramo. */
function leerTramos(v: unknown): TramoHorario[] | null {
    if (!Array.isArray(v)) return null;
    const t = v.filter((x): x is TramoHorario => !!x && typeof x.ingreso === 'string' && typeof x.egreso === 'string');
    return t.length > 1 ? t.map(x => ({ ingreso: x.ingreso, egreso: x.egreso })) : null;
}

function comoAjuste(a: { horaIngreso: string; horaEgreso: string; horas: number; tramos?: unknown; observacion: string | null; ajustadoPorNombre: string | null; updatedAt: Date }): AjusteDia {
    return {
        horaIngreso: a.horaIngreso,
        horaEgreso: a.horaEgreso,
        horas: a.horas,
        tramos: leerTramos(a.tramos),
        observacion: a.observacion,
        ajustadoPorNombre: a.ajustadoPorNombre,
        updatedAt: a.updatedAt.toISOString(),
    };
}

const porIngreso = (a: TramoDia, b: TramoDia) => (toMinutes(a.ingreso) ?? 9999) - (toMinutes(b.ingreso) ?? 9999);

function minHora(a: string | null, b: string | null): string | null {
    const ma = toMinutes(a), mb = toMinutes(b);
    if (ma === null) return b;
    if (mb === null) return a;
    return mb < ma ? b : a;
}

function maxHora(a: string | null, b: string | null): string | null {
    const ma = toMinutes(a), mb = toMinutes(b);
    if (ma === null) return b;
    if (mb === null) return a;
    return mb > ma ? b : a;
}

export async function GET(req: Request) {
    if (!(await puede(req, 'timesheets.control_horario'))) return forbidden();

    const { searchParams } = new URL(req.url);
    const parsed = querySchema.safeParse({
        from: searchParams.get('from') ?? undefined,
        to: searchParams.get('to') ?? undefined,
        operatorId: searchParams.get('operatorId') || undefined,
        projectId: searchParams.get('projectId') || undefined,
    });
    if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Parámetros inválidos' }, { status: 400 });
    }
    const { from, to, operatorId, projectId } = parsed.data;
    if (from > to) return NextResponse.json({ error: 'La fecha desde es posterior a la fecha hasta.' }, { status: 400 });
    const dias = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
    if (dias > MAX_DIAS) return NextResponse.json({ error: 'El período no puede superar los 6 meses.' }, { status: 400 });

    try {
        const fechaFilter = { gte: from, lte: to };

        // Con filtro de proyecto se muestran los días de los operadores que trabajaron
        // en ese proyecto, pero con el día completo (el control horario es por jornada).
        let operatorDays: Set<string> | null = null;
        if (projectId) {
            const [te, fi] = await Promise.all([
                prisma.timeEntry.findMany({
                    where: { fecha: fechaFilter, projectId, deviceId: null, isDevolucion: false, ...(operatorId ? { operatorId } : {}) },
                    select: { operatorId: true, fecha: true },
                }),
                prisma.fichada.findMany({
                    where: { fecha: fechaFilter, projectId, ...(operatorId ? { operatorId } : {}) },
                    select: { operatorId: true, fecha: true },
                }),
            ]);
            operatorDays = new Set([...te, ...fi].map(e => `${e.operatorId}|${e.fecha}`));
        }

        const operatorIds = operatorDays ? Array.from(new Set(Array.from(operatorDays).map(k => k.split('|')[0]))) : null;
        const opFilter = operatorId ? { operatorId } : operatorIds ? { operatorId: { in: operatorIds } } : {};

        const [entries, fichadas] = await Promise.all([
            // Registro de tiempos: carga manual (las fichadas viejas guardadas en TimeEntry tienen deviceId)
            prisma.timeEntry.findMany({
                where: { fecha: fechaFilter, deviceId: null, isDevolucion: false, ...opFilter },
                select: {
                    operatorId: true, fecha: true, horaIngreso: true, horaEgreso: true, horasTrabajadas: true,
                    isExtra: true, causaRegistro: true,
                    operator: { select: { nombreCompleto: true } },
                    project: { select: { nombre: true } },
                },
            }),
            prisma.fichada.findMany({
                where: { fecha: fechaFilter, ...opFilter },
                select: {
                    operatorId: true, fecha: true, horaIngreso: true, horaEgreso: true,
                    operator: { select: { nombreCompleto: true } },
                    project: { select: { nombre: true } },
                },
            }),
        ]);

        let ajustesDisponibles = true;
        let tramosDisponibles = true;
        let ajustes: { operatorId: string; fecha: string; horaIngreso: string; horaEgreso: string; horas: number; tramos?: unknown; observacion: string | null; ajustadoPorNombre: string | null; updatedAt: Date }[] = [];
        try {
            try {
                ajustes = await prisma.controlHorarioAjuste.findMany({ where: { fecha: fechaFilter, ...opFilter }, select: ajusteSelect(true) });
            } catch (err) {
                if (!isMissingTramos(err)) throw err;
                tramosDisponibles = false;
                ajustes = await prisma.controlHorarioAjuste.findMany({ where: { fecha: fechaFilter, ...opFilter }, select: ajusteSelect(false) });
            }
        } catch (err) {
            if (!isMissingTable(err)) throw err;
            ajustesDisponibles = false;
        }

        // Llegadas tarde marcadas (sin la tabla, el cruce funciona igual y no se pueden marcar)
        let llegadasDisponibles = true;
        let llegadas: Awaited<ReturnType<typeof prisma.llegadaTarde.findMany>> = [];
        try {
            llegadas = await prisma.llegadaTarde.findMany({ where: { fecha: fechaFilter, ...opFilter } });
        } catch (err) {
            if (!isMissingTable(err)) throw err;
            llegadasDisponibles = false;
        }

        const rows = new Map<string, ControlHorarioRow & { _proyectos: Set<string> }>();
        const getRow = (opId: string, fecha: string, nombre: string) => {
            const key = `${opId}|${fecha}`;
            let row = rows.get(key);
            if (!row) {
                row = { key, operatorId: opId, operatorName: nombre, fecha, proyectos: [], registro: null, gps: null, ajuste: null, llegadaTarde: null, _proyectos: new Set() };
                rows.set(key, row);
            }
            return row;
        };
        const incluir = (opId: string, fecha: string) => !operatorDays || operatorDays.has(`${opId}|${fecha}`);

        for (const e of entries) {
            if (!incluir(e.operatorId, e.fecha)) continue;
            const row = getRow(e.operatorId, e.fecha, e.operator?.nombreCompleto || 'Sin nombre');
            const r = row.registro ?? (row.registro = { ingreso: null, egreso: null, horas: 0, horasExtra: 0, registros: 0, causas: [], tramos: [] });
            r.ingreso = minHora(r.ingreso, e.horaIngreso);
            r.egreso = maxHora(r.egreso, e.horaEgreso);
            r.horas = round2(r.horas + (e.horasTrabajadas || 0));
            if (e.isExtra) r.horasExtra = round2(r.horasExtra + (e.horasTrabajadas || 0));
            r.registros++;
            r.tramos.push({ ingreso: e.horaIngreso, egreso: e.horaEgreso, horas: round2(e.horasTrabajadas || 0), proyecto: e.project?.nombre || null, extra: e.isExtra });
            if (e.causaRegistro && !r.causas.includes(e.causaRegistro)) r.causas.push(e.causaRegistro);
            if (e.project?.nombre) row._proyectos.add(e.project.nombre);
        }

        for (const f of fichadas) {
            if (!incluir(f.operatorId, f.fecha)) continue;
            const row = getRow(f.operatorId, f.fecha, f.operator?.nombreCompleto || 'Sin nombre');
            const g = row.gps ?? (row.gps = { ingreso: null, egreso: null, horas: 0, fichadas: 0, abierta: false, tramos: [] });
            g.ingreso = minHora(g.ingreso, f.horaIngreso);
            g.tramos.push({ ingreso: f.horaIngreso, egreso: f.horaEgreso, horas: f.horaEgreso ? horasEntre(f.horaIngreso, f.horaEgreso) : 0, proyecto: f.project?.nombre || 'Base / Empresa' });
            if (f.horaEgreso) {
                g.egreso = maxHora(g.egreso, f.horaEgreso);
                g.horas = round2(g.horas + horasEntre(f.horaIngreso, f.horaEgreso));
            } else {
                g.abierta = true;
            }
            g.fichadas++;
            row._proyectos.add(f.project?.nombre || 'Base / Empresa');
        }

        for (const a of ajustes) {
            const row = rows.get(`${a.operatorId}|${a.fecha}`);
            // Un ajuste sin registro ni fichada (datos borrados) no tiene fila que completar
            if (!row) continue;
            row.ajuste = comoAjuste(a);
        }

        for (const l of llegadas) {
            const row = rows.get(`${l.operatorId}|${l.fecha}`);
            if (!row) continue;
            row.llegadaTarde = {
                horaEsperada: l.horaEsperada,
                horaLlegada: l.horaLlegada,
                minutos: l.minutos,
                observacion: l.observacion,
                marcadoPorNombre: l.marcadoPorNombre,
                updatedAt: l.updatedAt.toISOString(),
            };
        }

        const result: ControlHorarioRow[] = Array.from(rows.values())
            .map(({ _proyectos, ...row }) => {
                row.registro?.tramos.sort(porIngreso);
                row.gps?.tramos.sort(porIngreso);
                return { ...row, proyectos: Array.from(_proyectos).sort() };
            })
            .sort((a, b) => a.operatorName.localeCompare(b.operatorName, 'es') || a.fecha.localeCompare(b.fecha));

        return NextResponse.json({ rows: result, ajustesDisponibles, tramosDisponibles, llegadasDisponibles });
    } catch (error: any) {
        console.error('GET control-horario', error);
        return NextResponse.json({ error: error?.message || 'No se pudo cargar el control horario' }, { status: 500 });
    }
}

/** Guarda (crea o reemplaza) el ajuste de un operador para un día. */
export async function PUT(req: Request) {
    if (!(await puede(req, 'timesheets.control_horario'))) return forbidden();
    const userId = req.headers.get('x-user-id');

    const parsed = ajusteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    }
    const { operatorId, fecha } = parsed.data;
    const observacion = parsed.data.observacion || null;
    const tramos: TramoHorario[] = parsed.data.tramos?.length
        ? parsed.data.tramos
        : [{ ingreso: parsed.data.horaIngreso!, egreso: parsed.data.horaEgreso! }];
    const invalido = validarTramos(tramos);
    if (invalido) return NextResponse.json({ error: `${invalido}.` }, { status: 400 });

    try {
        const user = userId ? await prisma.operator.findUnique({ where: { id: userId }, select: { nombreCompleto: true } }) : null;
        const horas = horasTramos(tramos);
        const where = { operatorId_fecha: { operatorId, fecha } };
        const cortada = tramos.length > 1;
        const base = {
            horaIngreso: tramos[0].ingreso,
            horaEgreso: tramos[tramos.length - 1].egreso,
            horas,
            observacion,
            ajustadoPorId: userId,
            ajustadoPorNombre: user?.nombreCompleto || null,
        };

        const guardar = async (conTramos: boolean) => {
            const anterior = await prisma.controlHorarioAjuste.findUnique({ where, select: ajusteSelect(conTramos) });
            const data = conTramos ? { ...base, tramos: cortada ? (tramos as unknown as Prisma.InputJsonValue) : Prisma.DbNull } : base;
            const ajuste = await prisma.controlHorarioAjuste.upsert({
                where,
                create: { operatorId, fecha, ...data },
                update: data,
                select: ajusteSelect(conTramos),
            });
            return { anterior, ajuste };
        };

        let resultado: Awaited<ReturnType<typeof guardar>>;
        try {
            resultado = await guardar(true);
        } catch (err) {
            // Sin la columna de tramos se puede guardar igual un ajuste de un solo tramo
            if (!isMissingTramos(err)) throw err;
            if (cortada) return NextResponse.json({ error: SIN_TRAMOS }, { status: 503 });
            resultado = await guardar(false);
        }
        const { anterior, ajuste } = resultado;

        await logAudit({
            userId: userId || undefined,
            userName: user?.nombreCompleto,
            action: anterior ? 'UPDATE' : 'CREATE',
            entity: 'CONTROL_HORARIO',
            entityId: ajuste.id,
            oldValue: anterior,
            newValue: ajuste,
        });

        return NextResponse.json(comoAjuste(ajuste));
    } catch (error: any) {
        if (isMissingTable(error)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('PUT control-horario', error);
        return NextResponse.json({ error: error?.message || 'No se pudo guardar el ajuste' }, { status: 500 });
    }
}

/** Quita el ajuste de un operador para un día. */
export async function DELETE(req: Request) {
    if (!(await puede(req, 'timesheets.control_horario'))) return forbidden();
    const userId = req.headers.get('x-user-id');

    const { searchParams } = new URL(req.url);
    const parsed = borrarSchema.safeParse({ operatorId: searchParams.get('operatorId'), fecha: searchParams.get('fecha') });
    if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    }

    try {
        const where = { operatorId_fecha: parsed.data };
        const anterior = await prisma.controlHorarioAjuste
            .findUnique({ where, select: ajusteSelect(true) })
            .catch(err => {
                if (!isMissingTramos(err)) throw err;
                return prisma.controlHorarioAjuste.findUnique({ where, select: ajusteSelect(false) });
            });
        if (!anterior) return NextResponse.json({ ok: true });
        await prisma.controlHorarioAjuste.delete({ where });

        const user = userId ? await prisma.operator.findUnique({ where: { id: userId }, select: { nombreCompleto: true } }) : null;
        await logAudit({
            userId: userId || undefined,
            userName: user?.nombreCompleto,
            action: 'DELETE',
            entity: 'CONTROL_HORARIO',
            entityId: anterior.id,
            oldValue: anterior,
        });
        return NextResponse.json({ ok: true });
    } catch (error: any) {
        if (isMissingTable(error)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('DELETE control-horario', error);
        return NextResponse.json({ error: error?.message || 'No se pudo quitar el ajuste' }, { status: 500 });
    }
}
