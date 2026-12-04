/** Minúsculas y sin tildes, para comparar búsquedas. */
export const normalizarBusqueda = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Cada palabra de la búsqueda aparece en el texto, sin importar tildes ni orden ("per ju" encuentra "Pérez, Juan"). */
export function coincideBusqueda(texto: string, q: string): boolean {
    const palabras = normalizarBusqueda(q.trim()).split(/\s+/).filter(Boolean);
    if (palabras.length === 0) return true;
    const t = normalizarBusqueda(texto);
    return palabras.every((p) => t.includes(p));
}
