import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { recalcularAvanceOkr, recalcularKpi } from '@/lib/okrKpiEngine';
import { bajaEsquema, kpiEdicionEsquema, mensajeZod, validarKpiCombinado } from '@/lib/okr/esquemas';
import { datosDeKpi, entradaDeKpi } from '@/lib/okr/kpiDatos';
import { CAMPOS_AUDITORIA_KPI, WHERE_KPI_VISIBLE, detalleKpi, filaKpi } from '@/lib/okr/kpiServidor';
import { bajaKpi, respuestaDeError } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Detalle: la fila del indicador, todos sus registros (con los reemplazados) y sus planes de acción. */
export async function GET(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const detalle = await detalleKpi(params.id);
        if (!detalle) return NextResponse.json({ error: 'Indicador no encontrado' }, { status: 404 });
        return NextResponse.json(detalle, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching KPI:', error);
        return NextResponse.json({ error: 'No se pudo leer el indicador' }, { status: 500 });
    }
}

/** Edición: lo que llega se combina con lo guardado y se valida completo. Recalcula el cumplimiento con la meta nueva. */
export async function PUT(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const cambios = kpiEdicionEsquema.safeParse(await req.json().catch(() => null));
        if (!cambios.success) return NextResponse.json(mensajeZod(cambios.error), { status: 400 });

        const existing = await prisma.kpi.findFirst({ where: { id: params.id, ...WHERE_KPI_VISIBLE }, select: CAMPOS_AUDITORIA_KPI });
        if (!existing) return NextResponse.json({ error: 'Indicador no encontrado' }, { status: 404 });

        const combinado = validarKpiCombinado(entradaDeKpi(existing), cambios.data);
        if (!combinado.success) return NextResponse.json(mensajeZod(combinado.error), { status: 400 });
        const r = await datosDeKpi(combinado.data, existing);
        if (r.error || !r.datos) return NextResponse.json({ error: r.error }, { status: 400 });

        const kpi = await prisma.kpi.update({
            where: { id: params.id },
            data: { ...r.datos, usuarioModificacionId: auth.userId },
            select: CAMPOS_AUDITORIA_KPI,
        });
        await recalcularKpi(kpi.id);
        if (existing.okrId && existing.okrId !== kpi.okrId) await recalcularAvanceOkr(existing.okrId);

        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'KPI', entityId: kpi.id, oldValue: existing, newValue: kpi });

        return NextResponse.json(await filaKpi(kpi.id));
    } catch (error) {
        console.error('Error updating KPI:', error);
        return NextResponse.json({ error: 'No se pudo guardar el indicador' }, { status: 500 });
    }
}

/** Baja lógica (requiere `okr.eliminar`): motivo, y el código escrito si tiene registros. Sus registros y planes se conservan. */
export async function DELETE(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.eliminar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = bajaEsquema.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

        const { kpi, impacto } = await bajaKpi(params.id, parsed.data, auth.userId);
        await recalcularAvanceOkr(kpi.okrId);
        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: 'DELETE',
            entity: 'KPI',
            entityId: params.id,
            oldValue: { ...kpi, eliminadoEn: null, motivoEliminacion: null },
            metadata: { bajaLogica: true, motivo: parsed.data.motivo, registros: impacto.registros, planesCerrados: impacto.planesCerrados },
        });
        return NextResponse.json({ success: true });
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error deleting KPI:', error);
        return NextResponse.json({ error: 'No se pudo dar de baja el indicador' }, { status: 500 });
    }
}
