import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { tablaParaRespuesta } from '@/lib/diccionarioDatos';

export const dynamic = 'force-dynamic';

/**
 * Tabla con sus campos (claves primarias, luego foráneas, luego por nombre), el id de la tabla
 * a la que apunta cada clave foránea y las claves foráneas de otras tablas que apuntan a esta.
 */
async function cargarTabla(id: string) {
    const tabla = await prisma.diccionarioTabla.findUnique({
        where: { id },
        include: {
            campos: {
                orderBy: [
                    { esClavePrimaria: 'desc' },
                    { esClaveForanea: 'desc' },
                    { nombreCampo: 'asc' },
                ],
            },
        },
    });
    if (!tabla) return null;

    const nombresReferidos = Array.from(new Set(
        tabla.campos.map(c => c.referenciaTabla).filter((n): n is string => !!n)
    ));
    const [referidas, entrantes] = await Promise.all([
        nombresReferidos.length
            ? prisma.diccionarioTabla.findMany({
                where: { nombreTabla: { in: nombresReferidos } },
                select: { id: true, nombreTabla: true },
            })
            : Promise.resolve([]),
        prisma.diccionarioCampo.findMany({
            where: { esClaveForanea: true, referenciaTabla: tabla.nombreTabla },
            select: {
                nombreCampo: true,
                referenciaCampo: true,
                tabla: { select: { id: true, nombreTabla: true, oculta: true } },
            },
            orderBy: [{ tabla: { nombreTabla: 'asc' } }, { nombreCampo: 'asc' }],
        }),
    ]);
    const idPorNombre = new Map(referidas.map(t => [t.nombreTabla, t.id]));

    const respuesta = tablaParaRespuesta(tabla);
    return {
        ...respuesta,
        campos: respuesta.campos.map(c => ({
            ...c,
            referenciaTablaId: c.referenciaTabla ? idPorNombre.get(c.referenciaTabla) ?? null : null,
        })),
        referenciadaPor: entrantes.map(e => ({
            tablaId: e.tabla.id,
            tabla: e.tabla.nombreTabla,
            tablaOculta: e.tabla.oculta,
            campo: e.nombreCampo,
            referenciaCampo: e.referenciaCampo,
        })),
    };
}

export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ tablaId: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['diccionario.ver', 'diccionario.editar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const tabla = await cargarTabla(params.tablaId);
        if (!tabla) return NextResponse.json({ error: 'Tabla no encontrada' }, { status: 404 });
        return NextResponse.json(tabla);
    } catch (error) {
        console.error('Error fetching tabla:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

const textoOpcional = z.string().max(2000).transform(t => t.trim() || null).nullable();

const cambiosSchema = z.object({
    descripcion: textoOpcional.optional(),
    oculta: z.boolean().optional(),
    campos: z.array(z.object({ id: z.string().min(1), descripcion: textoOpcional })).max(500).optional(),
});

export async function PUT(req: NextRequest, { params: paramsPromise }: { params: Promise<{ tablaId: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['diccionario.editar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const validado = cambiosSchema.safeParse(await req.json().catch(() => null));
        if (!validado.success) {
            return NextResponse.json({ error: 'Datos inválidos: las descripciones admiten hasta 2000 caracteres' }, { status: 400 });
        }
        const { descripcion, oculta, campos } = validado.data;

        const existe = await prisma.diccionarioTabla.findUnique({ where: { id: params.tablaId }, select: { id: true } });
        if (!existe) return NextResponse.json({ error: 'Tabla no encontrada' }, { status: 404 });

        await prisma.$transaction([
            ...(descripcion !== undefined || oculta !== undefined
                ? [prisma.diccionarioTabla.update({
                    where: { id: params.tablaId },
                    data: {
                        ...(descripcion !== undefined ? { descripcion } : {}),
                        ...(oculta !== undefined ? { oculta } : {}),
                    },
                })]
                : []),
            // Solo campos de esta tabla: un id de otra tabla no se toca.
            ...(campos ?? []).map(c => prisma.diccionarioCampo.updateMany({
                where: { id: c.id, tablaId: params.tablaId },
                data: { descripcion: c.descripcion },
            })),
        ]);

        return NextResponse.json(await cargarTabla(params.tablaId));
    } catch (error) {
        console.error('Error updating tabla:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
