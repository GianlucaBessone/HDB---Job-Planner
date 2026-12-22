/**
 * Objetivos (OKR): tipos, estados, avance a partir de sus indicadores y motivos por los que un objetivo requiere
 * atención. Lógica pura, sin Prisma: la usan la API, el motor de cumplimiento y la pantalla.
 */
import type { Periodo } from './periodos';
import { calcularCumplimiento, type EstadoCumplimientoKpi, type MetaKpi } from './indicadores';

export const TIPOS_OKR = ['estrategico', 'area', 'calidad'] as const;
export type TipoOkr = (typeof TIPOS_OKR)[number];
export const ETIQUETA_TIPO_OKR: Record<TipoOkr, string> = { estrategico: 'Estratégico', area: 'De área', calidad: 'De calidad' };

export const ESTADOS_OKR = ['Activo', 'Cerrado', 'Cancelado'] as const;
export type EstadoOkr = (typeof ESTADOS_OKR)[number];

export const FRECUENCIAS_REVISION = ['Mensual', 'Trimestral', 'Semestral', 'Anual'] as const;

export type { EstadoCumplimientoKpi } from './indicadores';
export type EstadoCumplimientoOkr = 'Verde' | 'Amarillo' | 'Rojo' | 'Sin datos';

// ── Cumplimiento de un KPI ───────────────────────────────────────────

/** Estado y porcentaje de cumplimiento de un valor según el sentido del KPI (ver `calcularCumplimiento`). */
export function calcularCumplimientoKpi(valorObtenido: number, meta: MetaKpi): { estado: EstadoCumplimientoKpi; porcentaje: number } {
    return calcularCumplimiento(valorObtenido, meta);
}

// ── Avance de un OKR ────────────────────────────────────────────────

export interface KpiParaAvance extends MetaKpi {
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
    const suma = conDatos.reduce((acc, k) => acc + Math.min(calcularCumplimiento(k.ultimoValor!, k).porcentaje, 100), 0);
    const porcentajeAvance = Math.round((suma / conDatos.length) * 100) / 100;
    const estadoCumplimiento: EstadoCumplimientoOkr = porcentajeAvance >= 100 ? 'Verde' : porcentajeAvance >= 70 ? 'Amarillo' : 'Rojo';
    return { porcentajeAvance, estadoCumplimiento, conDatos: conDatos.length, total: activos.length };
}

// ── Requiere atención ───────────────────────────────────────────────

export type TipoMotivoAtencion = 'vencido' | 'avance' | 'no_cumple' | 'pendiente' | 'desactualizado' | 'planes_vencidos';

export interface MotivoAtencion {
    tipo: TipoMotivoAtencion;
    texto: string;
}

export interface KpiParaAtencion {
    estado: string;
    estadoCumplimiento: string | null;
    /** Manual: el período cerrado sin registrar (de `estadoCarga`). */
    pendiente: Periodo | null;
    /** Automático: el período cerrado sin actualizar. */
    desactualizado?: Periodo | null;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Por qué un objetivo activo requiere atención: vigencia terminada sin cerrarlo, avance en rojo, KPI que no cumplen,
 * KPI manuales sin registrar o automáticos sin actualizar en su último período cerrado, o planes de acción vencidos. Lista vacía: está en orden. Un objetivo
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
    const desactualizados = activos.filter(k => k.desactualizado).length;
    if (desactualizados > 0) motivos.push({ tipo: 'desactualizado', texto: `${plural(desactualizados, 'indicador automático sin actualizar', 'indicadores automáticos sin actualizar')} en su último período` });
    if (okr.planesVencidos > 0) motivos.push({ tipo: 'planes_vencidos', texto: `${plural(okr.planesVencidos, 'plan de acción vencido', 'planes de acción vencidos')}` });
    return motivos;
}

/** Estados de una tarea que cierran un plan de acción (los mismos que el filtro "Cerrado" de planes). */
export const ESTADOS_PLAN_CERRADO = ['cerrada', 'completada', 'cancelada', 'anulada'];

/** "un objetivo", "3 objetivos y 2 indicadores", "un indicador". */
export function textoUsos(objetivos: number, indicadores: number): string {
    const parte = (n: number, uno: string, varios: string) => (n === 1 ? `un ${uno}` : `${n} ${varios}`);
    const partes = [objetivos > 0 ? parte(objetivos, 'objetivo', 'objetivos') : '', indicadores > 0 ? parte(indicadores, 'indicador', 'indicadores') : ''].filter(Boolean);
    return partes.join(' y ') || 'nadie';
}
