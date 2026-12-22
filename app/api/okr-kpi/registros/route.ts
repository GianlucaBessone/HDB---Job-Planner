import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { listarRegistros } from '@/lib/okr/kpiServidor';

export const dynamic = 'force-dynamic';

/** Registros de los indicadores visibles, los más recientes primero (`?reemplazados=1` incluye los corregidos). */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const sp = new URL(req.url).searchParams;
        const registros = await listarRegistros({ kpiId: sp.get('kpiId'), incluirReemplazados: sp.get('reemplazados') === '1', limite: Number(sp.get('limit')) || 1000 });
        return NextResponse.json(registros, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching KPI records:', error);
        return NextResponse.json({ error: 'No se pudieron leer los registros' }, { status: 500 });
    }
}
