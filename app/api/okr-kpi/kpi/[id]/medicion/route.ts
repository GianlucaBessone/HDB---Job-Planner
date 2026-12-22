import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { mensajeZod, registroEsquema } from '@/lib/okr/esquemas';
import { filaKpi, listarRegistros, registrarValor } from '@/lib/okr/kpiServidor';
import { respuestaDeError } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Registros del indicador (`?reemplazados=1` incluye los valores corregidos). */
export async function GET(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const sp = new URL(req.url).searchParams;
        return NextResponse.json(await listarRegistros({ kpiId: params.id, incluirReemplazados: sp.get('reemplazados') === '1', limite: Number(sp.get('limit')) || 500 }));
    } catch (error) {
        console.error('Error fetching KPI records:', error);
        return NextResponse.json({ error: 'No se pudieron leer los registros' }, { status: 500 });
    }
}

/**
 * Registra el valor de un período. Si el período ya tiene uno, hay que mandar `reemplazaId` (el registro que se vio):
 * el anterior queda como reemplazado. 409 si otra persona lo cargó antes o si el indicador es automático.
 */
export async function POST(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = registroEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

        const r = await registrarValor(params.id, parsed.data, { userId: auth.userId, nombre: auth.nombre ?? null });
        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: r.anterior ? 'UPDATE' : 'CREATE',
            entity: 'KPI_MEDICION',
            entityId: r.registro.id,
            oldValue: r.anterior ?? undefined,
            newValue: r.registro,
            metadata: { kpiId: params.id, kpiCodigo: r.kpi.codigoKpi, periodo: r.periodo.clave, reemplaza: r.anterior?.id ?? null, plan: r.plan?.id ?? null },
        });
        if (r.plan) {
            await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'CREATE', entity: 'PLAN_ACCION_KPI', entityId: r.plan.id, newValue: r.plan, metadata: { kpiId: params.id, registroId: r.registro.id } });
        }

        return NextResponse.json({ registro: r.registro, reemplazado: r.anterior?.id ?? null, plan: r.plan, kpi: await filaKpi(params.id) }, { status: 201 });
    } catch (error) {
        const e = respuestaDeError(error);
        if (e) return NextResponse.json(e.cuerpo, { status: e.estado });
        console.error('Error creating KPI record:', error);
        return NextResponse.json({ error: 'No se pudo registrar el valor' }, { status: 500 });
    }
}
