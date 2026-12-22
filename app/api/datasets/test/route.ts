import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { exigirAcceso } from '@/lib/permisosServer';
import { testearSQL, consultaMuestraTabla } from '@/lib/datasetEngine';
import { compilarVisual } from '@/lib/datos/compilador';
import { respuestaErrorDataset } from '@/lib/datos/apiDatasets';

export const dynamic = 'force-dynamic';

const cuerpoSchema = z.object({
    sql: z.string().optional().nullable(),
    modoConsulta: z.string().optional().nullable(),
    definicionVisual: z.any().optional().nullable(),
    variables: z.array(z.any()).optional().nullable(),
    zonaHoraria: z.string().optional().nullable(),
    /** Filas de la prueba: 10 por defecto, hasta 100. */
    limite: z.coerce.number().int().min(1).max(100).optional().nullable(),
    /** Máximo de filas del dataset: con él, la respuesta trae los avisos de costo de la consulta completa. */
    limiteRegistros: z.coerce.number().int().min(1).max(50_000).optional().nullable(),
    /** Muestra de filas de una tabla, solo con las columnas que se pueden leer. */
    muestraTabla: z.string().min(1).max(128).optional().nullable(),
});

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = cuerpoSchema.safeParse(await req.json());
        if (!parsed.success) {
            return NextResponse.json({ error: 'Datos de la prueba no válidos' }, { status: 400 });
        }
        const { sql, modoConsulta, definicionVisual, variables, zonaHoraria, muestraTabla } = parsed.data;

        let queryToExecute = sql || null;
        let limite = parsed.data.limite ?? 10;
        if (muestraTabla) {
            queryToExecute = await consultaMuestraTabla(muestraTabla, 5);
            limite = 5;
        } else if (modoConsulta === 'Visual') {
            const compilado = compilarVisual(definicionVisual, { zonaHoraria });
            if (!compilado.sql) {
                return NextResponse.json({ error: 'La consulta visual está incompleta', detalles: compilado.problemas }, { status: 400 });
            }
            queryToExecute = compilado.sql;
        }

        if (!queryToExecute) {
            return NextResponse.json({ error: 'Falta la consulta SQL o definición visual válida' }, { status: 400 });
        }

        const resultado = await testearSQL(queryToExecute, {
            limite,
            variables: variables as any,
            zonaHoraria,
            ...(muestraTabla ? {} : { limiteRegistros: parsed.data.limiteRegistros ?? null }),
        });
        return NextResponse.json(resultado);
    } catch (error) {
        return respuestaErrorDataset(error, 'Error al ejecutar la consulta de prueba', 'Error test dataset');
    }
}
