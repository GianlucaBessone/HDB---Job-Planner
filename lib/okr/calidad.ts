/**
 * Objetivos de calidad (ISO 9001 §6.2.2): cuándo rigen y qué le falta a su planificación. Lógica pura, sin base.
 *
 * Un objetivo de calidad es un indicador con `esSgi`. La norma pide planificar qué se va a hacer, con qué recursos,
 * quién es responsable, cuándo se finaliza y cómo se evalúan los resultados. La meta, la frecuencia y la forma de
 * medir ya son obligatorias en todo indicador; responsable y vigencia lo son para un objetivo de calidad; las
 * acciones y los recursos se marcan como faltantes de la ficha.
 */

import { formatoISO, partesLocales } from '@/lib/datos/zonaHoraria';

/** La fecha de hoy (AAAA-MM-DD) en la zona de la organización. */
export function hoyEn(zona: string, ahora: Date = new Date()): string {
    const p = partesLocales(ahora, zona);
    return formatoISO({ anio: p.anio, mes: p.mes, dia: p.dia });
}

/** Días antes del fin de la vigencia en que un objetivo pasa a "por vencer". */
export const DIAS_POR_VENCER = 30;

export type EstadoVigencia = 'sin_plazo' | 'por_empezar' | 'vigente' | 'por_vencer' | 'vencido';

export const ETIQUETA_VIGENCIA: Record<EstadoVigencia, string> = {
    sin_plazo: 'Sin plazo',
    por_empezar: 'Por empezar',
    vigente: 'Vigente',
    por_vencer: 'Por vencer',
    vencido: 'Vencido',
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaValida = (v: string | null | undefined): string | null => (v && FECHA.test(v.slice(0, 10)) ? v.slice(0, 10) : null);

/** Días entre dos fechas AAAA-MM-DD (b − a). */
export function diasEntre(a: string, b: string): number {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export interface Vigencia {
    desde: string | null;
    hasta: string | null;
    estado: EstadoVigencia;
    /** Vigente o por vencer: días que faltan para el fin (0 = vence hoy). Vencido: días desde el fin. */
    dias: number | null;
}

/** En qué punto de su vigencia está un objetivo hoy (`hoy` en AAAA-MM-DD, en la zona de la organización). */
export function estadoVigencia(desde: string | null | undefined, hasta: string | null | undefined, hoy: string): Vigencia {
    const d = fechaValida(desde);
    const h = fechaValida(hasta);
    if (!h) return { desde: d, hasta: null, estado: d && hoy < d ? 'por_empezar' : 'sin_plazo', dias: null };
    if (d && hoy < d) return { desde: d, hasta: h, estado: 'por_empezar', dias: diasEntre(hoy, h) };
    const faltan = diasEntre(hoy, h);
    if (faltan < 0) return { desde: d, hasta: h, estado: 'vencido', dias: -faltan };
    return { desde: d, hasta: h, estado: faltan <= DIAS_POR_VENCER ? 'por_vencer' : 'vigente', dias: faltan };
}

/** "Vence en 12 días", "Venció hace 3 días", "Vence hoy". */
export function textoVigencia(v: Vigencia): string {
    if (v.estado === 'sin_plazo') return 'Sin plazo';
    if (v.estado === 'por_empezar') return 'Por empezar';
    if (v.dias === null) return ETIQUETA_VIGENCIA[v.estado];
    if (v.estado === 'vencido') return v.dias === 1 ? 'Venció ayer' : `Venció hace ${v.dias} días`;
    if (v.dias === 0) return 'Vence hoy';
    if (v.estado === 'por_vencer') return v.dias === 1 ? 'Vence mañana' : `Vence en ${v.dias} días`;
    return ETIQUETA_VIGENCIA.vigente;
}

/** Vigencia que se propone al marcar un objetivo de calidad: el año calendario de hoy. */
export function vigenciaPredeterminada(hoy: string): { desde: string; hasta: string } {
    const anio = hoy.slice(0, 4);
    return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` };
}

/** Lo que ISO 9001 §6.2.2 pide planificar, en el orden de la norma. */
export const PUNTOS_ISO = ['acciones', 'recursos', 'responsable', 'plazo'] as const;
export type PuntoIso = (typeof PUNTOS_ISO)[number];

export const ETIQUETA_PUNTO_ISO: Record<PuntoIso, string> = {
    acciones: 'qué se va a hacer',
    recursos: 'recursos',
    responsable: 'responsable',
    plazo: 'plazo',
};

const vacio = (v: string | null | undefined) => !v || !v.trim();

/** Lo que le falta a la ficha de un objetivo de calidad (vacío si está completa o no es del SGI). */
export function faltantesIso(k: {
    esSgi: boolean;
    accionesPrevistas: string | null | undefined;
    recursos: string | null | undefined;
    responsableId: string | null | undefined;
    vigenciaHasta: string | null | undefined;
}): PuntoIso[] {
    if (!k.esSgi) return [];
    const faltan: PuntoIso[] = [];
    if (vacio(k.accionesPrevistas)) faltan.push('acciones');
    if (vacio(k.recursos)) faltan.push('recursos');
    if (vacio(k.responsableId)) faltan.push('responsable');
    if (!fechaValida(k.vigenciaHasta)) faltan.push('plazo');
    return faltan;
}

/** "Falta: qué se va a hacer y recursos." */
export function textoFaltantes(faltan: readonly PuntoIso[]): string {
    if (faltan.length === 0) return '';
    const n = faltan.map(f => ETIQUETA_PUNTO_ISO[f]);
    const lista = n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`;
    return `Falta: ${lista}.`;
}
