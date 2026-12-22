import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { recalcularAvanceOkr } from '@/lib/okrKpiEngine';
import { respuestaDeError, restaurarKpi } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/** Restaura un indicador dado de baja (requiere `okr.eliminar`; su objetivo tiene que estar activo). */
export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.eliminar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const { kpi } = await restaurarKpi(params.id, auth.userId);
        await recalcularAvanceOkr(kpi.okrId);
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'KPI', entityId: params.id, newValue: kpi, metadata: { restaurado: true } });
        return NextResponse.json({ success: true });
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error restoring KPI:', error);
        return NextResponse.json({ error: 'No se pudo restaurar el indicador' }, { status: 500 });
    }
}
