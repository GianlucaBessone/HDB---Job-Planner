import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { getTablesToSync, syncTable, cleanupSync, tablaParaRespuesta } from '@/lib/diccionarioDatos';

export const dynamic = 'force-dynamic';

/**
 * Lista de tablas del diccionario.
 * - `incluirOcultas=true`: también las ocultas.
 * - `incluirCampos=true`: cada tabla con sus campos completos (lo usa el formulario de datasets).
 * - `nombresCampos=true`: solo los nombres de los campos, para buscar tablas por campo.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['diccionario.ver', 'diccionario.editar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const { searchParams } = new URL(req.url);
        const incluirOcultas = searchParams.get('incluirOcultas') === 'true';
        const incluirCampos = searchParams.get('incluirCampos') === 'true';
        const nombresCampos = !incluirCampos && searchParams.get('nombresCampos') === 'true';

        const tablas = await prisma.diccionarioTabla.findMany({
            where: incluirOcultas ? {} : { oculta: false },
            include: {
                campos: incluirCampos
                    ? { orderBy: { nombreCampo: 'asc' } }
                    : nombresCampos
                        ? { select: { nombreCampo: true }, orderBy: { nombreCampo: 'asc' } }
                        : false,
                _count: { select: { campos: true } },
            },
            orderBy: { nombreTabla: 'asc' },
        });

        if (nombresCampos) {
            return NextResponse.json(tablas.map(({ campos, ...t }) => ({
                ...tablaParaRespuesta(t),
                nombresCampos: (campos as { nombreCampo: string }[]).map(c => c.nombreCampo),
            })));
        }
        return NextResponse.json(tablas.map(tablaParaRespuesta));
    } catch (error) {
        console.error('Error fetching diccionario:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

const accionSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('sync-start') }),
    z.object({ action: z.literal('sync-table'), tabla: z.string().min(1).max(200) }),
    z.object({ action: z.literal('sync-finish'), validTables: z.array(z.string().max(200)) }),
]);

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['diccionario.editar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const validado = accionSchema.safeParse(await req.json().catch(() => null));
        if (!validado.success) return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
        const body = validado.data;

        if (body.action === 'sync-start') {
            const tables = await getTablesToSync();
            return NextResponse.json({ tables });
        }

        if (body.action === 'sync-table') {
            const result = await syncTable(body.tabla);
            return NextResponse.json({ success: true, ...result });
        }

        const result = await cleanupSync(body.validTables);
        return NextResponse.json({ success: true, ...result });
    } catch (error) {
        console.error('Error en diccionario:', error);
        const mensaje = error instanceof Error && /no existe/.test(error.message) ? error.message : 'Error del servidor';
        return NextResponse.json({ error: mensaje }, { status: mensaje === 'Error del servidor' ? 500 : 400 });
    }
}
