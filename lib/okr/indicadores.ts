/**
 * Indicadores (KPI): sentido, tipo de valor, cumplimiento, formato y validación de valores, y estado de carga
 * (pendiente de registrar o de actualizar). Lógica pura, sin Prisma: la usan la API, el motor y la pantalla.
 */
import { actualizacionPendiente, periodosFaltantes, registroPendiente, type Periodo } from './periodos';

// ── Sentido y tipo de valor ─────────────────────────────────────────

export const SENTIDOS = ['mayor', 'menor', 'rango'] as const;
export type Sentido = (typeof SENTIDOS)[number];
export const ETIQUETA_SENTIDO: Record<Sentido, string> = { mayor: 'Más es mejor', menor: 'Menos es mejor', rango: 'Dentro de un rango' };
export const AYUDA_SENTIDO: Record<Sentido, string> = {
    mayor: 'Cumple si el valor llega al objetivo (producción, satisfacción).',
    menor: 'Cumple si el valor no pasa el objetivo (reclamos, accidentes, demoras).',
    rango: 'Cumple si el valor queda entre un mínimo y un máximo (temperatura, stock).',
};

export const TIPOS_VALOR = ['numero', 'porcentaje', 'entero', 'moneda', 'horas'] as const;
export type TipoValor = (typeof TIPOS_VALOR)[number];
export const ETIQUETA_TIPO_VALOR: Record<TipoValor, string> = {
    numero: 'Número',
    porcentaje: 'Porcentaje (0 a 100)',
    entero: 'Número entero',
    moneda: 'Importe',
    horas: 'Horas',
};

export const sentidoValido = (v: string | null | undefined): Sentido => (SENTIDOS as readonly string[]).includes(v ?? '') ? (v as Sentido) : 'mayor';
export const tipoValorValido = (v: string | null | undefined): TipoValor => (TIPOS_VALOR as readonly string[]).includes(v ?? '') ? (v as TipoValor) : 'numero';

/** Un indicador automático toma sus valores de un dataset. */
export const esAutomatico = (k: { tipoRegistro?: string | null }) => k.tipoRegistro === 'Dataset';

// ── Cumplimiento ────────────────────────────────────────────────────

export type EstadoCumplimientoKpi = 'Cumple' | 'En Riesgo' | 'No Cumple';

export interface MetaKpi {
    sentido?: string | null;
    valorObjetivo: number;
    /** Mayor: umbral de riesgo. Rango: límite inferior. */
    valorMinimoAceptable?: number | null;
    /** Menor: umbral de riesgo. Rango: límite superior. */
    valorMaximoEsperado?: number | null;
}

const num = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const acotar = (p: number) => Math.max(0, Math.min(200, Math.round(p * 100) / 100));

/** El umbral de riesgo según el sentido: el cargado o, si no hay, el objetivo ± 10 %. */
export function umbralRiesgo(meta: MetaKpi): number | null {
    const s = sentidoValido(meta.sentido);
    const o = meta.valorObjetivo;
    if (s === 'mayor') return num(meta.valorMinimoAceptable) && meta.valorMinimoAceptable <= o ? meta.valorMinimoAceptable : o - Math.abs(o) * 0.1;
    if (s === 'menor') return num(meta.valorMaximoEsperado) && meta.valorMaximoEsperado >= o ? meta.valorMaximoEsperado : o + Math.abs(o) * 0.1;
    return null;
}

/** Los límites de un indicador de rango, o null si le falta alguno. */
export function limitesRango(meta: MetaKpi): { minimo: number; maximo: number } | null {
    if (!num(meta.valorMinimoAceptable) || !num(meta.valorMaximoEsperado)) return null;
    return meta.valorMinimoAceptable <= meta.valorMaximoEsperado
        ? { minimo: meta.valorMinimoAceptable, maximo: meta.valorMaximoEsperado }
        : { minimo: meta.valorMaximoEsperado, maximo: meta.valorMinimoAceptable };
}

/**
 * Estado y porcentaje de cumplimiento de un valor (D1: antes siempre "más es mejor", con el 90 % fijo y el máximo
 * esperado como divisor):
 *
 * | Sentido | Cumple            | En riesgo                          | Porcentaje                          |
 * |---------|-------------------|------------------------------------|-------------------------------------|
 * | mayor   | valor ≥ objetivo  | valor ≥ umbral (mín. aceptable)    | valor / objetivo                    |
 * | menor   | valor ≤ objetivo  | valor ≤ umbral (máx. aceptable)    | objetivo / valor (valor 0: 100 %)   |
 * | rango   | mín ≤ valor ≤ máx | fuera por hasta el 10 % del ancho  | 100 % adentro; baja con la distancia|
 *
 * Sin umbral cargado, el de riesgo es el objetivo ± 10 %. El porcentaje va de 0 a 200.
 */
export function calcularCumplimiento(valor: number, meta: MetaKpi): { estado: EstadoCumplimientoKpi; porcentaje: number } {
    const s = sentidoValido(meta.sentido);
    const o = meta.valorObjetivo;
    const rango = s === 'rango' ? limitesRango(meta) : null;

    if (rango) {
        const ancho = rango.maximo - rango.minimo;
        const distancia = valor < rango.minimo ? rango.minimo - valor : valor > rango.maximo ? valor - rango.maximo : 0;
        if (distancia === 0) return { estado: 'Cumple', porcentaje: 100 };
        const porcentaje = ancho > 0 ? acotar(100 - (distancia / ancho) * 100) : 0;
        return { estado: distancia <= ancho * 0.1 ? 'En Riesgo' : 'No Cumple', porcentaje };
    }

    if (s === 'menor') {
        const porcentaje = valor <= 0 ? (o >= 0 ? 100 : 0) : o <= 0 ? 0 : acotar((o / valor) * 100);
        if (valor <= o) return { estado: 'Cumple', porcentaje: Math.max(porcentaje, 100) };
        return { estado: valor <= (umbralRiesgo(meta) as number) ? 'En Riesgo' : 'No Cumple', porcentaje: Math.min(porcentaje, 99.99) };
    }

    // Mayor (y rango sin límites completos).
    if (o === 0) return valor >= 0 ? { estado: 'Cumple', porcentaje: 100 } : { estado: 'No Cumple', porcentaje: 0 };
    const porcentaje = o > 0 ? acotar((valor / o) * 100) : valor >= o ? 100 : 0;
    if (valor >= o) return { estado: 'Cumple', porcentaje: Math.max(porcentaje, 100) };
    return { estado: valor >= (umbralRiesgo(meta) as number) ? 'En Riesgo' : 'No Cumple', porcentaje: Math.min(porcentaje, 99.99) };
}

// ── Formato ─────────────────────────────────────────────────────────

export interface FormatoValor {
    tipoValor?: string | null;
    unidadMedida?: string | null;
}

const numeroAR = (v: number, decimales: number) => v.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: decimales });

/** "79,77 %", "$ 1.250", "12,5 h", "3 reclamos". */
export function formatearValor(valor: number | null | undefined, formato: FormatoValor): string {
    if (!num(valor)) return '—';
    const unidad = (formato.unidadMedida ?? '').trim();
    switch (tipoValorValido(formato.tipoValor)) {
        case 'porcentaje':
            return `${numeroAR(valor, 2)} %`;
        case 'entero':
            return unidad ? `${numeroAR(valor, 0)} ${unidad}` : numeroAR(valor, 0);
        case 'moneda':
            return `${unidad || '$'} ${numeroAR(valor, 2)}`;
        case 'horas':
            return `${numeroAR(valor, 2)} ${unidad || 'h'}`;
        default:
            return unidad === '%' ? `${numeroAR(valor, 2)} %` : unidad ? `${numeroAR(valor, 2)} ${unidad}` : numeroAR(valor, 2);
    }
}

/** Lo que va pegado al campo de carga: prefijo ("$") o sufijo ("%", "h", la unidad). */
export function adornoValor(formato: FormatoValor): { prefijo?: string; sufijo?: string } {
    const unidad = (formato.unidadMedida ?? '').trim();
    switch (tipoValorValido(formato.tipoValor)) {
        case 'porcentaje':
            return { sufijo: '%' };
        case 'moneda':
            return { prefijo: unidad || '$' };
        case 'horas':
            return { sufijo: unidad || 'h' };
        default:
            return unidad ? { sufijo: unidad } : {};
    }
}

/** El objetivo con su sentido: "≥ 80 %", "≤ 2 reclamos", "entre 18 y 22 °C". */
export function textoObjetivo(meta: MetaKpi, formato: FormatoValor): string {
    const s = sentidoValido(meta.sentido);
    const r = s === 'rango' ? limitesRango(meta) : null;
    if (r) {
        // "entre 18 y 22 °C": la unidad va una sola vez, salvo un importe ("entre $ 10 y $ 20").
        const minimo = tipoValorValido(formato.tipoValor) === 'moneda' ? formatearValor(r.minimo, formato) : formatearValor(r.minimo, { tipoValor: 'numero' });
        return `entre ${minimo} y ${formatearValor(r.maximo, formato)}`;
    }
    return `${s === 'menor' ? '≤' : '≥'} ${formatearValor(meta.valorObjetivo, formato)}`;
}

/** La frase que explica el estado de un valor ("79,77 % no llega al objetivo (≥ 80 %)"). */
export function explicarCumplimiento(valor: number, meta: MetaKpi, formato: FormatoValor): string {
    const { estado } = calcularCumplimiento(valor, meta);
    const v = formatearValor(valor, formato);
    const obj = textoObjetivo(meta, formato);
    const s = sentidoValido(meta.sentido);
    if (estado === 'Cumple') return `${v} cumple el objetivo (${obj})`;
    const umbral = umbralRiesgo(meta);
    if (s === 'rango') return estado === 'En Riesgo' ? `${v} queda apenas fuera del rango (${obj})` : `${v} queda fuera del rango (${obj})`;
    const u = formatearValor(umbral, formato);
    if (s === 'menor') {
        return estado === 'En Riesgo'
            ? `${v} pasa el objetivo (${obj}), pero está dentro del margen de riesgo (${u})`
            : `${v} pasa el objetivo (${obj}) y el umbral de riesgo (${u})`;
    }
    return estado === 'En Riesgo'
        ? `${v} no llega al objetivo (${obj}), pero está dentro del margen de riesgo (${u})`
        : `${v} no llega al objetivo (${obj}) ni al umbral de riesgo (${u})`;
}

// ── Carga de valores ────────────────────────────────────────────────

/**
 * Un número escrito a mano: "1,5", "1.234,5", "1234.5", "80 %", "$ 1.200". Coma decimal; con coma y puntos, los
 * puntos son de miles; con un solo punto y sin coma, el punto es decimal. Null si no es un número.
 */
export function parsearNumero(texto: string | number | null | undefined): number | null {
    if (typeof texto === 'number') return Number.isFinite(texto) ? texto : null;
    let t = (texto ?? '').replace(/[\s%$]/g, '').replace(/^\+/, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, '');
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
}

/** Por qué el valor no sirve para el tipo del indicador, o null si sirve. */
export function errorDeValor(valor: number | null, tipoValor: string | null | undefined): string | null {
    if (valor === null || !Number.isFinite(valor)) return 'Escribí un número';
    const t = tipoValorValido(tipoValor);
    if (t === 'entero' && !Number.isInteger(valor)) return 'Va sin decimales';
    if (t === 'porcentaje' && (valor < 0 || valor > 100)) return 'Un porcentaje va de 0 a 100';
    if (t === 'horas' && valor < 0) return 'Las horas no pueden ser negativas';
    if (Math.abs(valor) >= 1e12) return 'El número es demasiado grande';
    return null;
}

/** El valor como se guarda: hasta 4 decimales. */
export const redondearValor = (v: number) => Math.round(v * 10000) / 10000;

// ── Estado de carga ─────────────────────────────────────────────────

export interface EstadoCarga {
    /** Manual: el último período cerrado sin registrar. */
    pendiente: Periodo | null;
    /** Manual: cuántos períodos cerrados faltan (de los últimos 12). */
    faltantes: number;
    /** Automático: el último período cerrado sin actualizar. */
    desactualizado: Periodo | null;
}

/**
 * Qué le falta a un indicador activo de un objetivo activo (o sin objetivo): uno manual, registrar su último período
 * cerrado; uno automático, haberse actualizado desde que ese período empezó.
 */
export function estadoCarga(k: {
    activo: boolean;
    tipoRegistro?: string | null;
    frecuencia?: string | null;
    /** Claves de períodos con registro vigente. */
    registrados: string[];
    ultimaActualizacion: Date | null;
    desde: Date | null;
    hoy: Date;
    zona: string;
}): EstadoCarga {
    const nada: EstadoCarga = { pendiente: null, faltantes: 0, desactualizado: null };
    if (!k.activo) return nada;
    if (esAutomatico(k)) {
        return { ...nada, desactualizado: actualizacionPendiente({ frecuencia: k.frecuencia, ultimaActualizacion: k.ultimaActualizacion, desde: k.desde, hoy: k.hoy, zona: k.zona }) };
    }
    const comun = { frecuencia: k.frecuencia, registrados: k.registrados, desde: k.desde, hoy: k.hoy, zona: k.zona };
    return { ...nada, pendiente: registroPendiente(comun), faltantes: periodosFaltantes({ ...comun, maximo: 12 }).length };
}
