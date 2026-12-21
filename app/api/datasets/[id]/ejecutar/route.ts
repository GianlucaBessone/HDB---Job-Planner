import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { ejecutarDataset } from '@/lib/datasetEngine';
import { respuestaErrorDataset } from '@/lib/datos/apiDatasets';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Ejecuta el dataset y registra la ejecución. `?origen=grafico` la marca como pedida por un gráfico del
 * tablero (cualquier otro valor cuenta como manual).
 */
export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    const origen = new URL(req.url).searchParams.get('origen') === 'grafico' ? 'grafico' : 'manual';
    try {
        const resultado = await ejecutarDataset(params.id, {
            usuarioId: auth.userId,
            usuarioNombre: auth.nombre,
            origen,
        });

        if (origen === 'manual') {
            await logAudit({
                userId: auth.userId,
                userName: auth.nombre,
                action: 'UPDATE',
                entity: 'DATASET',
                entityId: params.id,
                metadata: { accion: 'ejecutar', cantidadRegistros: resultado.cantidadRegistros, duracionMs: resultado.duracionMs },
            });
        }

        return NextResponse.json(resultado);
    } catch (error) {
        return respuestaErrorDataset(error, 'Error al ejecutar el dataset', 'Error ejecutando dataset');
    }
}
