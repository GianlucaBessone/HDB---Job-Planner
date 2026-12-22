/** Formatos de fecha de la pestaña de objetivos (las fechas llegan como "2026-12-31" o ISO). */
export function fechaCorta(iso: string | null | undefined): string {
    if (!iso) return '—';
    const [a, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${a.slice(2)}`;
}

export function fechaLarga(iso: string | null | undefined): string {
    if (!iso) return '—';
    const [a, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
}

/** Fecha y hora local de un instante ISO ("22/12/2026 08:15"). */
export function fechaHora(iso: string | null | undefined): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Número con separadores es-AR, sin decimales de más. */
export function numero(v: number | null | undefined, unidad?: string | null): string {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const texto = v.toLocaleString('es-AR', { maximumFractionDigits: 2 });
    if (!unidad) return texto;
    return unidad === '%' ? `${texto} %` : `${texto} ${unidad}`;
}
