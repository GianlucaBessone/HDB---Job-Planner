import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { exigirAcceso, type AccesoSesion } from '@/lib/permisosServer';
import { puedeEditarHorasOt, SIN_PERMISO_HORAS_OT } from '@/lib/ot/permisos';
import { ErrorHorasOt, moverRegistros, registrosDeOrden } from '@/lib/ot/horasServer';

export const dynamic = 'force-dynamic';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const schema = z.object({
    accion: z.enum(['traer', 'quitar', 'sin_orden']),
    ids: z.array(z.string().min(1).max(64)).min(1, 'Elegí al menos un registro').max(3000).transform((l) => Array.from(new Set(l))),
    reemplazar: z.boolean().default(false),
});

async function ordenEditable(acceso: AccesoSesion, id: string) {
    const ot = await prisma.ordenTrabajo.findUnique({ where: { id }, select: { id: true, numeroOT: true, proyectoId: true, estado: true, responsableId: true } });
    if (!ot) return NextResponse.json({ error: 'Orden de trabajo no encontrada' }, { status: 404 });
    if (!puedeEditarHorasOt(acceso, ot)) return NextResponse.json({ error: SIN_PERMISO_HORAS_OT }, { status: 403 });
    if (ot.estado === 'CERRADA') return NextResponse.json({ error: 'La orden ya está cerrada' }, { status: 400 });
    return ot;
}

/** Horas del proyecto que ya están en la orden o que todavía no están en ninguna. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const ot = await ordenEditable(acceso, (await params).id);
    if (ot instanceof NextResponse) return ot;
    const rango = z.object({ desde: fecha, hasta: fecha }).safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!rango.success) return NextResponse.json({ error: 'Indicá desde y hasta qué fecha' }, { status: 400 });
    return NextResponse.json(await registrosDeOrden(ot, rango.data.desde, rango.data.hasta), { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const ot = await ordenEditable(acceso, (await params).id);
    if (ot instanceof NextResponse) return ot;
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const { accion, ids, reemplazar } = parsed.data;
    try {
        const cantidad = await moverRegistros(ot, ids, accion, reemplazar);
        await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'UPDATE', entity: 'ORDEN_TRABAJO', entityId: ot.id, newValue: { horasDelRegistro: accion, registros: ids, reemplazar } });
        return NextResponse.json({ cantidad });
    } catch (e) {
        if (e instanceof ErrorHorasOt) return NextResponse.json({ error: e.message }, { status: e.status });
        console.error('Error en ordenes-trabajo/registros:', e);
        return NextResponse.json({ error: 'No se pudieron pasar las horas' }, { status: 500 });
    }
}
