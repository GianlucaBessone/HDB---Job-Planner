import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { ejecutarDataset } from '@/lib/datasetEngine';
import { respuestaErrorDataset } from '@/lib/datos/apiDatasets';

export const dynamic = 'force-dynamic';

/** Vista previa (10 filas): no queda en el historial. */
export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        return NextResponse.json(await ejecutarDataset(params.id, { preview: true }));
    } catch (error) {
        return respuestaErrorDataset(error, 'Error al previsualizar el dataset', 'Error preview dataset');
    }
}
