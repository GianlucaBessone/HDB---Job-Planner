import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { impactoKpi } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/** Qué afecta dar de baja el indicador: registros y planes (para la confirmación). */
export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.eliminar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const impacto = await impactoKpi(params.id);
        if (!impacto) return NextResponse.json({ error: 'Indicador no encontrado' }, { status: 404 });
        return NextResponse.json(impacto);
    } catch (error) {
        console.error('Error reading KPI impact:', error);
        return NextResponse.json({ error: 'No se pudo revisar el indicador' }, { status: 500 });
    }
}
