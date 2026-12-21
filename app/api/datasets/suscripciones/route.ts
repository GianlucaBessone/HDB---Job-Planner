import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso, getAccesoDeUsuario } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { mensajeZod } from '@/lib/datos/datasetEsquema';

export const dynamic = 'force-dynamic';

const SELECCION = {
    id: true,
    operatorId: true,
    datasetId: true,
    categoriaId: true,
    avisarRecuperacion: true,
    push: true,
    createdAt: true,
    operator: { select: { id: true, nombreCompleto: true, activo: true } },
    dataset: { select: { id: true, codigoDataset: true, nombre: true } },
    categoria: { select: { id: true, nombre: true } },
} as const;

/**
 * Sin parámetros: las suscripciones propias. Con `datasetId` o `categoriaId` (requiere gestionar datasets):
 * quiénes reciben los avisos de ese dataset (directo o por su categoría) o de esa categoría.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const { searchParams } = new URL(req.url);
        const datasetId = searchParams.get('datasetId');
        const categoriaId = searchParams.get('categoriaId');

        if (!datasetId && !categoriaId) {
            const propias = await prisma.datasetSuscripcion.findMany({
                where: { operatorId: auth.userId, OR: [{ datasetId: null }, { dataset: { eliminadoEn: null } }] },
                select: SELECCION,
                orderBy: { createdAt: 'asc' },
            });
            return NextResponse.json(propias, { headers: { 'Cache-Control': 'private, no-store' } });
        }

        if (!auth.puede('datasets.gestionar')) {
            return NextResponse.json({ error: 'No tenés permiso para ver los suscriptores' }, { status: 403 });
        }

        let where;
        if (datasetId) {
            const ds = await prisma.dataset.findUnique({ where: { id: datasetId }, select: { categoriaId: true } });
            if (!ds) return NextResponse.json({ error: 'Dataset no encontrado' }, { status: 404 });
            where = { OR: [{ datasetId }, ...(ds.categoriaId ? [{ categoriaId: ds.categoriaId }] : [])] };
        } else {
            where = { categoriaId };
        }
        const suscripciones = await prisma.datasetSuscripcion.findMany({ where, select: SELECCION, orderBy: { createdAt: 'asc' } });
        return NextResponse.json(suscripciones, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching suscripciones:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

const altaEsquema = z
    .object({
        datasetId: z.string().min(1).optional(),
        categoriaId: z.string().min(1).optional(),
        operatorId: z.string().min(1).optional(),
        avisarRecuperacion: z.boolean().optional(),
        push: z.boolean().optional(),
    })
    .refine((d) => !!d.datasetId !== !!d.categoriaId, { message: 'Indicá un dataset o una categoría' });

/**
 * Suscribe (o actualiza la suscripción). Sin `operatorId`, a quien la pide; a otra persona, solo con
 * gestionar datasets, y esa persona tiene que poder usar datasets.
 */
export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = altaEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const { datasetId, categoriaId, avisarRecuperacion, push } = parsed.data;
        const operatorId = parsed.data.operatorId ?? auth.userId;
        const paraOtro = operatorId !== auth.userId;

        if (paraOtro) {
            if (!auth.puede('datasets.gestionar')) {
                return NextResponse.json({ error: 'Solo quien gestiona datasets puede suscribir a otras personas' }, { status: 403 });
            }
            const otro = await getAccesoDeUsuario(operatorId);
            if (!otro.activo) return NextResponse.json({ error: 'La persona no existe o no está activa' }, { status: 400 });
            if (!otro.puede('datasets.usar') && !otro.puede('datasets.gestionar')) {
                return NextResponse.json({ error: `${otro.nombre} no tiene acceso a datasets: no recibiría los avisos` }, { status: 400 });
            }
        }

        if (datasetId) {
            const ds = await prisma.dataset.findFirst({ where: { id: datasetId, eliminadoEn: null }, select: { id: true } });
            if (!ds) return NextResponse.json({ error: 'Dataset no encontrado' }, { status: 404 });
        } else {
            const cat = await prisma.datasetCategoria.findUnique({ where: { id: categoriaId! }, select: { id: true } });
            if (!cat) return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });
        }

        const cambios = {
            ...(avisarRecuperacion !== undefined ? { avisarRecuperacion } : {}),
            ...(push !== undefined ? { push } : {}),
        };
        const suscripcion = datasetId
            ? await prisma.datasetSuscripcion.upsert({
                where: { operatorId_datasetId: { operatorId, datasetId } },
                create: { operatorId, datasetId, creadoPorId: auth.userId, ...cambios },
                update: cambios,
                select: SELECCION,
            })
            : await prisma.datasetSuscripcion.upsert({
                where: { operatorId_categoriaId: { operatorId, categoriaId: categoriaId! } },
                create: { operatorId, categoriaId: categoriaId!, creadoPorId: auth.userId, ...cambios },
                update: cambios,
                select: SELECCION,
            });

        if (paraOtro) {
            await logAudit({
                userId: auth.userId,
                userName: auth.nombre,
                action: 'CREATE',
                entity: 'DATASET_SUSCRIPCION',
                entityId: suscripcion.id,
                newValue: { operatorId, datasetId: datasetId ?? null, categoriaId: categoriaId ?? null, ...cambios },
            });
        }
        return NextResponse.json(suscripcion, { status: 201 });
    } catch (error) {
        console.error('Error creating suscripcion:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

/**
 * Quita una suscripción: `?id=` (la propia, o la de otra persona con gestionar datasets) o `?datasetId=`
 * (la propia a ese dataset, para "Dejar de seguir" desde el listado).
 */
export async function DELETE(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');
        const datasetId = searchParams.get('datasetId');
        if (!id && !datasetId) return NextResponse.json({ error: 'Falta la suscripción' }, { status: 400 });

        const suscripcion = id
            ? await prisma.datasetSuscripcion.findUnique({ where: { id } })
            : await prisma.datasetSuscripcion.findUnique({ where: { operatorId_datasetId: { operatorId: auth.userId, datasetId: datasetId! } } });
        if (!suscripcion) return NextResponse.json({ error: 'Suscripción no encontrada' }, { status: 404 });

        const deOtro = suscripcion.operatorId !== auth.userId;
        if (deOtro && !auth.puede('datasets.gestionar')) {
            return NextResponse.json({ error: 'Solo quien gestiona datasets puede quitar suscripciones de otras personas' }, { status: 403 });
        }

        await prisma.datasetSuscripcion.delete({ where: { id: suscripcion.id } });
        if (deOtro) {
            await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'DELETE', entity: 'DATASET_SUSCRIPCION', entityId: suscripcion.id, oldValue: suscripcion });
        }
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error deleting suscripcion:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
