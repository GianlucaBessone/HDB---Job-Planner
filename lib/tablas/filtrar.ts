/** Búsqueda y filtros de listas: lógica pura que comparten FilterBar y las pantallas. */

export interface OpcionFiltro {
    valor: string;
    etiqueta: string;
    /** Cantidad de elementos con ese valor (se muestra al lado de la opción). */
    cantidad?: number;
}

export interface DefinicionFiltro {
    id: string;
    etiqueta: string;
    opciones: OpcionFiltro[];
    /** false = se elige un solo valor. Por defecto, varios. */
    multiple?: boolean;
}

export type ValoresFiltro = Record<string, string[]>;

export interface ChipFiltro {
    id: string;
    valor: string;
    texto: string;
}

/** Minúsculas y sin tildes, para comparar como lo haría una persona. */
export function normalizarTexto(s: string | null | undefined): string {
    return (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Cada palabra buscada tiene que aparecer en alguno de los campos (en cualquier orden). */
export function coincideBusqueda(consulta: string, campos: Array<string | number | null | undefined>): boolean {
    const palabras = normalizarTexto(consulta.trim()).split(/\s+/).filter(Boolean);
    if (palabras.length === 0) return true;
    const texto = normalizarTexto(campos.filter(c => c !== null && c !== undefined).join(' '));
    return palabras.every(p => texto.includes(p));
}

/** Un filtro sin valores elegidos no filtra; con valores, la fila tiene que tener alguno. */
export function coincideFiltro(elegidos: string[] | undefined, valorFila: string | string[] | null | undefined): boolean {
    if (!elegidos || elegidos.length === 0) return true;
    const valores = Array.isArray(valorFila) ? valorFila : [valorFila ?? ''];
    return valores.some(v => elegidos.includes(v));
}

/** Opciones con su cantidad, a partir de los valores de las filas. Ordenadas alfabéticamente. */
export function opcionesDesde<T>(
    filas: T[],
    valorDe: (fila: T) => string | string[] | null | undefined,
    etiquetaDe: (valor: string) => string = v => v || 'Sin asignar'
): OpcionFiltro[] {
    const cuenta = new Map<string, number>();
    for (const fila of filas) {
        const v = valorDe(fila);
        const lista = Array.isArray(v) ? v : [v ?? ''];
        Array.from(new Set(lista)).forEach(x => cuenta.set(x, (cuenta.get(x) ?? 0) + 1));
    }
    return Array.from(cuenta.entries())
        .map(([valor, cantidad]) => ({ valor, etiqueta: etiquetaDe(valor), cantidad }))
        .sort((a, b) => {
            if (a.valor === '') return 1;
            if (b.valor === '') return -1;
            return a.etiqueta.localeCompare(b.etiqueta, 'es', { sensitivity: 'base', numeric: true });
        });
}

/** Chips de los filtros activos, en el orden de las definiciones. */
export function chipsDeFiltros(definiciones: DefinicionFiltro[], valores: ValoresFiltro): ChipFiltro[] {
    const chips: ChipFiltro[] = [];
    for (const def of definiciones) {
        for (const valor of valores[def.id] ?? []) {
            const opcion = def.opciones.find(o => o.valor === valor);
            chips.push({ id: def.id, valor, texto: `${def.etiqueta}: ${opcion?.etiqueta ?? (valor || 'Sin asignar')}` });
        }
    }
    return chips;
}

export function cantidadFiltrosActivos(valores: ValoresFiltro, busqueda = ''): number {
    return Object.values(valores).reduce((n, v) => n + (v?.length ? 1 : 0), 0) + (busqueda.trim() ? 1 : 0);
}
