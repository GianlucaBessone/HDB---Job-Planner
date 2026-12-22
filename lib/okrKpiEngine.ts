import { prisma } from './prisma';
import { calcularAvanceOkr, calcularCumplimientoKpi } from './okr/objetivos';

// El cálculo puro (cumplimiento de un KPI y avance de un OKR) está en lib/okr/objetivos.ts.
export { calcularAvanceOkr, calcularCumplimientoKpi } from './okr/objetivos';
export type { EstadoCumplimientoKpi, EstadoCumplimientoOkr } from './okr/objetivos';

// ── Recalcular tras nueva medición ────────────────────────────────────

/**
 * Recalcula el estado de cumplimiento de un KPI y actualiza el avance del OKR padre.
 * Se invoca después de registrar una nueva medición.
 */
export async function recalcularTrasNuevaMedicion(kpiId: string): Promise<void> {
    // 1. Obtener KPI con su último valor y objetivo
    const kpi = await prisma.kpi.findUnique({
        where: { id: kpiId },
        select: {
            id: true,
            valorObjetivo: true,
            valorMaximoEsperado: true,
            ultimoValor: true,
            okrId: true,
        },
    });

    if (!kpi) return;

    // 2. Obtener la medición más reciente
    const ultimaMedicion = await prisma.kpiHistorico.findFirst({
        where: { kpiId },
        orderBy: { fechaMedicion: 'desc' },
        select: { valorObtenido: true },
    });

    const ultimoValor = ultimaMedicion?.valorObtenido ?? null;

    // 3. Calcular cumplimiento KPI
    let estadoCumplimiento: string | null = null;
    if (ultimoValor !== null) {
        const resultado = calcularCumplimientoKpi(ultimoValor, kpi.valorObjetivo, kpi.valorMaximoEsperado);
        estadoCumplimiento = resultado.estado;
    }

    // 4. Actualizar KPI
    await prisma.kpi.update({
        where: { id: kpiId },
        data: {
            ultimoValor,
            estadoCumplimiento,
        },
    });

    // 5. Recalcular OKR padre
    await recalcularAvanceOkr(kpi.okrId);
}

/**
 * Recalcula el avance global de un OKR basado en todos sus KPIs.
 */
export async function recalcularAvanceOkr(okrId: string): Promise<void> {
    const kpis = await prisma.kpi.findMany({
        where: { okrId, eliminadoEn: null },
        select: {
            valorObjetivo: true,
            valorMaximoEsperado: true,
            ultimoValor: true,
            estado: true,
        },
    });

    const resultado = calcularAvanceOkr(kpis);

    await prisma.okr.update({
        where: { id: okrId },
        data: {
            porcentajeAvance: resultado.porcentajeAvance,
            estadoCumplimiento: resultado.estadoCumplimiento,
        },
    });
}
