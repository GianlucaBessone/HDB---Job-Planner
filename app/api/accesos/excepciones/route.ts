import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { esTablaPermisosFaltante, exigirAcceso } from '@/lib/permisosServer';

export const dynamic = 'force-dynamic';

/**
 * GET /api/accesos/excepciones — personas con permisos especiales (P18): cada una con sus excepciones a lo que da su
 * rol. Se editan con el mismo diálogo de Usuarios (`/api/accesos/usuarios/[id]`).
 */
export async function GET(req: Request) {
    const acceso = await exigirAcceso(req, ['usuarios.accesos'], 'No tenés permiso para administrar accesos');
    if (acceso instanceof NextResponse) return acceso;
    try {
        const filas = await prisma.operatorPermiso.findMany({
            select: {
                clave: true,
                efecto: true,
                otorgadoPorNombre: true,
                createdAt: true,
                operator: { select: { id: true, nombreCompleto: true, role: true, activo: true } },
            },
            orderBy: [{ operator: { nombreCompleto: 'asc' } }, { clave: 'asc' }],
        });
        const porPersona = new Map<string, { operator: (typeof filas)[number]['operator']; permisos: { clave: string; efecto: string; otorgadoPorNombre: string | null; createdAt: Date }[] }>();
        for (const f of filas) {
            const p = porPersona.get(f.operator.id) ?? { operator: f.operator, permisos: [] };
            p.permisos.push({ clave: f.clave, efecto: f.efecto, otorgadoPorNombre: f.otorgadoPorNombre, createdAt: f.createdAt });
            porPersona.set(f.operator.id, p);
        }
        return NextResponse.json({ personas: Array.from(porPersona.values()) }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        if (esTablaPermisosFaltante(e)) return NextResponse.json({ personas: [] });
        console.error('[ACCESOS] excepciones', e);
        return NextResponse.json({ error: 'No se pudieron leer las excepciones' }, { status: 500 });
    }
}
