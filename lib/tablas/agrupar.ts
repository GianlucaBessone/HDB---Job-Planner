/**
 * Agrupación de filas ya ordenadas: conserva el orden dentro de cada grupo y ordena los
 * grupos por una lista explícita (p. ej. el orden configurado de las categorías) y, después,
 * alfabéticamente. Las filas sin grupo van al final.
 */

export interface Grupo<T> {
    clave: string;
    filas: T[];
}

export const SIN_GRUPO = '';

export function agruparFilas<T>(filas: T[], claveDe: (fila: T) => string | null | undefined, orden?: string[]): Grupo<T>[] {
    const mapa = new Map<string, T[]>();
    for (const fila of filas) {
        const clave = (claveDe(fila) ?? '').trim();
        const lista = mapa.get(clave);
        if (lista) lista.push(fila);
        else mapa.set(clave, [fila]);
    }
    const posicion = new Map<string, number>();
    (orden ?? []).forEach((c, i) => {
        if (!posicion.has(c)) posicion.set(c, i);
    });
    const grupos = Array.from(mapa.entries()).map(([clave, lista]) => ({ clave, filas: lista }));
    grupos.sort((a, b) => {
        if (a.clave === SIN_GRUPO) return b.clave === SIN_GRUPO ? 0 : 1;
        if (b.clave === SIN_GRUPO) return -1;
        const pa = posicion.get(a.clave);
        const pb = posicion.get(b.clave);
        if (pa !== undefined && pb !== undefined) return pa - pb;
        if (pa !== undefined) return -1;
        if (pb !== undefined) return 1;
        return a.clave.localeCompare(b.clave, 'es', { sensitivity: 'base', numeric: true });
    });
    return grupos;
}
