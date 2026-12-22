import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { impactoOkr } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/** Qué afecta dar de baja el objetivo: indicadores, registros y planes (para la confirmación). */
export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.eliminar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const impacto = await impactoOkr(params.id);
        if (!impacto) return NextResponse.json({ error: 'Objetivo no encontrado' }, { status: 404 });
        return NextResponse.json(impacto);
    } catch (error) {
        console.error('Error reading OKR impact:', error);
        return NextResponse.json({ error: 'No se pudo revisar el objetivo' }, { status: 500 });
    }
}
