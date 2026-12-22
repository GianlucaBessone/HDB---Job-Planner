import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { listarKpis } from '@/lib/okr/kpiServidor';
import { listarOkrs } from '@/lib/okr/servidor';
import { listarPlanes } from '@/lib/okr/planesServidor';
import { resumirIndicadores } from '@/lib/okr/resumen';

export const dynamic = 'force-dynamic';

/** Resumen de Objetivos e indicadores (fase 11): conteos, matriz por área y listas cortas con acción. */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const hoy = new Date();
        const [okrs, kpis, planes] = await Promise.all([listarOkrs({ hoy }), listarKpis({ hoy }), listarPlanes({ hoy })]);
        return NextResponse.json(
            { ...resumirIndicadores({ okrs, kpis, planes }), actualizado: hoy.toISOString() },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (error) {
        console.error('[OKR] no se pudo armar el resumen', error);
        return NextResponse.json({ error: 'No se pudo armar el resumen. Probá de nuevo en un momento.' }, { status: 500 });
    }
}
