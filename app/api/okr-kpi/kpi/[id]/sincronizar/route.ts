import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { actualizacionEsquema, mensajeZod } from '@/lib/okr/esquemas';
import { filaKpi } from '@/lib/okr/kpiServidor';
import { actualizarKpi } from '@/lib/okr/kpiAutomatico';
import { respuestaDeError } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/**
 * "Actualizar ahora" y "Recalcular período" de un indicador automático: ejecuta su dataset y guarda el valor del
 * período que corresponde (o del pedido, si la consulta usa variables de período). Si el valor no cambió, no crea un
 * registro nuevo. Una falla queda en el indicador y vuelve con su motivo (422).
 */
export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    // Sin cuerpo: el período que corresponde.
    const texto = await req.text();
    let cuerpo: unknown = {};
    if (texto.trim()) {
        try { cuerpo = JSON.parse(texto); } catch { return NextResponse.json({ error: 'El cuerpo no es JSON válido' }, { status: 400 }); }
    }
    const parsed = actualizacionEsquema.safeParse(cuerpo);
    if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

    try {
        const r = await actualizarKpi(params.id, { periodo: parsed.data.periodo ?? null, usuario: { userId: auth.userId, nombre: auth.nombre ?? null } });
        const kpi = await filaKpi(params.id);
        if (r.resultado === 'error') {
            return NextResponse.json({ error: r.mensaje, periodo: r.periodo, ejecucionId: r.ejecucionId, kpi }, { status: 422 });
        }
        return NextResponse.json(
            { resultado: r.resultado, valor: r.valor, periodo: r.periodo, ejecucionId: r.ejecucionId, kpi },
            { status: r.resultado === 'actualizado' ? 201 : 200 }
        );
    } catch (error) {
        const e = respuestaDeError(error);
        if (e) return NextResponse.json(e.cuerpo, { status: e.estado });
        console.error('Error syncing KPI:', error);
        return NextResponse.json({ error: 'No se pudo actualizar el indicador' }, { status: 500 });
    }
}
