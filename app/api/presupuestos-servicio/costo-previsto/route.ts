import { NextRequest, NextResponse } from 'next/server';
import { sesion, leerBody, responderError } from '@/lib/presupuestosServicio/sesion';
import { costoPrevistoSchema } from '@/lib/presupuestosServicio/schemas';
import { costoPrevisto, momentoDeCostos } from '@/lib/presupuestosServicio/costoPrevisto';
import { veCostoManoObra, veCostosPrevistos } from '@/lib/presupuestosServicio/costosPermiso';

export const dynamic = 'force-dynamic';

/** POST: costo previsto de mano de obra y materiales de lo que se está editando. No guarda nada. */
export async function POST(req: NextRequest) {
    const s = await sesion(req, ['proyectos.costos', 'costos.cargar']);
    if (s instanceof NextResponse) return s;
    if (!veCostosPrevistos(s.acceso) || !s.acceso.puede('presupuestos.ver')) return NextResponse.json({ error: 'No tenés permiso para ver el costo previsto' }, { status: 403 });
    const body = await leerBody(req, costoPrevistoSchema);
    if (body instanceof NextResponse) return body;
    try {
        const d = body.data as { presupuestoId: string | null } & Omit<Parameters<typeof costoPrevisto>[0], 'momento'>;
        const c = await costoPrevisto({ ...d, momento: d.presupuestoId ? await momentoDeCostos(d.presupuestoId) : new Date() });
        return NextResponse.json({ manoObra: veCostoManoObra(s.acceso) ? c.manoObra : null, materiales: c.materiales }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        return responderError(e, 'presupuestos-servicio/costo-previsto');
    }
}
