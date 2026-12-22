import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { categoriaEsquema, mensajeZod } from '@/lib/okr/esquemas';
import type { CategoriaFila } from '@/lib/okr/tipos';

export const dynamic = 'force-dynamic';

/** Categorías de indicadores con cuántos indicadores usan cada una. Las desactivadas también vienen (`activa`). */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const filas = await prisma.kpiCategoria.findMany({
            select: { id: true, nombre: true, orden: true, activa: true, _count: { select: { kpis: { where: { eliminadoEn: null } } } } },
            orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
        });
        const categorias: CategoriaFila[] = filas.map(f => ({ id: f.id, nombre: f.nombre, orden: f.orden, activa: f.activa, usos: f._count.kpis }));
        return NextResponse.json(categorias);
    } catch (error) {
        console.error('Error fetching KPI categories:', error);
        return NextResponse.json({ error: 'No se pudieron leer las categorías' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const parsed = categoriaEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const d = parsed.data;
        const ultimo = await prisma.kpiCategoria.aggregate({ _max: { orden: true } });
        const categoria = await prisma.kpiCategoria.create({
            data: { nombre: d.nombre, orden: d.orden ?? (ultimo._max.orden ?? 0) + 10, activa: d.activa ?? true },
        });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'CREATE', entity: 'KPI_CATEGORIA', entityId: categoria.id, newValue: categoria });
        return NextResponse.json(categoria, { status: 201 });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return NextResponse.json({ error: 'Ya hay una categoría con ese nombre' }, { status: 409 });
        }
        console.error('Error creating KPI category:', error);
        return NextResponse.json({ error: 'No se pudo crear la categoría' }, { status: 500 });
    }
}
