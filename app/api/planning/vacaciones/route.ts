import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { exigirAcceso } from '@/lib/permisosServer';
import { deVacacionesEn, esTablaVacacionesFaltante, hoyArgentina, sumarDias, vacacionesEntre } from '@/lib/vacaciones';

export const dynamic = 'force-dynamic';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const SIN_TABLA = 'Falta crear la tabla de vacaciones en la base (prisma/sql/20261204_vacaciones)';
const MSG_PERMISO = 'No tenés permiso para gestionar las vacaciones';

const periodoSchema = z
    .object({
        operatorId: z.string().min(1, 'Elegí a la persona'),
        desde: z.string().regex(FECHA, 'Fecha de inicio inválida'),
        hasta: z.string().regex(FECHA, 'Fecha de fin inválida'),
        observaciones: z.string().trim().max(500).nullish(),
    })
    .refine((d) => d.desde <= d.hasta, { message: 'La fecha de fin no puede ser anterior a la de inicio', path: ['hasta'] });

/**
 * GET /api/planning/vacaciones
 *   ?fecha=YYYY-MM-DD → quiénes están de vacaciones ese día (lo usa la Agenda para bloquearlos).
 *   ?desde=&hasta=    → períodos que tocan el rango (lo usa la planificación semanal para la disponibilidad).
 *   sin fecha         → períodos vigentes y futuros; con ?pasadas=1, también los de los últimos 90 días.
 */
export async function GET(req: Request) {
    const acceso = await exigirAcceso(req, ['planificacion.gestionar'], MSG_PERMISO);
    if (acceso instanceof NextResponse) return acceso;

    const url = new URL(req.url);
    const desde = url.searchParams.get('desde');
    const hasta = url.searchParams.get('hasta');
    if (desde || hasta) {
        if (!desde || !hasta || !FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) {
            return NextResponse.json({ error: 'Rango de fechas inválido' }, { status: 400 });
        }
        const periodos = await vacacionesEntre(desde, hasta);
        return NextResponse.json({ periodos });
    }

    const fecha = url.searchParams.get('fecha');
    if (fecha) {
        if (!FECHA.test(fecha)) return NextResponse.json({ error: 'Fecha inválida' }, { status: 400 });
        const mapa = await deVacacionesEn(fecha);
        return NextResponse.json({ deVacaciones: Array.from(mapa, ([operatorId, hasta]) => ({ operatorId, hasta })) });
    }

    const hoy = hoyArgentina();
    const desdeLista = url.searchParams.get('pasadas') === '1' ? sumarDias(hoy, -90) : hoy;
    try {
        const periodos = await prisma.vacacionPeriodo.findMany({
            where: { hasta: { gte: desdeLista } },
            include: { operator: { select: { nombreCompleto: true, activo: true } } },
            orderBy: [{ desde: 'asc' }, { createdAt: 'asc' }],
        });
        return NextResponse.json({
            hoy,
            periodos: periodos.map((p) => ({
                id: p.id,
                operatorId: p.operatorId,
                nombre: p.operator.nombreCompleto,
                activo: p.operator.activo,
                desde: p.desde,
                hasta: p.hasta,
                observaciones: p.observaciones,
                creadoPorNombre: p.creadoPorNombre,
                avisado: !!p.avisadoAt,
            })),
        });
    } catch (e) {
        if (esTablaVacacionesFaltante(e)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('[VACACIONES] listar', e);
        return NextResponse.json({ error: 'No se pudieron cargar las vacaciones' }, { status: 500 });
    }
}

/** POST /api/planning/vacaciones — carga un período. No se superpone con otro de la misma persona. */
export async function POST(req: Request) {
    const acceso = await exigirAcceso(req, ['planificacion.gestionar'], MSG_PERMISO);
    if (acceso instanceof NextResponse) return acceso;

    const parsed = periodoSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const d = parsed.data;

    try {
        const persona = await prisma.operator.findUnique({ where: { id: d.operatorId }, select: { nombreCompleto: true, activo: true } });
        if (!persona) return NextResponse.json({ error: 'La persona no existe' }, { status: 404 });
        if (!persona.activo) return NextResponse.json({ error: 'La persona está inactiva' }, { status: 400 });

        const superpuesto = await prisma.vacacionPeriodo.findFirst({
            where: { operatorId: d.operatorId, desde: { lte: d.hasta }, hasta: { gte: d.desde } },
            select: { desde: true, hasta: true },
        });
        if (superpuesto) {
            return NextResponse.json(
                { error: `${persona.nombreCompleto} ya tiene vacaciones del ${superpuesto.desde} al ${superpuesto.hasta}, que se superponen con estas fechas` },
                { status: 409 }
            );
        }

        const periodo = await prisma.vacacionPeriodo.create({
            data: {
                operatorId: d.operatorId,
                desde: d.desde,
                hasta: d.hasta,
                observaciones: d.observaciones || null,
                creadoPorId: acceso.userId,
                creadoPorNombre: acceso.nombre,
            },
        });
        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: 'CREATE',
            entity: 'VacacionPeriodo',
            entityId: periodo.id,
            newValue: { persona: persona.nombreCompleto, desde: d.desde, hasta: d.hasta },
        });
        return NextResponse.json({ periodo }, { status: 201 });
    } catch (e) {
        if (esTablaVacacionesFaltante(e)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('[VACACIONES] crear', e);
        return NextResponse.json({ error: 'No se pudieron guardar las vacaciones' }, { status: 500 });
    }
}

/** DELETE /api/planning/vacaciones?id= — borra un período. */
export async function DELETE(req: Request) {
    const acceso = await exigirAcceso(req, ['planificacion.gestionar'], MSG_PERMISO);
    if (acceso instanceof NextResponse) return acceso;

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Falta el período' }, { status: 400 });
    try {
        const periodo = await prisma.vacacionPeriodo.findUnique({ where: { id }, include: { operator: { select: { nombreCompleto: true } } } });
        if (!periodo) return NextResponse.json({ error: 'El período no existe' }, { status: 404 });
        await prisma.vacacionPeriodo.delete({ where: { id } });
        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: 'DELETE',
            entity: 'VacacionPeriodo',
            entityId: id,
            oldValue: { persona: periodo.operator.nombreCompleto, desde: periodo.desde, hasta: periodo.hasta },
        });
        return NextResponse.json({ ok: true });
    } catch (e) {
        if (esTablaVacacionesFaltante(e)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('[VACACIONES] borrar', e);
        return NextResponse.json({ error: 'No se pudieron borrar las vacaciones' }, { status: 500 });
    }
}
