/**
 * Ayudas del diccionario de datos para quien arma consultas: el SELECT de los campos elegidos
 * y los tipos de PostgreSQL en palabras. Lógica pura (sin Prisma ni DOM).
 */

/**
 * Identificador entre comillas dobles. Prisma crea tablas y columnas en camelCase
 * ("Project", "horasEstimadas") y PostgreSQL pasa a minúsculas lo que no va entre comillas,
 * así que se citan siempre.
 */
export function citarIdentificador(nombre: string): string {
    return `"${nombre.replace(/"/g, '""')}"`;
}

/** SELECT con un campo por línea, en el orden recibido. */
export function generarSelect(tabla: string, campos: string[]): string {
    if (campos.length === 0) return '';
    const lista = campos.map(c => `    ${citarIdentificador(c)}`).join(',\n');
    return `SELECT\n${lista}\nFROM ${citarIdentificador(tabla)};`;
}

/** Deja los campos elegidos en el orden de la lista del diccionario (no en el de los clics). */
export function ordenarComoLista(elegidos: Iterable<string>, ordenLista: string[]): string[] {
    const set = new Set(elegidos);
    return ordenLista.filter(c => set.has(c));
}

export type CategoriaTipo = 'texto' | 'numero' | 'fecha' | 'logico' | 'json' | 'binario' | 'otro';

export const CATEGORIAS_TIPO: Record<CategoriaTipo, string> = {
    texto: 'Texto',
    numero: 'Número',
    fecha: 'Fecha y hora',
    logico: 'Sí / no',
    json: 'JSON',
    binario: 'Binario',
    otro: 'Otro',
};

const TIPOS: Record<string, { texto: string; categoria: CategoriaTipo }> = {
    text: { texto: 'texto', categoria: 'texto' },
    varchar: { texto: 'texto', categoria: 'texto' },
    bpchar: { texto: 'texto', categoria: 'texto' },
    char: { texto: 'texto', categoria: 'texto' },
    citext: { texto: 'texto', categoria: 'texto' },
    uuid: { texto: 'identificador (UUID)', categoria: 'texto' },
    int2: { texto: 'entero', categoria: 'numero' },
    int4: { texto: 'entero', categoria: 'numero' },
    int8: { texto: 'entero grande', categoria: 'numero' },
    float4: { texto: 'decimal', categoria: 'numero' },
    float8: { texto: 'decimal', categoria: 'numero' },
    numeric: { texto: 'decimal exacto', categoria: 'numero' },
    money: { texto: 'moneda', categoria: 'numero' },
    date: { texto: 'fecha', categoria: 'fecha' },
    timestamp: { texto: 'fecha y hora', categoria: 'fecha' },
    timestamptz: { texto: 'fecha y hora (con zona)', categoria: 'fecha' },
    time: { texto: 'hora', categoria: 'fecha' },
    timetz: { texto: 'hora (con zona)', categoria: 'fecha' },
    interval: { texto: 'duración', categoria: 'fecha' },
    bool: { texto: 'sí / no', categoria: 'logico' },
    json: { texto: 'JSON', categoria: 'json' },
    jsonb: { texto: 'JSON', categoria: 'json' },
    bytea: { texto: 'binario', categoria: 'binario' },
};

/** Tipo de PostgreSQL (el `udt_name` que guarda el diccionario) en palabras. */
export function tipoLegible(tipoSQL: string | null | undefined): { texto: string; categoria: CategoriaTipo } {
    const t = (tipoSQL ?? '').trim().toLowerCase();
    if (!t) return { texto: 'sin tipo', categoria: 'otro' };
    // Las listas llegan como "_text", "_int4"…
    if (t.startsWith('_')) {
        const base = TIPOS[t.slice(1)];
        return { texto: `lista de ${base ? base.texto : t.slice(1)}`, categoria: base?.categoria ?? 'otro' };
    }
    return TIPOS[t] ?? { texto: t, categoria: 'otro' };
}
