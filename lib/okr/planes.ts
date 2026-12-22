/**
 * Planes de acción de indicadores (fase 10): el desvío que los origina, el vencimiento y la eficacia que se sugiere
 * al verificarlos. Lógica pura, sin base.
 *
 * Un plan es una `Tarea` con `kpiId` (P31). Nace de un desvío: el último registro del indicador no cumple, o los dos
 * últimos están en riesgo. Al cerrarlo se pide el resultado; después, con los períodos siguientes, se verifica si fue
 * eficaz.
 */
import type { EstadoCumplimientoKpi } from './indicadores';
import { diasEntre } from './calidad';

export const ESTADOS_PLAN = ['Pendiente', 'En Curso', 'Cerrado'] as const;
export type EstadoPlan = (typeof ESTADOS_PLAN)[number];

export const PRIORIDADES_PLAN = ['baja', 'media', 'alta', 'urgente'] as const;
export type PrioridadPlan = (typeof PRIORIDADES_PLAN)[number];
export const ETIQUETA_PRIORIDAD: Record<PrioridadPlan, string> = { baja: 'Baja', media: 'Media', alta: 'Alta', urgente: 'Urgente' };
export const prioridadValida = (v: string | null | undefined): PrioridadPlan =>
    (PRIORIDADES_PLAN as readonly string[]).includes((v ?? '').toLowerCase()) ? ((v as string).toLowerCase() as PrioridadPlan) : 'media';

export const EFICACIAS = ['Pendiente', 'Eficaz', 'Ineficaz'] as const;
export type Eficacia = (typeof EFICACIAS)[number];

/** Días antes del compromiso en que un plan abierto pasa a "por vencer". */
export const DIAS_POR_VENCER_PLAN = 7;
/** Períodos siguientes que se miran para sugerir la eficacia. */
export const PERIODOS_EFICACIA = 2;

// ── Desvío ───────────────────────────────────────────────────────────────────────────────────────────────

export interface RegistroEvaluado {
    id: string;
    /** Clave del período ("2026-11", "2026-W47"…). */
    clave: string;
    etiqueta: string;
    valor: number;
    estado: EstadoCumplimientoKpi;
}

export type MotivoDesvio = 'no_cumple' | 'riesgo_sostenido';

export interface Desvio {
    registroId: string;
    clave: string;
    etiqueta: string;
    valor: number;
    estado: EstadoCumplimientoKpi;
    motivo: MotivoDesvio;
}

/**
 * El desvío de un indicador según sus registros vigentes (del más reciente al más viejo): el último no cumple, o el
 * último y el anterior están en riesgo. Null si el último cumple o no hay registros.
 */
export function desvioDe(registros: readonly RegistroEvaluado[]): Desvio | null {
    const [ultimo, anterior] = registros;
    if (!ultimo) return null;
    const base = { registroId: ultimo.id, clave: ultimo.clave, etiqueta: ultimo.etiqueta, valor: ultimo.valor, estado: ultimo.estado };
    if (ultimo.estado === 'No Cumple') return { ...base, motivo: 'no_cumple' };
    if (ultimo.estado === 'En Riesgo' && anterior?.estado === 'En Riesgo') return { ...base, motivo: 'riesgo_sostenido' };
    return null;
}

export const TEXTO_MOTIVO: Record<MotivoDesvio, string> = {
    no_cumple: 'No cumple',
    riesgo_sostenido: 'En riesgo dos períodos seguidos',
};

/**
 * Un desvío está tratado si el indicador tiene un plan abierto, o si ya hubo un plan para ese registro o creado
 * después de él (aunque se haya cerrado: el desvío sigue siendo el último registro hasta que se cargue otro). Un plan
 * cerrado y verificado como no eficaz no lo trata: hace falta otro.
 */
export function desvioTratado(
    desvio: Desvio | null,
    planes: readonly { abierto: boolean; kpiRegistroId: string | null; creado: string; ineficaz?: boolean }[],
    registroCreado: string | null
): boolean {
    if (!desvio) return true;
    return planes.some(p => p.abierto || (!p.ineficaz && (p.kpiRegistroId === desvio.registroId || (!!registroCreado && p.creado >= registroCreado))));
}

// ── Vencimiento ──────────────────────────────────────────────────────────────────────────────────────────

export type EstadoVencimiento = 'sin_fecha' | 'a_tiempo' | 'por_vencer' | 'vencido' | 'cerrado_a_tiempo' | 'cerrado_tarde';

export interface Vencimiento {
    estado: EstadoVencimiento;
    /** Abierto: días que faltan (negativo = vencido). Cerrado tarde: días de atraso. */
    dias: number | null;
    texto: string;
}

const dia = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** En qué punto está el compromiso de un plan hoy (fechas AAAA-MM-DD; `hoy` en la zona de la organización). */
export function vencimientoPlan(p: { fechaCompromiso: string | null; cerrado: boolean; fechaCierre?: string | null }, hoy: string): Vencimiento {
    const compromiso = dia(p.fechaCompromiso);
    if (p.cerrado) {
        const cierre = dia(p.fechaCierre) ?? hoy;
        if (!compromiso) return { estado: 'cerrado_a_tiempo', dias: null, texto: 'Cerrado' };
        const atraso = diasEntre(compromiso, cierre);
        return atraso > 0
            ? { estado: 'cerrado_tarde', dias: atraso, texto: `Cerrado con ${plural(atraso, 'día', 'días')} de atraso` }
            : { estado: 'cerrado_a_tiempo', dias: 0, texto: 'Cerrado a tiempo' };
    }
    if (!compromiso) return { estado: 'sin_fecha', dias: null, texto: 'Sin fecha' };
    const faltan = diasEntre(hoy, compromiso);
    if (faltan < 0) return { estado: 'vencido', dias: faltan, texto: faltan === -1 ? 'Venció ayer' : `Vencido hace ${-faltan} días` };
    if (faltan === 0) return { estado: 'por_vencer', dias: 0, texto: 'Vence hoy' };
    if (faltan <= DIAS_POR_VENCER_PLAN) return { estado: 'por_vencer', dias: faltan, texto: faltan === 1 ? 'Vence mañana' : `Vence en ${faltan} días` };
    return { estado: 'a_tiempo', dias: faltan, texto: `Vence en ${faltan} días` };
}

// ── Eficacia ─────────────────────────────────────────────────────────────────────────────────────────────

export interface SugerenciaEficacia {
    sugerencia: 'Eficaz' | 'Ineficaz' | null;
    /** Los períodos que se miraron, del más viejo al más reciente. */
    periodos: RegistroEvaluado[];
    faltan: number;
    texto: string;
}

/**
 * La eficacia que se sugiere al verificar un plan cerrado: se miran los primeros `n` períodos registrados desde el
 * cierre (el del cierre incluido) y posteriores al desvío. Eficaz si todos cumplen; ineficaz si alguno no cumple o
 * queda en riesgo. Sin sugerencia mientras falten períodos. Es una sugerencia: decide quien verifica.
 */
export function eficaciaSugerida(
    registros: readonly RegistroEvaluado[],
    opciones: { claveCierre: string; claveDesvio?: string | null; n?: number }
): SugerenciaEficacia {
    const n = opciones.n ?? PERIODOS_EFICACIA;
    const periodos = registros
        .filter(r => r.clave >= opciones.claveCierre && (!opciones.claveDesvio || r.clave > opciones.claveDesvio))
        .sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0))
        .slice(0, n);
    const faltan = n - periodos.length;
    if (faltan > 0) {
        return {
            sugerencia: null,
            periodos,
            faltan,
            texto: periodos.length === 0
                ? `Todavía no hay registros desde el cierre: se sugiere con ${plural(n, 'período', 'períodos')}.`
                : `Falta${faltan === 1 ? '' : 'n'} ${plural(faltan, 'período', 'períodos')} para sugerir (${periodos.map(p => `${p.etiqueta}: ${p.estado.toLowerCase()}`).join(', ')}).`,
        };
    }
    const todosCumplen = periodos.every(p => p.estado === 'Cumple');
    const detalle = periodos.map(p => `${p.etiqueta}: ${p.estado.toLowerCase()}`).join(', ');
    return {
        sugerencia: todosCumplen ? 'Eficaz' : 'Ineficaz',
        periodos,
        faltan: 0,
        texto: todosCumplen ? `Cumplió en los ${n} períodos siguientes (${detalle}).` : `No se sostuvo en los ${n} períodos siguientes (${detalle}).`,
    };
}

// ── Avance ───────────────────────────────────────────────────────────────────────────────────────────────

/** El comentario que deja una actualización de avance (queda como historia en `TareaComentario`). */
export function textoAvance(anterior: number, nuevo: number, comentario: string): string {
    const cambio = anterior === nuevo ? `Avance ${nuevo} %` : `Avance ${anterior} % → ${nuevo} %`;
    return `${cambio}. ${comentario.trim()}`;
}

/** El estado de la tarea después de registrar avance: un plan pendiente con avance pasa a en curso. */
export function estadoTrasAvance(estado: string, porcentaje: number): string {
    return estado === 'pendiente' && porcentaje > 0 ? 'en_progreso' : estado;
}
