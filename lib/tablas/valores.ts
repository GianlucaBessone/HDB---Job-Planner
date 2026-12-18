/** Valores planos de una celda de tabla: ordenan, se exportan y se muestran si la columna no define su propia celda. */
export type ValorCelda = string | number | boolean | Date | null | undefined;

function aNumero(v: ValorCelda): number | null {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
    if (typeof v === 'boolean') return v ? 1 : 0;
    return null;
}

/**
 * Comparación ascendente para ordenar: números y fechas por valor, textos en español sin
 * distinguir mayúsculas ni tildes y con números naturales ("DS-2" antes que "DS-10").
 * Los vacíos no se comparan acá: la tabla los manda siempre al final.
 */
export function compararValores(a: ValorCelda, b: ValorCelda): number {
    const na = aNumero(a);
    const nb = aNumero(b);
    if (na !== null && nb !== null) return na === nb ? 0 : na < nb ? -1 : 1;
    return String(a ?? '').localeCompare(String(b ?? ''), 'es', { sensitivity: 'base', numeric: true });
}

export function esVacio(v: ValorCelda): boolean {
    return v === null || v === undefined || v === '' || (v instanceof Date && Number.isNaN(v.getTime()));
}

/** Texto por defecto de una celda (es-AR). Devuelve null para los vacíos, que la tabla muestra como "—". */
export function textoValor(v: ValorCelda): string | null {
    if (esVacio(v)) return null;
    if (v instanceof Date) {
        // dd/MM/aaaa y HH:mm de 24 h, igual que lib/formatDate (no depende del idioma del equipo)
        const dos = (n: number) => String(n).padStart(2, '0');
        const fecha = `${dos(v.getDate())}/${dos(v.getMonth() + 1)}/${v.getFullYear()}`;
        const conHora = v.getHours() !== 0 || v.getMinutes() !== 0;
        return conHora ? `${fecha} ${dos(v.getHours())}:${dos(v.getMinutes())}` : fecha;
    }
    if (typeof v === 'number') return v.toLocaleString('es-AR', { maximumFractionDigits: 2 });
    if (typeof v === 'boolean') return v ? 'Sí' : 'No';
    return String(v);
}
