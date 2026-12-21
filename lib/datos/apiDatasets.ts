/** Respuestas de error comunes de las rutas de datasets. */
import { NextResponse } from 'next/server';
import { ErrorConsultaDataset, ErrorEjecucionDataset } from '@/lib/datasetEngine';

export function respuestaErrorDataset(error: unknown, porDefecto: string, contexto: string): NextResponse {
    if (error instanceof ErrorConsultaDataset) {
        return NextResponse.json({ error: error.errores.join(' '), detalles: error.errores }, { status: 400 });
    }
    if (error instanceof ErrorEjecucionDataset) {
        return NextResponse.json(
            { error: error.message, codigo: error.codigo, sugerencia: error.sugerencia ?? null, ejecucionId: error.ejecucionId },
            { status: 422 }
        );
    }
    if (error instanceof Error && error.message === 'Dataset no encontrado') {
        return NextResponse.json({ error: 'Dataset no encontrado' }, { status: 404 });
    }
    console.error(`${contexto}:`, error);
    return NextResponse.json({ error: porDefecto }, { status: 500 });
}
