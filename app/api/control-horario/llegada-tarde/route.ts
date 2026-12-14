import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { exigirAcceso } from '@/lib/permisosServer';
import { minutosEntre, type LlegadaTardeDia } from '@/lib/controlHorario';

export const dynamic = 'force-dynamic';

/**
 * Llegada tarde marcada al revisar el control horario: el operador registró un ingreso y la fichada GPS (u otro dato
 * que confirme quien revisa) muestra que llegó después. Una por operador y día. La usa el informe de desempeño.
 *   PUT    { operatorId, fecha, horaEsperada, horaLlegada, observacion? } → marca o corrige
 *   DELETE ?operatorId=&fecha=                                            → desmarca
 */

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MSG_PERMISO = 'Solo supervisores y administradores pueden usar el control horario.';
const SIN_TABLA = 'Las llegadas tarde no están disponibles: falta crear la tabla en la base (prisma/sql/20261214_llegada_tarde).';

const marcaSchema = z
    .object({
        operatorId: z.string().min(1),
        fecha: z.string().regex(FECHA, 'Fecha inválida'),
        horaEsperada: z.string().regex(HORA, 'Hora de ingreso registrada inválida (HH:mm)'),
        horaLlegada: z.string().regex(HORA, 'Hora de llegada inválida (HH:mm)'),
        observacion: z.string().trim().max(500).nullish(),
    })
    .refine((d) => (minutosEntre(d.horaEsperada, d.horaLlegada) ?? 0) > 0, { message: 'La llegada tiene que ser posterior al ingreso registrado', path: ['horaLlegada'] });

const borrarSchema = z.object({ operatorId: z.string().min(1), fecha: z.string().regex(FECHA, 'Fecha inválida') });

const sinTabla = (e: any) => e?.code === 'P2021';

const comoDia = (l: { horaEsperada: string; horaLlegada: string; minutos: number; observacion: string | null; marcadoPorNombre: string | null; updatedAt: Date }): LlegadaTardeDia => ({
    horaEsperada: l.horaEsperada,
    horaLlegada: l.horaLlegada,
    minutos: l.minutos,
    observacion: l.observacion,
    marcadoPorNombre: l.marcadoPorNombre,
    updatedAt: l.updatedAt.toISOString(),
});

export async function PUT(req: Request) {
    const acceso = await exigirAcceso(req, ['timesheets.control_horario'], MSG_PERMISO);
    if (acceso instanceof NextResponse) return acceso;
    const parsed = marcaSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const { operatorId, fecha, horaEsperada, horaLlegada } = parsed.data;
    const observacion = parsed.data.observacion || null;
    try {
        const persona = await prisma.operator.findUnique({ where: { id: operatorId }, select: { id: true } });
        if (!persona) return NextResponse.json({ error: 'La persona no existe' }, { status: 404 });
        const where = { operatorId_fecha: { operatorId, fecha } };
        const anterior = await prisma.llegadaTarde.findUnique({ where });
        const data = { horaEsperada, horaLlegada, minutos: minutosEntre(horaEsperada, horaLlegada)!, observacion, marcadoPorId: acceso.userId, marcadoPorNombre: acceso.nombre };
        const marca = await prisma.llegadaTarde.upsert({ where, create: { operatorId, fecha, ...data }, update: data });
        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: anterior ? 'UPDATE' : 'CREATE',
            entity: 'LLEGADA_TARDE',
            entityId: marca.id,
            oldValue: anterior,
            newValue: marca,
        });
        return NextResponse.json(comoDia(marca));
    } catch (error) {
        if (sinTabla(error)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('PUT llegada tarde', error);
        return NextResponse.json({ error: 'No se pudo marcar la llegada tarde' }, { status: 500 });
    }
}

export async function DELETE(req: Request) {
    const acceso = await exigirAcceso(req, ['timesheets.control_horario'], MSG_PERMISO);
    if (acceso instanceof NextResponse) return acceso;
    const { searchParams } = new URL(req.url);
    const parsed = borrarSchema.safeParse({ operatorId: searchParams.get('operatorId'), fecha: searchParams.get('fecha') });
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    try {
        const where = { operatorId_fecha: parsed.data };
        const anterior = await prisma.llegadaTarde.findUnique({ where });
        if (!anterior) return NextResponse.json({ ok: true });
        await prisma.llegadaTarde.delete({ where });
        await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'DELETE', entity: 'LLEGADA_TARDE', entityId: anterior.id, oldValue: anterior });
        return NextResponse.json({ ok: true });
    } catch (error) {
        if (sinTabla(error)) return NextResponse.json({ error: SIN_TABLA }, { status: 503 });
        console.error('DELETE llegada tarde', error);
        return NextResponse.json({ error: 'No se pudo quitar la llegada tarde' }, { status: 500 });
    }
}
