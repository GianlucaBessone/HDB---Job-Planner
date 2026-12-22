import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { generateCodigoKpi } from '@/lib/codeGenerator';
import { recalcularKpi } from '@/lib/okrKpiEngine';
import { kpiEsquema, mensajeZod } from '@/lib/okr/esquemas';
import { datosDeKpi } from '@/lib/okr/kpiDatos';
import { CAMPOS_AUDITORIA_KPI, filaKpi, listarKpis } from '@/lib/okr/kpiServidor';

export const dynamic = 'force-dynamic';

/** Indicadores visibles como filas livianas: último valor, tendencia de 12 períodos, pendientes y planes. */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        return NextResponse.json(await listarKpis(), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching KPIs:', error);
        return NextResponse.json({ error: 'No se pudieron leer los indicadores' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = kpiEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

        const r = await datosDeKpi(parsed.data, null);
        if (r.error || !r.datos) return NextResponse.json({ error: r.error }, { status: 400 });

        const codigoKpi = await generateCodigoKpi();
        const kpi = await prisma.kpi.create({
            data: {
                ...(r.datos as any),
                codigoKpi,
                estado: parsed.data.estado ?? 'Activo',
                esSgi: parsed.data.esSgi === true,
                usuarioCreacionId: auth.userId,
                usuarioModificacionId: auth.userId,
            },
            select: CAMPOS_AUDITORIA_KPI,
        });
        await recalcularKpi(kpi.id);

        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'CREATE', entity: 'KPI', entityId: kpi.id, newValue: kpi });

        return NextResponse.json(await filaKpi(kpi.id), { status: 201 });
    } catch (error) {
        console.error('Error creating KPI:', error);
        return NextResponse.json({ error: 'No se pudo crear el indicador' }, { status: 500 });
    }
}
