import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { exigirAcceso } from '@/lib/permisosServer';
import {
    testearSQL,
    construirSQLDesdeVisual,
    consultaMuestraTabla,
    ErrorConsultaDataset,
    DefinicionVisual,
} from '@/lib/datasetEngine';

export const dynamic = 'force-dynamic';

const cuerpoSchema = z.object({
    sql: z.string().optional().nullable(),
    modoConsulta: z.string().optional().nullable(),
    definicionVisual: z.any().optional().nullable(),
    variables: z.array(z.any()).optional().nullable(),
    zonaHoraria: z.string().optional().nullable(),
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
        let limite = 10;
        if (muestraTabla) {
            queryToExecute = await consultaMuestraTabla(muestraTabla, 5);
            limite = 5;
        } else if (modoConsulta === 'Visual' && definicionVisual) {
            queryToExecute = construirSQLDesdeVisual(definicionVisual as unknown as DefinicionVisual);
        }

        if (!queryToExecute) {
            return NextResponse.json({ error: 'Falta la consulta SQL o definición visual válida' }, { status: 400 });
        }

        const resultado = await testearSQL(queryToExecute, { limite, variables: variables as any, zonaHoraria });
        return NextResponse.json(resultado);
    } catch (error: any) {
        if (error instanceof ErrorConsultaDataset) {
            return NextResponse.json({ error: error.errores.join(' '), detalles: error.errores }, { status: 400 });
        }
        console.error('Error test dataset:', error);
        return NextResponse.json({
            error: error.message || 'Error al ejecutar la consulta de prueba',
        }, { status: 500 });
    }
}
