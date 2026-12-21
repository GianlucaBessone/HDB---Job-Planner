import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { leerFiltrosEjecuciones } from '@/lib/datos/filtrosEjecuciones';

export const dynamic = 'force-dynamic';

/**
 * Historial de ejecuciones de todos los datasets (o de uno, con `datasetId`), paginado y del más reciente
 * al más viejo. Filtros: estado (exitosas, fallidas, en_curso o un estado), origen, categoriaId, desde, hasta.
 * Incluye las de datasets dados de baja: el historial no se pierde.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const f = leerFiltrosEjecuciones(new URL(req.url).searchParams);
        const where: Prisma.DatasetEjecucionWhereInput = {};
        if (f.estados) where.estado = { in: f.estados };
        if (f.origen) where.origen = f.origen;
        if (f.datasetId) where.datasetId = f.datasetId;
        if (f.categoriaId) where.dataset = { categoriaId: f.categoriaId === 'sin' ? null : f.categoriaId };
        if (f.desde || f.hasta) {
            where.fechaEjecucion = { ...(f.desde ? { gte: f.desde } : {}), ...(f.hasta ? { lt: f.hasta } : {}) };
        }

        const [total, items] = await Promise.all([
            prisma.datasetEjecucion.count({ where }),
            prisma.datasetEjecucion.findMany({
                where,
                orderBy: { fechaEjecucion: 'desc' },
                skip: (f.pagina - 1) * f.porPagina,
                take: f.porPagina,
                select: {
                    id: true,
                    datasetId: true,
                    fechaEjecucion: true,
                    fechaFin: true,
                    duracionMs: true,
                    cantidadRegistros: true,
                    estado: true,
                    mensajeError: true,
                    errorCodigo: true,
                    origen: true,
                    usuarioNombre: true,
                    kpiId: true,
                    dataset: {
                        select: {
                            codigoDataset: true,
                            nombre: true,
                            eliminadoEn: true,
                            categoria: { select: { id: true, nombre: true } },
                        },
                    },
                },
            }),
        ]);

        return NextResponse.json(
            { items, total, pagina: f.pagina, porPagina: f.porPagina },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (error) {
        console.error('Error fetching ejecuciones:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
