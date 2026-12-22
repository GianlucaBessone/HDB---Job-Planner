import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { mensajeZod, planEdicionEsquema } from '@/lib/okr/esquemas';
import { respuestaDeError } from '@/lib/okr/errores';
import { detallePlan, editarPlan } from '@/lib/okr/planesServidor';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Detalle: el plan, su historia (avances y comentarios, también los de "Mis tareas") y sus verificaciones. */
export async function GET(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const detalle = await detallePlan(params.id, { userId: auth.userId, gestiona: auth.puede('okr.gestionar') });
        if (!detalle) return NextResponse.json({ error: 'Plan de acción no encontrado' }, { status: 404 });
        return NextResponse.json(detalle, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching plan de acción:', error);
        return NextResponse.json({ error: 'No se pudo leer el plan de acción' }, { status: 500 });
    }
}

/** Edición (acción, causa, responsable, compromiso, prioridad) o reapertura de un plan cerrado. */
export async function PUT(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const datos = planEdicionEsquema.safeParse(await req.json().catch(() => null));
        if (!datos.success) return NextResponse.json(mensajeZod(datos.error), { status: 400 });
        const { anterior, plan } = await editarPlan(params.id, datos.data, { userId: auth.userId, nombre: auth.nombre });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'PLAN_ACCION_KPI', entityId: plan.id, oldValue: anterior, newValue: plan, metadata: datos.data.reabrir ? { reabierto: true } : undefined });
        return NextResponse.json(plan);
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error updating plan de acción:', error);
        return NextResponse.json({ error: 'No se pudo guardar el plan de acción' }, { status: 500 });
    }
}
