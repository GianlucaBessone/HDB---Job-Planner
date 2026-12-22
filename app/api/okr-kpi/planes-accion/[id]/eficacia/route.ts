import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { eficaciaEsquema, mensajeZod } from '@/lib/okr/esquemas';
import { respuestaDeError } from '@/lib/okr/errores';
import { verificarEficacia } from '@/lib/okr/planesServidor';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Verifica la eficacia de un plan cerrado (queda como VerificacionEficacia, con quién y cuándo). */
export async function POST(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const datos = eficaciaEsquema.safeParse(await req.json().catch(() => null));
        if (!datos.success) return NextResponse.json(mensajeZod(datos.error), { status: 400 });
        const plan = await verificarEficacia(params.id, datos.data, { userId: auth.userId, nombre: auth.nombre });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'APPROVE', entity: 'PLAN_ACCION_KPI', entityId: plan.id, newValue: { eficacia: plan.eficacia, resultado: datos.data.resultado }, metadata: { eficacia: true } });
        return NextResponse.json(plan);
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error verificando eficacia:', error);
        return NextResponse.json({ error: 'No se pudo registrar la verificación' }, { status: 500 });
    }
}
