import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { mensajeZod } from '@/lib/datos/datasetEsquema';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const edicionEsquema = z.object({
    nombre: z.string().trim().min(1, 'Escribí el nombre de la categoría').max(80, 'El nombre admite hasta 80 caracteres').optional(),
    activa: z.boolean().optional(),
});

export async function PUT(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = edicionEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

        const anterior = await prisma.datasetCategoria.findUnique({ where: { id: params.id } });
        if (!anterior) return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });

        if (parsed.data.nombre && parsed.data.nombre.toLowerCase() !== anterior.nombre.toLowerCase()) {
            const repetida = await prisma.datasetCategoria.findFirst({
                where: { id: { not: params.id }, nombre: { equals: parsed.data.nombre, mode: 'insensitive' } },
                select: { id: true },
            });
            if (repetida) return NextResponse.json({ error: 'Ya existe una categoría con ese nombre' }, { status: 409 });
        }

        const categoria = await prisma.datasetCategoria.update({ where: { id: params.id }, data: parsed.data });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'DATASET_CATEGORIA', entityId: params.id, oldValue: anterior, newValue: categoria });
        return NextResponse.json(categoria);
    } catch (error) {
        console.error('Error updating categoria:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

/** Borra la categoría: sus datasets quedan "sin categoría" y se quitan las suscripciones a la categoría. */
export async function DELETE(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const anterior = await prisma.datasetCategoria.findUnique({
            where: { id: params.id },
            include: { _count: { select: { datasets: true, suscripciones: true } } },
        });
        if (!anterior) return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });

        await prisma.datasetCategoria.delete({ where: { id: params.id } });
        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: 'DELETE',
            entity: 'DATASET_CATEGORIA',
            entityId: params.id,
            oldValue: { nombre: anterior.nombre, orden: anterior.orden, activa: anterior.activa },
            metadata: { datasetsSinCategoria: anterior._count.datasets, suscripcionesQuitadas: anterior._count.suscripciones },
        });
        return NextResponse.json({ success: true, datasetsSinCategoria: anterior._count.datasets });
    } catch (error) {
        console.error('Error deleting categoria:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
