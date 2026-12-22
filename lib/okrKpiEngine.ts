import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { calcularAvanceOkr, calcularCumplimientoKpi } from './okr/objetivos';

// El cálculo puro (cumplimiento de un KPI según su sentido y avance de un OKR) está en lib/okr/indicadores.ts y
// lib/okr/objetivos.ts.
export { calcularAvanceOkr, calcularCumplimientoKpi } from './okr/objetivos';
export type { EstadoCumplimientoKpi, EstadoCumplimientoOkr } from './okr/objetivos';

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Recalcula el último valor y el cumplimiento de un KPI (el registro vigente del período más reciente) y el avance
 * de su objetivo. Se llama después de registrar, corregir o cambiar la meta. Devuelve el objetivo del KPI.
 */
export async function recalcularKpi(kpiId: string, db: Db = prisma, opciones: { conObjetivo?: boolean } = {}): Promise<string | null> {
    const kpi = await db.kpi.findUnique({
        where: { id: kpiId },
        select: { okrId: true, valorObjetivo: true, valorMinimoAceptable: true, valorMaximoEsperado: true, sentido: true },
    });
    if (!kpi) return null;

    const ultimo = await db.kpiHistorico.findFirst({
        where: { kpiId, estado: 'vigente' },
        orderBy: [{ periodoInicio: { sort: 'desc', nulls: 'last' } }, { fechaMedicion: 'desc' }, { createdAt: 'desc' }],
        select: { valorObtenido: true },
    });
    const ultimoValor = ultimo?.valorObtenido ?? null;
    const estadoCumplimiento = ultimoValor !== null ? calcularCumplimientoKpi(ultimoValor, kpi).estado : null;

    await db.kpi.update({ where: { id: kpiId }, data: { ultimoValor, estadoCumplimiento } });
    // Con `conObjetivo: false` (carga en lote) quien llama recalcula cada objetivo una sola vez.
    if (kpi.okrId && opciones.conObjetivo !== false) await recalcularAvanceOkr(kpi.okrId, db);
    return kpi.okrId;
}

/** @deprecated Usar `recalcularKpi`. */
export const recalcularTrasNuevaMedicion = (kpiId: string) => recalcularKpi(kpiId);

/** Recalcula el avance global de un OKR con sus KPI activos con datos. Sin objetivo, no hace nada. */
export async function recalcularAvanceOkr(okrId: string | null | undefined, db: Db = prisma): Promise<void> {
    if (!okrId) return;
    const kpis = await db.kpi.findMany({
        where: { okrId, eliminadoEn: null },
        select: { valorObjetivo: true, valorMinimoAceptable: true, valorMaximoEsperado: true, sentido: true, ultimoValor: true, estado: true },
    });
    const resultado = calcularAvanceOkr(kpis);
    await db.okr.update({
        where: { id: okrId },
        data: { porcentajeAvance: resultado.porcentajeAvance, estadoCumplimiento: resultado.estadoCumplimiento },
    });
}
