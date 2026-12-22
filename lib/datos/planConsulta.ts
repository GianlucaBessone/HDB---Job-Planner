/**
 * Avisos de costo a partir del plan de PostgreSQL (`EXPLAIN (FORMAT JSON)`, sin ANALYZE: no ejecuta la consulta).
 *
 * Al probar una consulta se pide el plan de la consulta completa (con el límite del dataset, no el de la prueba) y se
 * buscan tres cosas que conviene saber antes de programarla:
 *  - tablas grandes leídas enteras (Seq Scan sobre más de FILAS_TABLA_GRANDE filas);
 *  - uniones que combinan cada fila con cada fila (las filas estimadas son el producto de los dos lados);
 *  - un resultado estimado mayor que el máximo de filas del dataset (se va a cortar).
 * Las cifras son estimaciones del planificador: los avisos lo dicen ("unas").
 *
 * Lógica pura: la consulta del plan y del tamaño de las tablas está en el motor (`lib/datasetEngine.ts`).
 */

export interface NodoPlan {
    'Node Type': string;
    'Relation Name'?: string;
    'Alias'?: string;
    'Plan Rows'?: number;
    'Filter'?: string;
    'Join Filter'?: string;
    'Index Cond'?: string;
    'Recheck Cond'?: string;
    'Hash Cond'?: string;
    'Merge Cond'?: string;
    'Plans'?: NodoPlan[];
    [clave: string]: unknown;
}

/** Filas a partir de las cuales leer una tabla entera merece un aviso. */
export const FILAS_TABLA_GRANDE = 100_000;
/** Por debajo de estas filas estimadas, un producto cruzado no preocupa. */
const FILAS_PRODUCTO = 1_000;

const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
/** Filas redondeadas para leer de un vistazo: 20.604 → "21.000 filas"; 1.234.567 → "1,2 millones de filas". */
export function filasAproximadas(n: number): string {
    if (n >= 1_000_000) return `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(n / 1_000_000)} millones de filas`;
    if (n >= 10_000) return `${formato.format(Math.round(n / 1_000) * 1_000)} filas`;
    return `${formato.format(Math.round(n))} ${Math.round(n) === 1 ? 'fila' : 'filas'}`;
}

function recorrer(nodo: NodoPlan, visitar: (n: NodoPlan) => void) {
    visitar(nodo);
    for (const hijo of nodo.Plans ?? []) recorrer(hijo, visitar);
}

/** Tablas que el plan lee (para consultar su tamaño). */
export function tablasDelPlan(plan: NodoPlan): string[] {
    const tablas = new Set<string>();
    recorrer(plan, n => { if (n['Relation Name']) tablas.add(n['Relation Name']); });
    return Array.from(tablas);
}

/** Nombre de lo que lee un lado de una unión, para el mensaje. */
function nombreLado(nodo: NodoPlan): string {
    const tablas: string[] = [];
    recorrer(nodo, n => { if (n['Relation Name'] && !tablas.includes(n['Relation Name'])) tablas.push(n['Relation Name']); });
    return tablas.length === 0 ? 'un resultado intermedio' : tablas.length === 1 ? `"${tablas[0]}"` : tablas.map(t => `"${t}"`).join(' + ');
}

/** El plan sin el Limit de arriba: lo que devolvería la consulta sin cortar. */
function sinLimite(plan: NodoPlan): NodoPlan {
    return plan['Node Type'] === 'Limit' && plan.Plans?.[0] ? plan.Plans[0] : plan;
}

/**
 * Avisos de costo de un plan. `filasPorTabla` es el tamaño estimado de cada tabla (`pg_class.reltuples`; negativo si
 * nunca se analizó) y `limite`, el máximo de filas que guarda el dataset.
 */
export function avisosDelPlan(plan: NodoPlan, opciones: { filasPorTabla: Record<string, number>; limite: number }): string[] {
    const avisos: string[] = [];
    const leidas = new Set<string>();

    recorrer(plan, n => {
        // Tablas grandes leídas enteras.
        const tabla = n['Relation Name'];
        if (n['Node Type'] === 'Seq Scan' && tabla && !leidas.has(tabla)) {
            const conocidas = opciones.filasPorTabla[tabla];
            const filas = typeof conocidas === 'number' && conocidas >= 0 ? conocidas : !n.Filter ? n['Plan Rows'] ?? 0 : 0;
            if (filas > FILAS_TABLA_GRANDE) {
                leidas.add(tabla);
                avisos.push(
                    `Lee entera la tabla "${tabla}" (unas ${filasAproximadas(filas)})` +
                    (n.Filter ? ': el filtro no usa un índice. Filtrá por una columna con índice, como una fecha o un código.' : ': agregá un filtro, por ejemplo por fecha.')
                );
            }
        }
        // Uniones que dan el producto de los dos lados (cada fila con cada fila).
        // (Hash Join y Merge Join siempre tienen condición: solo un Nested Loop puede no tenerla.)
        if (n['Node Type'] === 'Nested Loop' && (n.Plans?.length ?? 0) >= 2) {
            const [a, b] = n.Plans!;
            const filasA = a['Plan Rows'] ?? 0;
            const filasB = b['Plan Rows'] ?? 0;
            const filas = n['Plan Rows'] ?? 0;
            const sinCondicion = !n['Join Filter'] && !contieneCondicionDeUnion(b);
            if (sinCondicion && filasA > 1 && filasB > 1 && filas >= FILAS_PRODUCTO && filas >= 0.9 * filasA * filasB) {
                avisos.push(
                    `Combina cada fila de ${nombreLado(a)} con cada fila de ${nombreLado(b)} (unas ${filasAproximadas(filas)}): revisá la condición de la unión.`
                );
            }
        }
    });

    // Resultado mayor que el máximo del dataset.
    const total = sinLimite(plan)['Plan Rows'] ?? 0;
    if (opciones.limite > 0 && total > opciones.limite) {
        avisos.push(
            `La consulta devolvería unas ${filasAproximadas(total)} y el dataset guarda hasta ${formato.format(opciones.limite)}: el resultado se va a cortar. Filtrá más, resumí o subí el máximo de filas.`
        );
    }
    return avisos;
}

/** ¿El lado de adentro de un Nested Loop busca por la fila de afuera (índice o condición)? */
function contieneCondicionDeUnion(nodo: NodoPlan): boolean {
    let hay = false;
    recorrer(nodo, n => { if (n['Index Cond'] || n['Recheck Cond'] || n['Hash Cond'] || n['Merge Cond']) hay = true; });
    return hay;
}
