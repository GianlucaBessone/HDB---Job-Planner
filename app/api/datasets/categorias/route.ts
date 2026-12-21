import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { mensajeZod } from '@/lib/datos/datasetEsquema';

export const dynamic = 'force-dynamic';

/** Categorías de datasets, en su orden, con la cantidad de datasets (sin contar los dados de baja). */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const categorias = await prisma.datasetCategoria.findMany({
            orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
            select: {
                id: true,
                nombre: true,
                orden: true,
                activa: true,
                _count: { select: { datasets: { where: { eliminadoEn: null } }, suscripciones: true } },
            },
        });
        return NextResponse.json(categorias, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching categorias:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

const altaEsquema = z.object({
    nombre: z.string({ error: 'Escribí el nombre de la categoría' }).trim().min(1, 'Escribí el nombre de la categoría').max(80, 'El nombre admite hasta 80 caracteres'),
});

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = altaEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

        const repetida = await prisma.datasetCategoria.findFirst({
            where: { nombre: { equals: parsed.data.nombre, mode: 'insensitive' } },
            select: { id: true },
        });
        if (repetida) return NextResponse.json({ error: 'Ya existe una categoría con ese nombre' }, { status: 409 });

        const ultima = await prisma.datasetCategoria.aggregate({ _max: { orden: true } });
        const categoria = await prisma.datasetCategoria.create({
            data: { nombre: parsed.data.nombre, orden: (ultima._max.orden ?? 0) + 10 },
        });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'CREATE', entity: 'DATASET_CATEGORIA', entityId: categoria.id, newValue: categoria });
        return NextResponse.json(categoria, { status: 201 });
    } catch (error) {
        console.error('Error creating categoria:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

const ordenEsquema = z.object({ orden: z.array(z.string().min(1)).min(1).max(500) });

/** Reordena todas las categorías: `{ orden: [id, id, …] }`. */
export async function PUT(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = ordenEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: 'Orden no válido' }, { status: 400 });
        const ids = Array.from(new Set(parsed.data.orden));
        await prisma.$transaction(ids.map((id, i) => prisma.datasetCategoria.updateMany({ where: { id }, data: { orden: (i + 1) * 10 } })));
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'DATASET_CATEGORIA', metadata: { accion: 'reordenar', orden: ids } });
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error ordering categorias:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
