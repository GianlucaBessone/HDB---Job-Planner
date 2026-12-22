import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { listarKpisEliminados } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/** Indicadores dados de baja por su cuenta, para restaurarlos (requiere `okr.eliminar`). */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.eliminar']);
    if (auth instanceof NextResponse) return auth;
    try {
        return NextResponse.json(await listarKpisEliminados());
    } catch (error) {
        console.error('Error fetching deleted KPIs:', error);
        return NextResponse.json({ error: 'No se pudieron leer los indicadores dados de baja' }, { status: 500 });
    }
}
