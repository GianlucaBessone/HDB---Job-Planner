import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { mensajeZod, planEsquema } from '@/lib/okr/esquemas';
import { respuestaDeError } from '@/lib/okr/errores';
import { crearPlan, listarPlanes } from '@/lib/okr/planesServidor';

export const dynamic = 'force-dynamic';

/**
 * Planes de acción de indicadores (tareas con KPI, P31), con su desvío, avance, vencimiento y eficacia.
 * `?kpiId=` filtra por indicador. Los planes de indicadores dados de baja no se listan.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const kpiId = new URL(req.url).searchParams.get('kpiId');
        return NextResponse.json(await listarPlanes({ kpiId }), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching planes de acción:', error);
        return NextResponse.json({ error: 'No se pudieron leer los planes de acción' }, { status: 500 });
    }
}

/** Alta: desde un indicador y, si se eligió, el registro que no cumplió. Avisa al responsable. */
export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const datos = planEsquema.safeParse(await req.json().catch(() => null));
        if (!datos.success) return NextResponse.json(mensajeZod(datos.error), { status: 400 });
        const plan = await crearPlan(datos.data, { userId: auth.userId, nombre: auth.nombre });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'CREATE', entity: 'PLAN_ACCION_KPI', entityId: plan.id, newValue: plan, metadata: { kpiId: plan.kpi.id, registroId: datos.data.kpiRegistroId ?? null } });
        return NextResponse.json(plan, { status: 201 });
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error creating plan de acción:', error);
        return NextResponse.json({ error: 'No se pudo crear el plan de acción' }, { status: 500 });
    }
}
