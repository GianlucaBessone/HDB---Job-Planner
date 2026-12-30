import { esFinDeSemana } from '@/lib/feriados';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { puede } from '@/lib/permisosServer';
import { Prisma } from '@prisma/client';
import {
    causaANovedad,
    fechasDelPeriodo,
    horasEntre,
    horasTramos,
    round2,
    toMinutes,
    validarTramos,
    type ControlHorarioRow,
    type TramoDia,
    type TramoHorario,
} from '@/lib/controlHorario';
import { ajusteSelect, comoAjuste, comoLlegadaTarde, comoNovedad, faltaColumna, faltaTabla } from '@/lib/controlHorarioServer';

export const dynamic = 'force-dynamic';

/**
 * Control horario por operador y día.
 *   GET    ?from=&to=&operatorId?&projectId?  → registro, fichada GPS, jornada controlada, novedades y llegadas tarde
 *   PUT    { operatorId, fecha, horaIngreso/horaEgreso | tramos, observacion? } → ajuste de horario (compatibilidad;
 *          la vista guarda la jornada completa con PUT /api/control-horario/dia)
 *   DELETE ?operatorId=&fecha=                                              → quita el ajuste
 */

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

const SIN_TABLA = 'Los ajustes no están disponibles: falta crear la tabla ControlHorarioAjuste en la base de datos.';
const SIN_TRAMOS = 'Los ajustes con jornada cortada no están disponibles: falta crear la columna de tramos en la base (prisma/sql/20261217_ajuste_tramos).';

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

const PROYECTO_SELECT = { select: { id: true, nombre: true, codigoProyecto: true, cliente: true, client: { select: { nombre: true } } } } as const;

type ProyectoLeido = { id: string; nombre: string; codigoProyecto: string | null; cliente: string | null; client: { nombre: string } | null } | null;

const clienteDe = (p: ProyectoLeido) => p?.client?.nombre || p?.cliente || null;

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
                    project: PROYECTO_SELECT,
                },
            }),
            prisma.fichada.findMany({
                where: { fecha: fechaFilter, ...opFilter },
                select: {
                    operatorId: true, fecha: true, horaIngreso: true, horaEgreso: true,
                    operator: { select: { nombreCompleto: true } },
                    project: PROYECTO_SELECT,
                },
            }),
        ]);

        // Ajustes: si faltan las columnas nuevas (tramos, horas extra) se leen sin ellas
        let ajustesDisponibles = true;
        let columnasNuevas = true;
        let ajustes: { operatorId: string; fecha: string; horaIngreso: string; horaEgreso: string; horas: number; tramos?: unknown; horasExtra?: number | null; observacion: string | null; ajustadoPorNombre: string | null; updatedAt: Date }[] = [];
        try {
            try {
                ajustes = await prisma.controlHorarioAjuste.findMany({ where: { fecha: fechaFilter, ...opFilter }, select: ajusteSelect(true) });
            } catch (err) {
                if (!faltaColumna(err)) throw err;
                columnasNuevas = false;
                ajustes = await prisma.controlHorarioAjuste.findMany({ where: { fecha: fechaFilter, ...opFilter }, select: ajusteSelect(false) });
            }
        } catch (err) {
            if (!faltaTabla(err)) throw err;
            ajustesDisponibles = false;
        }

        // Llegadas tarde y novedades: sin la tabla, el cruce funciona igual y no se pueden marcar
        let llegadasDisponibles = true;
        let llegadas: Awaited<ReturnType<typeof prisma.llegadaTarde.findMany>> = [];
        try {
            llegadas = await prisma.llegadaTarde.findMany({ where: { fecha: fechaFilter, ...opFilter } });
        } catch (err) {
            if (!faltaTabla(err)) throw err;
            llegadasDisponibles = false;
        }

        let novedadesDisponibles = true;
        let novedades: { operatorId: string; fecha: string; tipo: string; horasPagables: number; observacion: string | null; marcadoPorNombre: string | null; updatedAt: Date; operator: { nombreCompleto: string } | null }[] = [];
        try {
            novedades = await prisma.controlHorarioNovedad.findMany({
                where: { fecha: fechaFilter, ...opFilter },
                include: { operator: { select: { nombreCompleto: true } } },
            });
        } catch (err) {
            if (!faltaTabla(err)) throw err;
            novedadesDisponibles = false;
        }

        // Vacaciones cargadas que se superponen con el período
        const vacaciones = await prisma.vacacionPeriodo.findMany({
            where: { desde: { lte: to }, hasta: { gte: from }, ...opFilter },
            select: { operatorId: true, desde: true, hasta: true, operator: { select: { nombreCompleto: true } } },
        });

        const rows = new Map<string, ControlHorarioRow & { _proyectos: Set<string> }>();
        const getRow = (opId: string, fecha: string, nombre: string) => {
            const key = `${opId}|${fecha}`;
            let row = rows.get(key);
            if (!row) {
                row = { key, operatorId: opId, operatorName: nombre, fecha, proyectos: [], registro: null, gps: null, ajuste: null, llegadaTarde: null, novedad: null, vacaciones: false, _proyectos: new Set() };
                rows.set(key, row);
            }
            return row;
        };
        const incluir = (opId: string, fecha: string) => !operatorDays || operatorDays.has(`${opId}|${fecha}`);

        for (const e of entries) {
            if (!incluir(e.operatorId, e.fecha)) continue;
            const row = getRow(e.operatorId, e.fecha, e.operator?.nombreCompleto || 'Sin nombre');
            const r = row.registro ?? (row.registro = { ingreso: null, egreso: null, horas: 0, horasExtra: 0, registros: 0, causas: [], novedades: [], tramos: [] });
            r.registros++;
            const horas = round2(e.horasTrabajadas || 0);

            // Falta, permiso, carpeta médica…: es una novedad, no horas trabajadas
            const tipoNovedad = !e.project ? causaANovedad(e.causaRegistro) : null;
            if (tipoNovedad) {
                r.novedades!.push({ causa: e.causaRegistro!, tipo: tipoNovedad, horas });
                continue;
            }

            r.ingreso = minHora(r.ingreso, e.horaIngreso);
            r.egreso = maxHora(r.egreso, e.horaEgreso);
            r.horas = round2(r.horas + horas);
            if (e.isExtra) r.horasExtra = round2(r.horasExtra + horas);
            if (e.causaRegistro && !e.project && !r.causas.includes(e.causaRegistro)) r.causas.push(e.causaRegistro);
            const proyecto = e.project?.nombre || e.causaRegistro || null;
            r.tramos.push({
                ingreso: e.horaIngreso,
                egreso: e.horaEgreso,
                horas,
                proyecto,
                projectId: e.project?.id ?? null,
                codigoProyecto: e.project?.codigoProyecto ?? null,
                cliente: clienteDe(e.project),
                extra: e.isExtra,
            });
            if (proyecto) row._proyectos.add(proyecto);
        }

        for (const f of fichadas) {
            if (!incluir(f.operatorId, f.fecha)) continue;
            const row = getRow(f.operatorId, f.fecha, f.operator?.nombreCompleto || 'Sin nombre');
            const g = row.gps ?? (row.gps = { ingreso: null, egreso: null, horas: 0, fichadas: 0, abierta: false, tramos: [] });
            g.ingreso = minHora(g.ingreso, f.horaIngreso);
            g.tramos.push({
                ingreso: f.horaIngreso,
                egreso: f.horaEgreso,
                horas: f.horaEgreso ? horasEntre(f.horaIngreso, f.horaEgreso) : 0,
                proyecto: f.project?.nombre || 'Base / Empresa',
                projectId: f.project?.id ?? null,
                codigoProyecto: f.project?.codigoProyecto ?? null,
                cliente: clienteDe(f.project),
            });
            if (f.horaEgreso) {
                g.egreso = maxHora(g.egreso, f.horaEgreso);
                g.horas = round2(g.horas + horasEntre(f.horaIngreso, f.horaEgreso));
            } else {
                g.abierta = true;
            }
            g.fichadas++;
            row._proyectos.add(f.project?.nombre || 'Base / Empresa');
        }

        // Las novedades y las vacaciones crean el día aunque no haya registro ni fichada (por ejemplo, una falta)
        for (const n of novedades) {
            if (!incluir(n.operatorId, n.fecha)) continue;
            const row = getRow(n.operatorId, n.fecha, n.operator?.nombreCompleto || 'Sin nombre');
            row.novedad = comoNovedad(n);
        }

        for (const v of vacaciones) {
            const desde = v.desde > from ? v.desde : from;
            const hasta = v.hasta < to ? v.hasta : to;
            for (const fecha of fechasDelPeriodo(desde, hasta)) {
                if (!incluir(v.operatorId, fecha)) continue;
                // Un fin de semana de vacaciones sin otros datos no tiene nada que controlar ni pagar
                if (esFinDeSemana(fecha) && !rows.has(`${v.operatorId}|${fecha}`)) continue;
                getRow(v.operatorId, fecha, v.operator?.nombreCompleto || 'Sin nombre').vacaciones = true;
            }
        }

        // Un control vale aunque ese día no haya registro ni fichada (por ejemplo, olvidó cargar las horas):
        // si no se mostrara, esas horas quedarían fuera de la liquidación
        const nombres = new Map(Array.from(rows.values()).map(r => [r.operatorId, r.operatorName]));
        const sinNombre = Array.from(new Set([...ajustes, ...llegadas].map(x => x.operatorId))).filter(id => !nombres.has(id));
        if (sinNombre.length > 0) {
            const personas = await prisma.operator.findMany({ where: { id: { in: sinNombre } }, select: { id: true, nombreCompleto: true } });
            personas.forEach(p => nombres.set(p.id, p.nombreCompleto));
        }
        for (const a of ajustes) {
            if (!incluir(a.operatorId, a.fecha)) continue;
            getRow(a.operatorId, a.fecha, nombres.get(a.operatorId) || 'Sin nombre').ajuste = comoAjuste(a);
        }
        for (const l of llegadas) {
            if (!incluir(l.operatorId, l.fecha)) continue;
            getRow(l.operatorId, l.fecha, nombres.get(l.operatorId) || 'Sin nombre').llegadaTarde = comoLlegadaTarde(l);
        }

        const result: ControlHorarioRow[] = Array.from(rows.values())
            .map(({ _proyectos, ...row }) => {
                row.registro?.tramos.sort(porIngreso);
                row.gps?.tramos.sort(porIngreso);
                return { ...row, proyectos: Array.from(_proyectos).sort() };
            })
            .sort((a, b) => a.operatorName.localeCompare(b.operatorName, 'es') || a.fecha.localeCompare(b.fecha));

        return NextResponse.json({
            rows: result,
            ajustesDisponibles,
            tramosDisponibles: columnasNuevas,
            extrasDisponibles: columnasNuevas,
            novedadesDisponibles,
            llegadasDisponibles,
        });
    } catch (error: any) {
        console.error('GET control-horario', error);
        return NextResponse.json({ error: error?.message || 'No se pudo cargar el control horario' }, { status: 500 });
    }
}

/** Guarda (crea o reemplaza) el horario ajustado de un operador para un día. Mantiene las horas extra controladas. */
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

        const guardar = async (completo: boolean) => {
            const anterior = await prisma.controlHorarioAjuste.findUnique({ where, select: ajusteSelect(completo) });
            const data = completo ? { ...base, tramos: cortada ? (tramos as unknown as Prisma.InputJsonValue) : Prisma.DbNull } : base;
            const ajuste = await prisma.controlHorarioAjuste.upsert({
                where,
                create: { operatorId, fecha, ...data },
                update: data,
                select: ajusteSelect(completo),
            });
            return { anterior, ajuste };
        };

        let resultado: Awaited<ReturnType<typeof guardar>>;
        try {
            resultado = await guardar(true);
        } catch (err) {
            // Sin las columnas nuevas se puede guardar igual un ajuste de un solo tramo
            if (!faltaColumna(err)) throw err;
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
        if (faltaTabla(error)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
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
                if (!faltaColumna(err)) throw err;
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
        if (faltaTabla(error)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('DELETE control-horario', error);
        return NextResponse.json({ error: error?.message || 'No se pudo quitar el ajuste' }, { status: 500 });
    }
}
