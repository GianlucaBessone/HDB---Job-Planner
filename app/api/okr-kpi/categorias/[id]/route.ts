import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { categoriaEdicionEsquema, mensajeZod } from '@/lib/okr/esquemas';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Renombrar, ordenar o activar/desactivar. Una desactivada no se ofrece para indicadores nuevos. */
export async function PUT(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const parsed = categoriaEdicionEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const existing = await prisma.kpiCategoria.findUnique({ where: { id: params.id } });
        if (!existing) return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });
        const categoria = await prisma.kpiCategoria.update({ where: { id: params.id }, data: parsed.data });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'KPI_CATEGORIA', entityId: categoria.id, oldValue: existing, newValue: categoria });
        return NextResponse.json(categoria);
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return NextResponse.json({ error: 'Ya hay una categoría con ese nombre' }, { status: 409 });
        }
        console.error('Error updating KPI category:', error);
        return NextResponse.json({ error: 'No se pudo guardar la categoría' }, { status: 500 });
    }
}

/** Borrar: solo si ningún indicador (ni dado de baja) la usa; si no, desactivarla. */
export async function DELETE(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const categoria = await prisma.kpiCategoria.findUnique({ where: { id: params.id }, include: { _count: { select: { kpis: true } } } });
        if (!categoria) return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });
        const usos = categoria._count.kpis;
        if (usos > 0) {
            return NextResponse.json({ error: `La ${usos === 1 ? 'usa un indicador' : `usan ${usos} indicadores`}: desactivala en vez de borrarla` }, { status: 409 });
        }
        await prisma.kpiCategoria.delete({ where: { id: params.id } });
        const { _count, ...datos } = categoria;
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'DELETE', entity: 'KPI_CATEGORIA', entityId: params.id, oldValue: datos });
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error deleting KPI category:', error);
        return NextResponse.json({ error: 'No se pudo borrar la categoría' }, { status: 500 });
    }
}
