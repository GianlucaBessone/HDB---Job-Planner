import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { avanceEsquema, mensajeZod } from '@/lib/okr/esquemas';
import { respuestaDeError } from '@/lib/okr/errores';
import { registrarAvance } from '@/lib/okr/planesServidor';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Registra el avance (porcentaje y qué se hizo). Lo puede hacer quien gestiona indicadores o el responsable del plan. */
export async function POST(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const datos = avanceEsquema.safeParse(await req.json().catch(() => null));
        if (!datos.success) return NextResponse.json(mensajeZod(datos.error), { status: 400 });
        const { anterior, plan } = await registrarAvance(params.id, datos.data, { userId: auth.userId, nombre: auth.nombre, gestiona: auth.puede('okr.gestionar') });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'PLAN_ACCION_KPI', entityId: plan.id, oldValue: { avance: anterior }, newValue: { avance: plan.avance, estado: plan.estado }, metadata: { avance: true, comentario: datos.data.comentario } });
        return NextResponse.json(plan);
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error registrando avance:', error);
        return NextResponse.json({ error: 'No se pudo registrar el avance' }, { status: 500 });
    }
}
