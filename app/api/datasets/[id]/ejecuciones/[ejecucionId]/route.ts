import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';

export const dynamic = 'force-dynamic';

/** Detalle de una ejecución: consulta ejecutada, valores de las variables y detalle técnico del error. */
export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string; ejecucionId: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const ejecucion = await prisma.datasetEjecucion.findFirst({
            where: { id: params.ejecucionId, datasetId: params.id },
            include: {
                dataset: {
                    select: {
                        id: true,
                        codigoDataset: true,
                        nombre: true,
                        timeoutSegundos: true,
                        limiteRegistros: true,
                        eliminadoEn: true,
                        categoria: { select: { id: true, nombre: true } },
                    },
                },
            },
        });
        if (!ejecucion) {
            return NextResponse.json({ error: 'Ejecución no encontrada' }, { status: 404 });
        }

        const kpi = ejecucion.kpiId
            ? await prisma.kpi.findUnique({ where: { id: ejecucion.kpiId }, select: { id: true, codigoKpi: true, nombre: true } })
            : null;

        return NextResponse.json({ ...ejecucion, kpi }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching ejecucion:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
