import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { FUNCIONES_FIJAS_ADMIN, ROLES, agruparFunciones, getFuncion, rolTieneFuncionPorDefecto } from '@/lib/permisos';
import { cargarFuncionesPorRol, esTablaPermisosFaltante, exigirAcceso } from '@/lib/permisosServer';

export const dynamic = 'force-dynamic';

const SIN_PERMISO = 'No tenés permiso para cambiar las funciones por rol';
const NO_CACHE = { 'Cache-Control': 'private, no-store' };

/**
 * GET /api/accesos/roles — matriz de funciones por rol (P18): para cada función, lo que da el código a cada rol y el
 * ajuste guardado, si hay. La ven quienes administran accesos.
 */
export async function GET(req: Request) {
    const acceso = await exigirAcceso(req, ['config.accesos', 'usuarios.accesos'], SIN_PERMISO);
    if (acceso instanceof NextResponse) return acceso;
    let ajustes: { rol: string; funcionId: string; permitido: boolean; actualizadoPorNombre: string | null; updatedAt: Date }[] = [];
    let disponible = true;
    try {
        ajustes = await prisma.rolFuncion.findMany({ orderBy: [{ funcionId: 'asc' }, { rol: 'asc' }] });
    } catch (e) {
        if (!esTablaPermisosFaltante(e)) throw e;
        disponible = false;
    }
    const grupos = agruparFunciones().map((g) => ({
        grupo: g.grupo,
        funciones: g.funciones.map((f) => ({
            id: f.id,
            label: f.label,
            description: f.description,
            porDefecto: Object.fromEntries(ROLES.map((r) => [r, rolTieneFuncionPorDefecto(f.id, r)])),
        })),
    }));
    return NextResponse.json(
        { roles: ROLES, grupos, ajustes, fijasAdmin: FUNCIONES_FIJAS_ADMIN, editable: acceso.puede('config.accesos'), disponible },
        { headers: NO_CACHE }
    );
}

const cambiosSchema = z.object({
    cambios: z
        .array(
            z.object({
                rol: z.enum(ROLES),
                funcionId: z.string().min(1).max(100),
                /** true/false = el rol la tiene o no; null = volver a lo que da el código. */
                permitido: z.boolean().nullable(),
            })
        )
        .min(1)
        .max(1000),
});

/** PUT /api/accesos/roles — guarda cambios de la matriz. Solo `config.accesos` (administrador por defecto). */
export async function PUT(req: Request) {
    const acceso = await exigirAcceso(req, ['config.accesos'], SIN_PERMISO);
    if (acceso instanceof NextResponse) return acceso;
    const parsed = cambiosSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });

    for (const c of parsed.data.cambios) {
        if (!getFuncion(c.funcionId)) return NextResponse.json({ error: `Función desconocida: ${c.funcionId}` }, { status: 400 });
        if (c.rol === 'admin' && FUNCIONES_FIJAS_ADMIN.includes(c.funcionId)) {
            return NextResponse.json({ error: 'El administrador no puede perder la administración de accesos' }, { status: 400 });
        }
    }

    try {
        const resumen = await prisma.$transaction(async (tx) => {
            const hechos: { rol: string; funcionId: string; antes: boolean; despues: boolean }[] = [];
            for (const c of parsed.data.cambios) {
                const porDefecto = rolTieneFuncionPorDefecto(c.funcionId, c.rol);
                const actual = await tx.rolFuncion.findUnique({ where: { rol_funcionId: { rol: c.rol, funcionId: c.funcionId } } });
                const antes = actual ? actual.permitido : porDefecto;
                const despues = c.permitido === null ? porDefecto : c.permitido;
                // Igual al código: no se guarda (la fila se borra si existía)
                if (despues === porDefecto) {
                    if (actual) await tx.rolFuncion.delete({ where: { rol_funcionId: { rol: c.rol, funcionId: c.funcionId } } });
                } else {
                    await tx.rolFuncion.upsert({
                        where: { rol_funcionId: { rol: c.rol, funcionId: c.funcionId } },
                        create: { rol: c.rol, funcionId: c.funcionId, permitido: despues, actualizadoPorNombre: acceso.nombre },
                        update: { permitido: despues, actualizadoPorNombre: acceso.nombre },
                    });
                }
                if (antes !== despues) hechos.push({ rol: c.rol, funcionId: c.funcionId, antes, despues });
            }
            return hechos;
        });
        if (resumen.length > 0) {
            await logAudit({
                userId: acceso.userId,
                userName: acceso.nombre,
                action: 'UPDATE',
                entity: 'ROL_FUNCION',
                entityId: 'matriz',
                newValue: resumen,
            });
        }
        await cargarFuncionesPorRol(true);
        return NextResponse.json({ cambiados: resumen.length }, { headers: NO_CACHE });
    } catch (e) {
        if (esTablaPermisosFaltante(e)) {
            return NextResponse.json({ error: 'Falta aplicar la migración de funciones por rol en la base' }, { status: 503 });
        }
        console.error('[ACCESOS] no se pudo guardar la matriz', e);
        return NextResponse.json({ error: 'No se pudieron guardar los cambios' }, { status: 500 });
    }
}
