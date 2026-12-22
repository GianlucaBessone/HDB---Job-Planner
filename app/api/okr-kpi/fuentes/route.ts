import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { actualizacionDelDataset, datasetUsaPeriodo } from '@/lib/okr/automaticos';
import type { FuenteDataset } from '@/lib/okr/tipos';

export const dynamic = 'force-dynamic';

/**
 * Datasets que puede usar un indicador automático, con las columnas de su última ejecución (nombre y tipo, sin
 * datos), su categoría, si la última ejecución falló, su programación (el indicador se actualiza después de cada
 * ejecución programada) y si la consulta usa variables de período. Para el formulario de indicadores: no requiere
 * permisos de datasets.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const datasets = await prisma.dataset.findMany({
            where: { eliminadoEn: null },
            select: {
                id: true, codigoDataset: true, nombre: true, estado: true, habilitado: true, ultimaEjecucion: true, ultimoSchema: true,
                fallasConsecutivas: true, categoria: { select: { nombre: true } },
                tipoEjecucion: true, programacionActiva: true, eliminadoEn: true, programacion: true, frecuencia: true, horaEjecucion: true,
                proximaEjecucion: true, modoConsulta: true, consultaSQL: true, definicionVisual: true,
            },
            orderBy: { codigoDataset: 'asc' },
        });
        const fuentes: FuenteDataset[] = datasets.map(d => {
            const a = actualizacionDelDataset(d);
            return {
                id: d.id,
                codigoDataset: d.codigoDataset,
                nombre: d.nombre,
                categoria: d.categoria?.nombre ?? null,
                estado: d.estado,
                habilitado: d.habilitado,
                ultimaEjecucion: d.ultimaEjecucion?.toISOString() ?? null,
                conError: d.fallasConsecutivas > 0 || d.estado === 'Error',
                columnas: Array.isArray(d.ultimoSchema)
                    ? (d.ultimoSchema as { nombre?: unknown; tipo?: unknown }[])
                          .filter(c => typeof c?.nombre === 'string')
                          .map(c => ({ nombre: String(c.nombre), tipo: typeof c.tipo === 'string' ? c.tipo : 'string' }))
                    : [],
                programado: a.programado,
                programacion: a.texto,
                proxima: a.proxima,
                usaPeriodo: datasetUsaPeriodo(d),
            };
        });
        return NextResponse.json(fuentes);
    } catch (error) {
        console.error('Error fetching KPI sources:', error);
        return NextResponse.json({ error: 'No se pudieron leer los datasets' }, { status: 500 });
    }
}
