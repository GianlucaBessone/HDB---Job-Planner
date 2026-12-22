import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAuditLote } from '@/lib/audit';
import { withIdempotency } from '@/lib/idempotency';
import { loteEsquema, mensajeZod } from '@/lib/okr/esquemas';
import { registrarLote } from '@/lib/okr/planillaServidor';
import { respuestaDeError } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/**
 * Guarda los valores de la planilla en una sola operación. Cada fila vuelve con su resultado: guardada, con error
 * (no se guarda) o en conflicto (otra persona cargó el período mientras tanto: hay que confirmar el reemplazo). Con
 * `X-Idempotency-Key`, un reintento del mismo guardado devuelve la misma respuesta sin volver a guardar.
 */
export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    return withIdempotency(req, async () => {
        try {
            const parsed = loteEsquema.safeParse(await req.json().catch(() => null));
            if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

            const { resultado, auditables } = await registrarLote(parsed.data.filas, { userId: auth.userId, nombre: auth.nombre ?? null });
            await logAuditLote(
                auditables.map(a => ({
                    userId: auth.userId,
                    userName: auth.nombre,
                    action: a.anteriorId ? 'UPDATE' : 'CREATE',
                    entity: 'KPI_MEDICION',
                    entityId: a.registroId,
                    oldValue: a.anteriorId ? { id: a.anteriorId, valorObtenido: a.anteriorValor } : undefined,
                    newValue: { id: a.registroId, valorObtenido: a.valor, periodo: a.periodo },
                    metadata: { kpiId: a.kpiId, kpiCodigo: a.codigoKpi, periodo: a.periodo, reemplaza: a.anteriorId, lote: true },
                }))
            );
            return NextResponse.json(resultado, { status: resultado.guardados > 0 ? 201 : 200 });
        } catch (error) {
            const e = respuestaDeError(error);
            if (e) return NextResponse.json(e.cuerpo, { status: e.estado });
            console.error('Error saving KPI batch:', error);
            return NextResponse.json({ error: 'No se pudieron guardar los valores' }, { status: 500 });
        }
    });
}
