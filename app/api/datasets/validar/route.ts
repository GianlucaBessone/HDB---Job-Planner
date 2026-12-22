import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { revisarConsulta } from '@/lib/datos/validarEditor';
import { definicionDesdeSQL, type ResultadoDesdeSQL } from '@/lib/datos/desdeSQL';

export const dynamic = 'force-dynamic';

const cuerpoEsquema = z.object({
    sql: z.string().max(200_000, 'La consulta es demasiado larga'),
    variables: z.array(z.any()).max(50).nullable().optional(),
    zonaHoraria: z.string().max(64).nullable().optional(),
    /** Modo SQL: además, si la consulta se puede pasar al constructor visual (y cómo quedaría). */
    aVisual: z.boolean().optional(),
});

/**
 * Revisa la consulta del editor mientras se escribe, sin ejecutarla: errores con su posición, reglas de seguridad y
 * avisos (tablas fuera del diccionario, columnas que no existen, SELECT *, tablas grandes sin filtro). Con `aVisual`,
 * dice también si se puede pasar al constructor visual: la definición y sus avisos, o el motivo por el que no.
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
        ? await prisma.diccionarioCampo.findMany({ where: { tablaId: { in: mencionadas.map(t => t.id) } }, select: { tablaId: true, nombreCampo: true, tipoDato: true } })
        : [];
    const columnas = new Map<string, { nombre: string; tipoDato: string | null }[]>();
    for (const c of campos) columnas.set(c.tablaId, [...(columnas.get(c.tablaId) ?? []), { nombre: c.nombreCampo, tipoDato: c.tipoDato }]);

    const revision = revisarConsulta(parsed.data.sql, {
        variables: parsed.data.variables as any,
        zonaHoraria: parsed.data.zonaHoraria,
        // Sin diccionario sincronizado no se avisa de tablas ni columnas "faltantes".
        diccionario: diccionario.length > 0
            ? diccionario.map(t => ({ nombre: t.nombreTabla, cantidadRegistros: t.cantidadRegistros, columnas: columnas.get(t.id)?.map(c => c.nombre) }))
            : null,
    });

    let visual: ResultadoDesdeSQL | undefined;
    if (parsed.data.aVisual) {
        visual = revision.valido
            ? definicionDesdeSQL(parsed.data.sql, {
                  zonaHoraria: parsed.data.zonaHoraria,
                  diccionario: mencionadas.map(t => ({ nombre: t.nombreTabla, columnas: columnas.get(t.id) ?? [] })),
              })
            : { representable: false, motivo: 'Corregí los errores de la consulta para poder pasarla a visual.' };
    }
    return NextResponse.json({ ...revision, ...(visual ? { visual } : {}) }, { headers: { 'Cache-Control': 'private, no-store' } });
}
