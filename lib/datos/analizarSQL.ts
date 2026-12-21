/**
 * Análisis de las consultas de los datasets antes de ejecutarlas.
 *
 * La consulta se convierte en un árbol con node-sql-parser (gramática PostgreSQL)
 * y se revisa entera: una sola sentencia SELECT, sin tablas ni columnas
 * protegidas (`lib/datos/protegidos.ts`), sin funciones con efectos y sin
 * esquemas del sistema. Lo que el analizador no entiende se rechaza: una
 * consulta que no se puede revisar no se ejecuta.
 *
 * Esto se suma a la transacción de solo lectura con la que `lib/datasetEngine.ts`
 * ejecuta todo: la transacción impide escribir y el análisis impide leer lo que
 * no corresponde.
 */
import * as sqlParser from 'node-sql-parser/build/postgresql.js';
import {
    TABLAS_PROTEGIDAS,
    COLUMNAS_PROTEGIDAS,
    esFuncionBloqueada,
} from './protegidos';

export type LimiteConsulta = 'ninguno' | 'presente';

export interface AnalisisSQL {
    valido: boolean;
    errores: string[];
    /** Tablas que lee la consulta (sin CTE). Solo si es válida. */
    tablas: string[];
    /** Si la consulta principal ya tiene LIMIT. */
    limite: LimiteConsulta;
}

type Nodo = Record<string, any>;

interface TablaReferida {
    esquema: string | null;
    tabla: string;
    alias: string | null;
}

const ESQUEMAS_PERMITIDOS = new Set(['public', 'information_schema']);

let parser: any = null;
function obtenerParser(): any {
    if (!parser) {
        // En Node (pruebas) el módulo CommonJS llega en `default`; con el bundler de Next, directo.
        const Clase = (sqlParser as any).Parser ?? (sqlParser as any).default?.Parser;
        parser = new Clase();
    }
    return parser;
}

const minus = (s: string) => s.toLowerCase();

/** Índice de columnas protegidas por tabla, sin distinguir mayúsculas. */
const COLUMNAS_POR_TABLA = new Map<string, { tabla: string; columnas: Map<string, string> }>(
    Object.entries(COLUMNAS_PROTEGIDAS).map(([tabla, cols]) => [
        minus(tabla),
        { tabla, columnas: new Map(Object.entries(cols).map(([c, motivo]) => [minus(c), c + '|' + motivo])) },
    ])
);
const TABLAS_PROTEGIDAS_MIN = new Map(Object.entries(TABLAS_PROTEGIDAS).map(([t, m]) => [minus(t), { tabla: t, motivo: m }]));

function nombreColumna(columna: any): string | null {
    if (typeof columna === 'string') return columna;
    const valor = columna?.expr?.value;
    return typeof valor === 'string' ? valor : null;
}

/** El calificador de una columna llega como texto o como `{ type, value }` (en `alias.*`). */
function nombreCalificador(tabla: any): string | null {
    if (typeof tabla === 'string') return tabla;
    return typeof tabla?.value === 'string' ? tabla.value : null;
}

function nombreFuncion(nodo: Nodo): string | null {
    if (typeof nodo.name === 'string') return nodo.name;
    const partes = nodo.name?.name;
    if (Array.isArray(partes) && partes.length > 0) {
        const ultima = partes[partes.length - 1]?.value;
        return typeof ultima === 'string' ? ultima : null;
    }
    return null;
}

/** Quita literales de texto y comentarios para buscar identificadores en un fragmento. */
function identificadoresDe(texto: string): string[] {
    const limpio = texto
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/--.*$/gm, ' ')
        .replace(/[eE]?'(?:''|\\'|[^'])*'/g, ' ');
    const ids: string[] = [];
    const patron = /"((?:""|[^"])+)"|([A-Za-z_][A-Za-z0-9_$]*)/g;
    let m: RegExpExecArray | null;
    while ((m = patron.exec(limpio)) !== null) {
        ids.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]);
    }
    return ids;
}

/**
 * Analiza una consulta ya resuelta (sin `{{VARIABLES}}`).
 */
export function analizarSQL(sql: string): AnalisisSQL {
    const errores = new Set<string>();
    const fallo = (): AnalisisSQL => ({ valido: false, errores: Array.from(errores), tablas: [], limite: 'ninguno' });

    const texto = (sql ?? '').trim();
    if (!texto) {
        errores.add('La consulta está vacía.');
        return fallo();
    }

    const sinTextos = texto.replace(/'(?:''|[^'])*'/g, "''");
    if (/u&"/i.test(sinTextos)) {
        errores.add('No se permiten identificadores con escapes Unicode (U&"…"). Escribí el nombre de la columna o tabla tal cual.');
        return fallo();
    }

    const pendiente = texto.match(/\{\{\s*([A-Za-z0-9_ÑñÁÉÍÓÚáéíóú]+)\s*\}\}/);
    if (pendiente) {
        errores.add(`La variable {{${pendiente[1]}}} no está definida. Agregala en Variables o quitala de la consulta.`);
        return fallo();
    }

    let ast: any;
    try {
        ast = obtenerParser().astify(texto, { database: 'postgresql' });
    } catch (err: any) {
        const linea = err?.location?.start?.line;
        const columna = err?.location?.start?.column;
        const donde = linea ? ` (línea ${linea}, columna ${columna})` : '';
        errores.add(
            `No se pudo validar la consulta${donde}. Revisá la sintaxis; si es correcta, puede usar algo que el validador no admite ` +
            '(por ejemplo FETCH FIRST o GROUPING SETS). Probá escribirla de otra forma: LIMIT en vez de FETCH FIRST, UNION en vez de GROUPING SETS.'
        );
        return fallo();
    }

    const sentencias = (Array.isArray(ast) ? ast : [ast]).filter(Boolean);
    if (sentencias.length !== 1) {
        errores.add('Solo se permite una consulta. Quitá el punto y coma que separa sentencias.');
        return fallo();
    }
    const raiz: Nodo = sentencias[0];
    if (raiz.type !== 'select') {
        errores.add('Solo se permiten consultas de lectura (SELECT o WITH … SELECT).');
        return fallo();
    }

    // 1. Tablas, alias y nombres de CTE de toda la consulta.
    const tablas: TablaReferida[] = [];
    const ctes = new Set<string>();
    const recorrer = (valor: any, visitar: (n: Nodo, clave: string | null) => boolean | void, clave: string | null = null) => {
        if (Array.isArray(valor)) {
            for (const v of valor) recorrer(v, visitar, clave);
            return;
        }
        if (!valor || typeof valor !== 'object') return;
        if (visitar(valor, clave) === false) return;
        for (const [k, v] of Object.entries(valor)) {
            if (v && typeof v === 'object') recorrer(v, visitar, k);
        }
    };

    recorrer(raiz, (n, clave) => {
        if (clave === 'from' && typeof n.table === 'string') {
            tablas.push({ esquema: typeof n.db === 'string' ? n.db : null, tabla: n.table, alias: typeof n.as === 'string' ? n.as : null });
        }
        if (clave === 'with' && n.name && typeof n.name.value === 'string') {
            ctes.add(minus(n.name.value));
        }
        if (clave === 'ast' && n.type && n.type !== 'select') {
            errores.add('Solo se permiten consultas de lectura: hay una subconsulta que modifica datos.');
        }
        if (n.type === 'select' && n.into && (n.into.expr || n.into.position)) {
            errores.add('SELECT … INTO crea una tabla y no está permitido.');
        }
    });

    const tablasReales = tablas.filter(t => !(t.esquema === null && ctes.has(minus(t.tabla))));

    // Tablas protegidas, esquemas del sistema y catálogo.
    for (const t of tablasReales) {
        if (t.esquema && !ESQUEMAS_PERMITIDOS.has(minus(t.esquema))) {
            errores.add(`No se pueden consultar tablas del esquema "${t.esquema}".`);
        }
        if (minus(t.tabla).startsWith('pg_')) {
            errores.add(`No se pueden consultar tablas del sistema ("${t.tabla}").`);
        }
        const protegida = TABLAS_PROTEGIDAS_MIN.get(minus(t.tabla));
        if (protegida) {
            errores.add(`La tabla "${protegida.tabla}" está protegida (${protegida.motivo}) y no se puede usar en datasets.`);
        }
    }

    // Tablas con columnas protegidas presentes en la consulta, y sus alias.
    const conProtegidas = tablasReales
        .map(t => ({ ref: t, info: COLUMNAS_POR_TABLA.get(minus(t.tabla)) }))
        .filter((x): x is { ref: TablaReferida; info: NonNullable<typeof x.info> } => !!x.info);
    const aliasATabla = new Map<string, Set<string>>();
    for (const { ref } of conProtegidas) {
        for (const nombre of [ref.alias, ref.tabla]) {
            if (!nombre) continue;
            const k = minus(nombre);
            if (!aliasATabla.has(k)) aliasATabla.set(k, new Set());
            aliasATabla.get(k)!.add(minus(ref.tabla));
        }
    }

    const protegidaEn = (tablasMin: Iterable<string>, columna: string): { tabla: string; columna: string; motivo: string } | null => {
        for (const tm of Array.from(tablasMin)) {
            const info = COLUMNAS_POR_TABLA.get(tm);
            const dato = info?.columnas.get(minus(columna));
            if (info && dato) {
                const [col, motivo] = dato.split('|');
                return { tabla: info.tabla, columna: col, motivo };
            }
        }
        return null;
    };
    const tablasConProtegidasMin = conProtegidas.map(x => minus(x.ref.tabla));

    const errorColumna = (p: { tabla: string; columna: string; motivo: string }) =>
        errores.add(`La columna "${p.tabla}"."${p.columna}" está protegida (${p.motivo}) y no se puede usar en datasets.`);
    const errorFilaCompleta = (tabla: string) =>
        errores.add(`La tabla "${tabla}" tiene columnas protegidas: no se puede leer la fila completa (*, alias solo o funciones como row_to_json). Elegí las columnas una por una.`);

    const revisarFragmento = (fragmento: string) => {
        for (const id of identificadoresDe(fragmento)) {
            const p = protegidaEn(tablasConProtegidasMin, id);
            if (p) errorColumna(p);
            const filas = aliasATabla.get(minus(id));
            if (filas) errorFilaCompleta(COLUMNAS_POR_TABLA.get(Array.from(filas)[0])!.tabla);
            if (esFuncionBloqueada(id)) errores.add(`La función ${id}() no está permitida en datasets.`);
        }
    };

    // 2. Columnas, funciones y fragmentos de texto sin analizar.
    const revisar = (n: Nodo, clave: string | null): boolean | void => {
        if (n.type === 'select') {
            // SELECT * sobre una tabla directa con columnas protegidas.
            const fromDirecto: TablaReferida[] = (Array.isArray(n.from) ? n.from : [])
                .filter((f: any) => typeof f?.table === 'string')
                .map((f: any) => ({ esquema: f.db ?? null, tabla: f.table, alias: f.as ?? null }));
            const columnas = n.columns === '*' ? [{ expr: { type: 'column_ref', table: null, column: '*' } }] : (n.columns || []);
            for (const c of columnas) {
                const e = c?.expr;
                if (e?.type === 'column_ref' && nombreColumna(e.column) === '*' && !e.table) {
                    const directa = fromDirecto.find(f => COLUMNAS_POR_TABLA.has(minus(f.tabla)) && !(f.esquema === null && ctes.has(minus(f.tabla))));
                    if (directa) errorFilaCompleta(COLUMNAS_POR_TABLA.get(minus(directa.tabla))!.tabla);
                }
            }
        }

        if (n.type === 'column_ref') {
            const columna = nombreColumna(n.column);
            const calificador = nombreCalificador(n.table);
            if (columna) {
                if (calificador) {
                    const destino = aliasATabla.get(minus(calificador));
                    if (destino) {
                        if (columna === '*') errorFilaCompleta(COLUMNAS_POR_TABLA.get(Array.from(destino)[0])!.tabla);
                        else {
                            const p = protegidaEn(destino, columna);
                            if (p) errorColumna(p);
                        }
                    }
                } else if (columna !== '*') {
                    const p = protegidaEn(tablasConProtegidasMin, columna);
                    if (p) errorColumna(p);
                    const filas = aliasATabla.get(minus(columna));
                    if (filas) errorFilaCompleta(COLUMNAS_POR_TABLA.get(Array.from(filas)[0])!.tabla);
                }
            }
            // `options` (AT TIME ZONE y similares) puede tener expresiones.
            if (n.options) recorrer(n.options, revisar, 'options');
            return false;
        }

        if (n.type === 'function' || n.type === 'aggr_func') {
            const nombre = nombreFuncion(n);
            if (nombre && esFuncionBloqueada(nombre)) {
                errores.add(`La función ${nombre}() no está permitida en datasets.`);
            }
        }

        // Fragmentos que el parser deja como texto (por ejemplo, IS DISTINCT FROM x).
        if (n.type === 'default' && typeof n.value === 'string' && clave !== 'name' && /[^A-Za-z0-9_$]/.test(n.value)) {
            revisarFragmento(n.value);
        }
        return undefined;
    };
    recorrer(raiz, revisar);

    if (errores.size > 0) return fallo();

    const limite: LimiteConsulta = tieneLimite(raiz) ? 'presente' : 'ninguno';
    const tablasUnicas = Array.from(new Set(tablasReales.map(t => t.tabla)));
    return { valido: true, errores: [], tablas: tablasUnicas, limite };
}

/** LIMIT de la consulta principal (en un UNION, el parser lo deja en la última parte). */
function tieneLimite(raiz: Nodo): boolean {
    let nodo: Nodo | null = raiz;
    while (nodo) {
        if (Array.isArray(nodo.limit?.value) && nodo.limit.value.length > 0) return true;
        nodo = nodo._next ?? null;
    }
    return false;
}

/**
 * Limita la cantidad de filas sin cambiar el resultado de la consulta.
 * Sin LIMIT propio se agrega al final; con LIMIT propio se envuelve, para que
 * el tope del dataset se respete aunque la consulta pida más.
 */
export function aplicarLimite(sql: string, limite: LimiteConsulta, maximo: number): string {
    const base = sql.trim().replace(/;\s*$/, '');
    const n = Math.max(1, Math.floor(maximo));
    if (limite === 'ninguno') return `${base}\nLIMIT ${n}`;
    return `SELECT * FROM (\n${base}\n) AS ds_resultado\nLIMIT ${n}`;
}
