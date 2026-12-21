import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { revisarConsulta } from '@/lib/datos/validarEditor';

export const dynamic = 'force-dynamic';

const cuerpoEsquema = z.object({
    sql: z.string().max(200_000, 'La consulta es demasiado larga'),
    variables: z.array(z.any()).max(50).nullable().optional(),
    zonaHoraria: z.string().max(64).nullable().optional(),
});

/**
 * Revisa la consulta del editor mientras se escribe, sin ejecutarla: errores con su posición, reglas de seguridad y
 * avisos (tablas fuera del diccionario, columnas que no existen, SELECT *, tablas grandes sin filtro).
 */
export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    const parsed = cuerpoEsquema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos no válidos' }, { status: 400 });

    const diccionario = await prisma.diccionarioTabla.findMany({ select: { id: true, nombreTabla: true, cantidadRegistros: true } });
    // Columnas solo de las tablas que aparecen en el texto (no de las ~200 del diccionario).
    const palabras = new Set(parsed.data.sql.toLowerCase().split(/[^a-z0-9_$]+/));
    const mencionadas = diccionario.filter(t => palabras.has(t.nombreTabla.toLowerCase())).slice(0, 50);
    const campos = mencionadas.length > 0
        ? await prisma.diccionarioCampo.findMany({ where: { tablaId: { in: mencionadas.map(t => t.id) } }, select: { tablaId: true, nombreCampo: true } })
        : [];
    const columnas = new Map<string, string[]>();
    for (const c of campos) columnas.set(c.tablaId, [...(columnas.get(c.tablaId) ?? []), c.nombreCampo]);

    const revision = revisarConsulta(parsed.data.sql, {
        variables: parsed.data.variables as any,
        zonaHoraria: parsed.data.zonaHoraria,
        // Sin diccionario sincronizado no se avisa de tablas ni columnas "faltantes".
        diccionario: diccionario.length > 0
            ? diccionario.map(t => ({ nombre: t.nombreTabla, cantidadRegistros: t.cantidadRegistros, columnas: columnas.get(t.id) }))
            : null,
    });
    return NextResponse.json(revision, { headers: { 'Cache-Control': 'private, no-store' } });
}
