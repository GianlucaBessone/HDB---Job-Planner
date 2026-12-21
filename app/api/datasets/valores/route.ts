import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { exigirAcceso } from '@/lib/permisosServer';
import { valoresDistintos } from '@/lib/datasetEngine';
import { respuestaErrorDataset } from '@/lib/datos/apiDatasets';

export const dynamic = 'force-dynamic';

const cuerpoSchema = z.object({
    tabla: z.string().min(1).max(128),
    campo: z.string().min(1).max(128),
    buscar: z.string().max(100).optional().nullable(),
});

/** Valores distintos de una columna, para elegir el valor de un filtro en el constructor visual. */
export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = cuerpoSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return NextResponse.json({ error: 'Indicá la tabla y la columna' }, { status: 400 });
        }
        const { tabla, campo, buscar } = parsed.data;
        return NextResponse.json(await valoresDistintos(tabla, campo, buscar));
    } catch (error) {
        return respuestaErrorDataset(error, 'No se pudieron traer los valores', 'Error valores dataset');
    }
}
