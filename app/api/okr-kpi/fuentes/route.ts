import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';

export const dynamic = 'force-dynamic';

/**
 * Datasets que puede usar un indicador automático, con las columnas de su última ejecución (nombre y tipo, sin
 * datos). Para el formulario de indicadores: no requiere permisos de datasets.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const datasets = await prisma.dataset.findMany({
            where: { eliminadoEn: null },
            select: { id: true, codigoDataset: true, nombre: true, estado: true, habilitado: true, ultimaEjecucion: true, ultimoSchema: true },
            orderBy: { codigoDataset: 'asc' },
        });
        return NextResponse.json(
            datasets.map(({ ultimoSchema, ultimaEjecucion, ...d }) => ({
                ...d,
                ultimaEjecucion: ultimaEjecucion?.toISOString() ?? null,
                columnas: Array.isArray(ultimoSchema)
                    ? (ultimoSchema as { nombre?: unknown; tipo?: unknown }[])
                          .filter(c => typeof c?.nombre === 'string')
                          .map(c => ({ nombre: String(c.nombre), tipo: typeof c.tipo === 'string' ? c.tipo : 'string' }))
                    : [],
            }))
        );
    } catch (error) {
        console.error('Error fetching KPI sources:', error);
        return NextResponse.json({ error: 'No se pudieron leer los datasets' }, { status: 500 });
    }
}
