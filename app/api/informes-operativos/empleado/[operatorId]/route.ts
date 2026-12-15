import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { historialEmpleado } from '@/lib/informesOperativos/calculo';
import { periodoDe } from '@/lib/informesOperativos/tipos';
import { SIN_CACHE, periodoSchema, respuestaError } from '@/lib/informesOperativos/servicio';

export const dynamic = 'force-dynamic';

/**
 * GET /api/informes-operativos/empleado/[operatorId]?tipo=semanal&fecha=2026-12-10 — evolución de la persona en los
 * últimos 12 períodos que terminan en el que contiene la fecha. Siempre desde los registros actuales.
 */
export async function GET(req: Request, { params }: { params: Promise<{ operatorId: string }> }) {
    const { operatorId } = await params;
    const acceso = await exigirAcceso(req, ['informes_operativos.ver', 'informes_operativos.gestionar'], 'No tenés permiso para ver los informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    const sp = new URL(req.url).searchParams;
    const parsed = periodoSchema.safeParse({ tipo: sp.get('tipo'), fecha: sp.get('fecha') });
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    try {
        const h = await historialEmpleado(operatorId, periodoDe(parsed.data.tipo, parsed.data.fecha));
        if (!h) return NextResponse.json({ error: 'Persona no encontrada' }, { status: 404 });
        return NextResponse.json(h, { headers: SIN_CACHE });
    } catch (e) {
        return respuestaError(e, 'historial de persona');
    }
}
