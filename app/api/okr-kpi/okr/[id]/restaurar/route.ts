import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { recalcularAvanceOkr } from '@/lib/okrKpiEngine';
import { respuestaDeError, restaurarOkr } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/** Restaura un objetivo dado de baja y los indicadores que se dieron de baja con él (requiere `okr.eliminar`). */
export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.eliminar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const { okr, kpisRestaurados } = await restaurarOkr(params.id, auth.userId);
        await recalcularAvanceOkr(params.id);
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'OKR', entityId: params.id, newValue: okr, metadata: { restaurado: true, kpisRestaurados } });
        return NextResponse.json({ success: true, kpisRestaurados });
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error restoring OKR:', error);
        return NextResponse.json({ error: 'No se pudo restaurar el objetivo' }, { status: 500 });
    }
}
