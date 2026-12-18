/** Selección por rango (Shift + clic) sobre el orden en que se ven las filas. */

/** Ids entre `ancla` y `destino`, ambos incluidos, en el orden visible. Si el ancla ya no se ve, solo el destino. */
export function rangoEntre(ordenVisible: string[], ancla: string | null, destino: string): string[] {
    const fin = ordenVisible.indexOf(destino);
    if (fin === -1) return [];
    const inicio = ancla === null ? -1 : ordenVisible.indexOf(ancla);
    if (inicio === -1) return [destino];
    const [a, b] = inicio <= fin ? [inicio, fin] : [fin, inicio];
    return ordenVisible.slice(a, b + 1);
}

/** Marca o desmarca los ids en una copia de la selección. */
export function aplicarSeleccion(actual: Set<string>, ids: string[], marcar: boolean): string[] {
    const n = new Set(actual);
    for (const id of ids) {
        if (marcar) n.add(id);
        else n.delete(id);
    }
    return Array.from(n);
}
