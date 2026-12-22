/** Tonos y textos que comparten la pestaña, el detalle y los formularios de planes de acción. */
import type { BadgeTone } from '@/components/ui';
import { formatearValor, textoObjetivo } from '@/lib/okr/indicadores';
import { DIAS_POR_VENCER_PLAN, ETIQUETA_PRIORIDAD, TEXTO_MOTIVO, type Desvio, type EstadoVencimiento, type PrioridadPlan } from '@/lib/okr/planes';
import { hoyEn } from '@/lib/okr/calidad';
import { ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import type { KpiFila, PlanFila } from '@/lib/okr/tipos';

export const TONO_ESTADO_PLAN: Record<PlanFila['estado'], BadgeTone> = { Pendiente: 'warning', 'En Curso': 'info', Cerrado: 'neutral' };

export const TONO_PRIORIDAD: Record<PrioridadPlan, BadgeTone> = { baja: 'neutral', media: 'neutral', alta: 'warning', urgente: 'danger' };
export { ETIQUETA_PRIORIDAD };

/** Clase del texto del vencimiento (rojo vencido, amarillo por vencer). */
export const CLASE_VENCIMIENTO: Record<EstadoVencimiento, string> = {
    sin_fecha: 'text-muted-foreground',
    a_tiempo: 'text-muted-foreground',
    por_vencer: 'font-medium text-warning-700 dark:text-warning-300',
    vencido: 'font-medium text-danger-700 dark:text-danger-400',
    cerrado_a_tiempo: 'text-muted-foreground',
    cerrado_tarde: 'text-warning-700 dark:text-warning-300',
};

export const ETIQUETA_VENCIMIENTO: Record<string, string> = {
    vencido: 'Vencidos',
    por_vencer: `Vencen en ${DIAS_POR_VENCER_PLAN} días`,
    a_tiempo: 'A tiempo',
    sin_fecha: 'Sin fecha',
    cerrado_a_tiempo: 'Cerrados a tiempo',
    cerrado_tarde: 'Cerrados con atraso',
};

/** La eficacia como se muestra: pendiente de verificar, eficaz o no eficaz. */
export function eficaciaDe(p: PlanFila): { texto: string; tono: BadgeTone } | null {
    if (!p.eficacia) return null;
    if (p.eficacia === 'Eficaz') return { texto: 'Eficaz', tono: 'success' };
    if (p.eficacia === 'Ineficaz') return { texto: 'No eficaz', tono: 'danger' };
    return { texto: 'Por verificar', tono: 'warning' };
}

/** "dic 2026: 7 reclamos" del registro que originó el plan. */
export function textoRegistro(r: { etiqueta: string; valor: number }, formato: { tipoValor: string; unidadMedida: string | null }): string {
    return `${r.etiqueta}: ${formatearValor(r.valor, formato)}`;
}

/** "dic 2026: 7 reclamos · objetivo ≤ 5 · no cumple" de un desvío. */
export function textoDesvioKpi(d: Desvio, k: Pick<KpiFila, 'tipoValor' | 'unidadMedida' | 'sentido' | 'valorObjetivo' | 'valorMinimoAceptable' | 'valorMaximoEsperado'>): string {
    return `${textoRegistro(d, k)} · objetivo ${textoObjetivo(k, k)} · ${TEXTO_MOTIVO[d.motivo].toLowerCase()}`;
}

/** Hoy en la zona de la organización (AAAA-MM-DD). */
export const hoyLocal = () => hoyEn(ZONA_HORARIA_PREDETERMINADA, new Date());

/** AAAA-MM-DD + n días. */
export function sumarDias(dia: string, n: number): string {
    const d = new Date(`${dia}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/** El responsable que se propone para un plan: quien responde por el objetivo o, si no hay, quien carga. */
export const responsablePropuesto = (k: Pick<KpiFila, 'responsable' | 'responsableCarga'>) => k.responsable?.id ?? k.responsableCarga?.id ?? '';
