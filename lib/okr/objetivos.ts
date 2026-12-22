/**
 * Objetivos (OKR): tipos, estados, avance a partir de sus indicadores y motivos por los que un objetivo requiere
 * atención. Lógica pura, sin Prisma: la usan la API, el motor de cumplimiento y la pantalla.
 */
import type { Periodo } from './periodos';

export const TIPOS_OKR = ['estrategico', 'area', 'calidad'] as const;
export type TipoOkr = (typeof TIPOS_OKR)[number];
export const ETIQUETA_TIPO_OKR: Record<TipoOkr, string> = { estrategico: 'Estratégico', area: 'De área', calidad: 'De calidad' };

export const ESTADOS_OKR = ['Activo', 'Cerrado', 'Cancelado'] as const;
export type EstadoOkr = (typeof ESTADOS_OKR)[number];

export const FRECUENCIAS_REVISION = ['Mensual', 'Trimestral', 'Semestral', 'Anual'] as const;

export type EstadoCumplimientoKpi = 'Cumple' | 'En Riesgo' | 'No Cumple';
export type EstadoCumplimientoOkr = 'Verde' | 'Amarillo' | 'Rojo' | 'Sin datos';

// ── Cumplimiento de un KPI ───────────────────────────────────────────

/**
 * Estado de cumplimiento de un KPI dado un valor y su objetivo (sin cambios en la fase 5; el sentido del indicador
 * llega en la fase 6):
 *  - valor ≥ objetivo         → Cumple
 *  - valor ≥ objetivo × 0,9   → En Riesgo
 *  - menor                    → No Cumple
 */
export function calcularCumplimientoKpi(valorObtenido: number, valorObjetivo: number, valorMaximoEsperado?: number | null): { estado: EstadoCumplimientoKpi; porcentaje: number } {
    if (valorObjetivo === 0) return { estado: 'Cumple', porcentaje: 100 };
    const divisor = valorMaximoEsperado ?? valorObjetivo;
    const porcentaje = Math.min((valorObtenido / (divisor === 0 ? 1 : divisor)) * 100, 200);
    if (valorObtenido >= valorObjetivo) return { estado: 'Cumple', porcentaje };
    if (valorObtenido >= valorObjetivo * 0.9) return { estado: 'En Riesgo', porcentaje };
    return { estado: 'No Cumple', porcentaje };
}

// ── Avance de un OKR ────────────────────────────────────────────────

export interface KpiParaAvance {
    valorObjetivo: number;
    valorMaximoEsperado?: number | null;
    ultimoValor: number | null;
    estado: string;
}

export interface AvanceOkr {
    porcentajeAvance: number;
    estadoCumplimiento: EstadoCumplimientoOkr;
    /** KPI activos con al menos un valor. */
    conDatos: number;
    /** KPI activos. */
    total: number;
}

/**
 * Avance del OKR: promedio del cumplimiento (hasta 100 %) de los KPI activos **que tienen datos**. Un KPI sin datos
 * no cuenta como 0 % (antes sí, D2): se informa aparte cuántos tienen datos ("3 de 4 con datos").
 * Verde desde 100 %, amarillo desde 70 %, rojo por debajo.
 */
export function calcularAvanceOkr(kpis: KpiParaAvance[]): AvanceOkr {
    const activos = kpis.filter(k => k.estado === 'Activo');
    const conDatos = activos.filter(k => k.ultimoValor !== null && Number.isFinite(k.ultimoValor));
    if (conDatos.length === 0) return { porcentajeAvance: 0, estadoCumplimiento: 'Sin datos', conDatos: 0, total: activos.length };
    const suma = conDatos.reduce((acc, k) => acc + Math.min(calcularCumplimientoKpi(k.ultimoValor!, k.valorObjetivo, k.valorMaximoEsperado).porcentaje, 100), 0);
    const porcentajeAvance = Math.round((suma / conDatos.length) * 100) / 100;
    const estadoCumplimiento: EstadoCumplimientoOkr = porcentajeAvance >= 100 ? 'Verde' : porcentajeAvance >= 70 ? 'Amarillo' : 'Rojo';
    return { porcentajeAvance, estadoCumplimiento, conDatos: conDatos.length, total: activos.length };
}

// ── Requiere atención ───────────────────────────────────────────────

export type TipoMotivoAtencion = 'vencido' | 'avance' | 'no_cumple' | 'pendiente' | 'planes_vencidos';

export interface MotivoAtencion {
    tipo: TipoMotivoAtencion;
    texto: string;
}

export interface KpiParaAtencion {
    estado: string;
    estadoCumplimiento: string | null;
    /** El período cerrado sin registrar (de `registroPendiente`). */
    pendiente: Periodo | null;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Por qué un objetivo activo requiere atención: vigencia terminada sin cerrarlo, avance en rojo, KPI que no cumplen,
 * KPI sin registrar en su último período cerrado o planes de acción vencidos. Lista vacía: está en orden. Un objetivo
 * cerrado o cancelado no pide atención.
 * `fechaFin` y `hoy` son fechas de calendario ("2026-12-31").
 */
export function motivosAtencion(okr: {
    estado: string;
    estadoCumplimiento: string | null;
    kpis: KpiParaAtencion[];
    planesVencidos: number;
    fechaFin?: string | null;
    hoy?: string;
}): MotivoAtencion[] {
    if (okr.estado !== 'Activo') return [];
    const activos = okr.kpis.filter(k => k.estado === 'Activo');
    const motivos: MotivoAtencion[] = [];
    if (okr.fechaFin && okr.hoy && okr.fechaFin < okr.hoy) {
        const [a, m, d] = okr.fechaFin.split('-');
        motivos.push({ tipo: 'vencido', texto: `La vigencia terminó el ${d}/${m}/${a} y sigue activo` });
    }
    if (okr.estadoCumplimiento === 'Rojo') motivos.push({ tipo: 'avance', texto: 'Avance por debajo del 70 %' });
    const noCumplen = activos.filter(k => k.estadoCumplimiento === 'No Cumple').length;
    if (noCumplen > 0) motivos.push({ tipo: 'no_cumple', texto: `${plural(noCumplen, 'indicador no cumple', 'indicadores no cumplen')}` });
    const pendientes = activos.filter(k => k.pendiente).length;
    if (pendientes > 0) motivos.push({ tipo: 'pendiente', texto: `${plural(pendientes, 'indicador sin registrar', 'indicadores sin registrar')} en su último período` });
    if (okr.planesVencidos > 0) motivos.push({ tipo: 'planes_vencidos', texto: `${plural(okr.planesVencidos, 'plan de acción vencido', 'planes de acción vencidos')}` });
    return motivos;
}

/** Estados de una tarea que cierran un plan de acción (los mismos que el filtro "Cerrado" de planes). */
export const ESTADOS_PLAN_CERRADO = ['cerrada', 'completada', 'cancelada', 'anulada'];
