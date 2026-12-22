/**
 * Estados de cumplimiento y tono de las variaciones: un único mapeo estado → significado
 * para tablas, tableros y gráficos (DESIGN_SYSTEM: el color solo comunica estado).
 */

export type Cumplimiento = 'cumple' | 'riesgo' | 'no_cumple' | 'sin_datos' | 'pendiente';

export type TonoEstado = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export const CUMPLIMIENTO: Record<Cumplimiento, { texto: string; tono: TonoEstado }> = {
    cumple: { texto: 'Cumple', tono: 'success' },
    riesgo: { texto: 'En riesgo', tono: 'warning' },
    no_cumple: { texto: 'No cumple', tono: 'danger' },
    sin_datos: { texto: 'Sin datos', tono: 'neutral' },
    pendiente: { texto: 'Pendiente', tono: 'info' },
};

/**
 * Acepta los nombres que ya usa la base ("Cumple", "En Riesgo", "No Cumple" de los KPI y
 * "Verde", "Amarillo", "Rojo", "Sin datos" de los OKR) y los nuevos.
 */
export function normalizarCumplimiento(valor: string | null | undefined): Cumplimiento {
    const v = (valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[\s-]+/g, '_');
    switch (v) {
        case 'cumple':
        case 'verde':
            return 'cumple';
        case 'en_riesgo':
        case 'riesgo':
        case 'amarillo':
            return 'riesgo';
        case 'no_cumple':
        case 'rojo':
            return 'no_cumple';
        case 'pendiente':
            return 'pendiente';
        default:
            return 'sin_datos';
    }
}

/** Qué dirección es buena para el dato: más es mejor, menos es mejor, o no se juzga. */
export type SentidoVariacion = 'mayor' | 'menor' | 'neutro';

/** Verde si la variación va en el sentido bueno, rojo si va en contra; sin color si es nula. */
export function tonoVariacion(variacion: number | null | undefined, sentido: SentidoVariacion = 'mayor'): TonoEstado {
    if (variacion === null || variacion === undefined || !Number.isFinite(variacion) || variacion === 0 || sentido === 'neutro') return 'neutral';
    const mejora = sentido === 'mayor' ? variacion > 0 : variacion < 0;
    return mejora ? 'success' : 'danger';
}

/** Tono de una barra de avance por porcentaje cuando no hay estado calculado. */
export function tonoAvance(porcentaje: number | null | undefined): TonoEstado {
    if (porcentaje === null || porcentaje === undefined || !Number.isFinite(porcentaje)) return 'neutral';
    if (porcentaje >= 100) return 'success';
    if (porcentaje >= 70) return 'info';
    if (porcentaje >= 40) return 'warning';
    return 'danger';
}

/** Porcentaje entero para mostrar: no redondea a 100 lo que no llegó (99,7 → 99) ni a 0 lo que empezó (0,3 → 1). */
export function porcentajeEntero(p: number): number {
    const r = Math.round(p);
    if (r >= 100 && p < 100) return 99;
    if (r <= 0 && p > 0) return 1;
    return r;
}
