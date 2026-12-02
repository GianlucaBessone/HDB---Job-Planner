import { NextResponse } from 'next/server';
import { cargarFuncionesPorRol, getAcceso } from '@/lib/permisosServer';

export const dynamic = 'force-dynamic';

/** Permisos especiales del usuario de la sesión. Los usa el cliente para armar menú y pantallas. */
export async function GET(req: Request) {
    try {
        const acceso = await getAcceso(req);
        // P18: ajustes de Accesos para el rol de la sesión (el cliente los aplica al catálogo)
        const funcionesPorRol = acceso.role ? (await cargarFuncionesPorRol()).filter((a) => a.rol === acceso.role) : [];
        return NextResponse.json(
            { role: acceso.role, permisos: acceso.permisos, funcionesPorRol },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (e) {
        console.error('Error al leer los accesos de la sesión:', e);
        return NextResponse.json({ error: 'No se pudieron leer tus accesos' }, { status: 500 });
    }
}
