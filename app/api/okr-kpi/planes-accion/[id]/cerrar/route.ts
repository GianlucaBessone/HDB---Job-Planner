import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { cierreEsquema, mensajeZod } from '@/lib/okr/esquemas';
import { respuestaDeError } from '@/lib/okr/errores';
import { cerrarPlan } from '@/lib/okr/planesServidor';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Cierra el plan con su resultado. La eficacia queda pendiente de verificar. Gestión o el responsable. */
export async function POST(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const datos = cierreEsquema.safeParse(await req.json().catch(() => null));
        if (!datos.success) return NextResponse.json(mensajeZod(datos.error), { status: 400 });
        const plan = await cerrarPlan(params.id, datos.data, { userId: auth.userId, nombre: auth.nombre, gestiona: auth.puede('okr.gestionar') });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'PLAN_ACCION_KPI', entityId: plan.id, newValue: { estado: plan.estado, fechaCierre: plan.fechaCierre, resultado: plan.resultado }, metadata: { cierre: true } });
        return NextResponse.json(plan);
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error cerrando plan de acción:', error);
        return NextResponse.json({ error: 'No se pudo cerrar el plan de acción' }, { status: 500 });
    }
}
