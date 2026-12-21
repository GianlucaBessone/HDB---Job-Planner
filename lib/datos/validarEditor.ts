/**
 * Revisión de la consulta mientras se escribe, para el editor de datasets.
 *
 * - **Sintaxis con posición**: las `{{VARIABLES}}` se reemplazan por valores de relleno del mismo largo antes de
 *   analizar, así la posición de un error de sintaxis cae en el mismo lugar del texto que escribió la persona.
 * - **Variables no definidas**, marcadas donde aparecen.
 * - **Reglas de seguridad** (columnas y tablas protegidas, una sola sentencia de lectura…): las de `analizarSQL`,
 *   sobre la consulta resuelta como se va a ejecutar.
 * - **Avisos** (no impiden guardar): tablas que no están en el diccionario, columnas que no existen en su tabla (con
 *   el caso típico de PostgreSQL: un nombre con mayúsculas sin comillas), `SELECT *`, y lectura completa de una tabla
 *   grande sin `WHERE` ni `LIMIT`.
 *
 * Lógica pura: el diccionario llega como parámetro.
 */
import * as sqlParser from 'node-sql-parser/build/postgresql.js';
import { analizarSQL } from './analizarSQL';
import { resolverVariables, variablesDeFecha, variablesNumericas, type VariableDefinicion } from './variables';

export interface ProblemaSQL {
    severidad: 'error' | 'aviso';
    mensaje: string;
    /** Posición en el texto original (desde, hasta), si se sabe. */
    desde?: number;
    hasta?: number;
}

export interface RevisionSQL {
    /** Sin errores: se puede guardar y ejecutar. */
    valido: boolean;
    problemas: ProblemaSQL[];
    /** Tablas que lee (si es válida). */
    tablas: string[];
}

export interface TablaDiccionario {
    nombre: string;
    cantidadRegistros: number;
    /** Columnas de la tabla; sin ellas no se revisan sus columnas. */
    columnas?: string[];
}

/** Filas a partir de las cuales leer una tabla entera merece un aviso. */
export const FILAS_TABLA_GRANDE = 100_000;

let parser: any = null;
function obtenerParser(): any {
    if (!parser) {
        const Clase = (sqlParser as any).Parser ?? (sqlParser as any).default?.Parser;
        parser = new Clase();
    }
    return parser;
}

const NOMBRES_FECHA = new Set(Object.keys(variablesDeFecha()).map(n => n.toUpperCase()));
const NOMBRES_NUMERICOS = new Set(Object.keys(variablesNumericas()).map(n => n.toUpperCase()));

/** Literal de texto de exactamente `largo` caracteres (mínimo 2). */
const textoDeRelleno = (largo: number) => `'${'x'.repeat(Math.max(0, largo - 2))}'`;
/** Número de exactamente `largo` dígitos. */
const numeroDeRelleno = (largo: number) => '1' + '0'.repeat(Math.max(0, largo - 1));

/**
 * La consulta con cada variable reemplazada por un valor del mismo largo, y las variables que no están definidas
 * (con su posición).
 */
export function consultaPosicional(sql: string, variables?: VariableDefinicion[] | null): { texto: string; sinDefinir: ProblemaSQL[] } {
    const personalizadas = new Map<string, string>();
    for (const v of variables ?? []) {
        if (v?.nombre && v.valorDefecto !== undefined && v.valorDefecto !== null) personalizadas.set(v.nombre.toUpperCase(), String(v.valorDefecto));
    }
    const sinDefinir: ProblemaSQL[] = [];
    const texto = sql.replace(/('?)\{\{\s*([^{}]*?)\s*\}\}('?)/g, (todo: string, abre: string, nombre: string, cierra: string, desde: number) => {
        const clave = nombre.toUpperCase();
        const entreComillas = abre === "'" && cierra === "'";
        const interior = todo.length - abre.length - cierra.length;
        if (NOMBRES_FECHA.has(clave)) {
            return entreComillas ? textoDeRelleno(todo.length) : abre + textoDeRelleno(interior) + cierra;
        }
        if (NOMBRES_NUMERICOS.has(clave)) return abre + numeroDeRelleno(interior) + cierra;
        const valor = personalizadas.get(clave);
        if (valor !== undefined) {
            if (entreComillas) return textoDeRelleno(todo.length);
            // Una lista ("('a','b')") sigue siendo una lista; cualquier otro valor, un texto.
            const relleno = valor.trim().startsWith('(') && interior >= 4 ? `(${textoDeRelleno(interior - 2)})` : textoDeRelleno(interior);
            return abre + relleno + cierra;
        }
        const inicio = desde + abre.length;
        sinDefinir.push({
            severidad: 'error',
            mensaje: `La variable {{${nombre}}} no está definida. Usá una de la lista de variables o quitala.`,
            desde: inicio,
            hasta: inicio + interior,
        });
        // Un texto en su lugar, para seguir revisando el resto.
        return abre + textoDeRelleno(interior) + cierra;
    });
    return { texto, sinDefinir };
}

/** Error de sintaxis con su posición, en palabras. */
function errorDeSintaxis(err: any, largoTexto: number): ProblemaSQL {
    const inicio = err?.location?.start;
    const fin = err?.location?.end;
    const encontrado = typeof err?.found === 'string' ? err.found : null;
    const donde = inicio?.line ? ` (línea ${inicio.line}, columna ${inicio.column})` : '';
    const mensaje = encontrado
        ? `Error de sintaxis cerca de «${encontrado}»${donde}.`
        : `La consulta termina de forma incompleta${donde}.`;
    const desde = typeof inicio?.offset === 'number' ? inicio.offset : undefined;
    let hasta = typeof fin?.offset === 'number' ? fin.offset : undefined;
    if (desde !== undefined && (hasta === undefined || hasta <= desde)) hasta = Math.min(largoTexto, desde + 1);
    return { severidad: 'error', mensaje, desde, hasta };
}

function esSelectTodo(columnas: any): boolean {
    if (columnas === '*') return true;
    return Array.isArray(columnas) && columnas.some((c: any) => c?.expr?.type === 'column_ref' && (c.expr.column === '*' || c.expr.column?.expr?.value === '*'));
}

/** Distancia de edición (para sugerir el nombre correcto de una columna). */
function distancia(a: string, b: string): number {
    const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        let previo = fila[0];
        fila[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const actual = fila[j];
            fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, previo + (a[i - 1] === b[j - 1] ? 0 : 1));
            previo = actual;
        }
    }
    return fila[b.length];
}

/** La columna más parecida (o nada, si ninguna se parece lo suficiente). */
function parecida(nombre: string, columnas: string[]): string | null {
    const bajo = nombre.toLowerCase();
    let mejor: string | null = null;
    let menor = Infinity;
    for (const c of columnas) {
        const d = c.toLowerCase().startsWith(bajo) && bajo.length >= 3 ? 1 : distancia(bajo, c.toLowerCase());
        if (d < menor) { menor = d; mejor = c; }
    }
    return mejor && menor <= Math.max(1, Math.floor(nombre.length / 4)) ? mejor : null;
}

interface ReferenciaColumna { tabla: string | null; columna: string; conComillas: boolean }

/**
 * Recorre el árbol de la consulta: referencias a columnas, alias (de tabla y de columna) y tablas derivadas
 * (subconsultas con alias y CTE), cuyas columnas no se conocen.
 */
function recorrerConsulta(ast: any) {
    const referencias: ReferenciaColumna[] = [];
    const aliasTabla = new Map<string, string>();
    const derivadas = new Set<string>();
    const aliasColumna = new Set<string>();
    const visitar = (nodo: any) => {
        if (!nodo || typeof nodo !== 'object') return;
        if (Array.isArray(nodo)) { nodo.forEach(visitar); return; }
        if (nodo.type === 'column_ref') {
            const expr = nodo.column?.expr;
            const nombre = typeof nodo.column === 'string' ? nodo.column : expr?.value;
            if (typeof nombre === 'string' && nombre !== '*') {
                referencias.push({ tabla: typeof nodo.table === 'string' ? nodo.table : null, columna: nombre, conComillas: expr?.type === 'double_quote_string' });
            }
        }
        if (Array.isArray(nodo.with)) {
            for (const cte of nodo.with) {
                const nombre = cte?.name?.value ?? cte?.name;
                if (typeof nombre === 'string') derivadas.add(nombre.toLowerCase());
            }
        }
        if (Array.isArray(nodo.from)) {
            for (const f of nodo.from) {
                if (!f) continue;
                if (typeof f.table === 'string') {
                    aliasTabla.set(f.table.toLowerCase(), f.table);
                    if (typeof f.as === 'string') aliasTabla.set(f.as.toLowerCase(), f.table);
                } else if (typeof f.as === 'string') {
                    derivadas.add(f.as.toLowerCase());
                }
            }
        }
        if (Array.isArray(nodo.columns)) {
            for (const c of nodo.columns) if (typeof c?.as === 'string') aliasColumna.add(c.as.toLowerCase());
        }
        for (const clave of Object.keys(nodo)) if (clave !== 'type') visitar(nodo[clave]);
    };
    visitar(ast);
    return { referencias, aliasTabla, derivadas, aliasColumna };
}

/** Posición de la primera aparición de la columna en el texto (para marcarla). */
function posicionColumna(texto: string, columna: string, conComillas: boolean): { desde?: number; hasta?: number } {
    if (conComillas) {
        const i = texto.indexOf(`"${columna}"`);
        return i >= 0 ? { desde: i, hasta: i + columna.length + 2 } : {};
    }
    const escapada = columna.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(^|[^\\w"$])(${escapada})(?![\\w$])`).exec(texto);
    return m ? { desde: m.index + m[1].length, hasta: m.index + m[1].length + columna.length } : {};
}

/**
 * Columnas que no existen en su tabla, según el diccionario. Solo se revisan columnas de tablas del diccionario: las
 * calificadas (`t.col`) siempre, y las sin calificar cuando la consulta no tiene subconsultas con alias ni CTE.
 */
function revisarColumnas(ast: any, texto: string, diccionario: TablaDiccionario[]): ProblemaSQL[] {
    const columnasDe = new Map<string, { nombre: string; columnas: string[] }>();
    for (const t of diccionario) if (t.columnas?.length) columnasDe.set(t.nombre.toLowerCase(), { nombre: t.nombre, columnas: t.columnas });
    const { referencias, aliasTabla, derivadas, aliasColumna } = recorrerConsulta(ast);
    const tablasLeidas = Array.from(new Set(Array.from(aliasTabla.values()).map(t => t.toLowerCase())));
    const todasConocidas = tablasLeidas.length > 0 && tablasLeidas.every(t => columnasDe.has(t));

    const problemas: ProblemaSQL[] = [];
    const vistos = new Set<string>();
    for (const ref of referencias) {
        // En PostgreSQL, un nombre sin comillas se lee en minúsculas.
        const efectivo = ref.conComillas ? ref.columna : ref.columna.toLowerCase();
        let candidatas: { nombre: string; columnas: string[] }[];
        if (ref.tabla) {
            const clave = ref.tabla.toLowerCase();
            if (derivadas.has(clave)) continue;
            const real = aliasTabla.get(clave);
            const info = real ? columnasDe.get(real.toLowerCase()) : undefined;
            if (!info) continue;
            candidatas = [info];
        } else {
            if (derivadas.size > 0 || !todasConocidas || aliasColumna.has(efectivo.toLowerCase())) continue;
            candidatas = tablasLeidas.map(t => columnasDe.get(t)!);
        }
        if (candidatas.some(t => t.columnas.includes(efectivo))) continue;
        const clave = `${ref.tabla ?? ''}.${ref.columna}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);

        const donde = candidatas.length === 1 ? ` en "${candidatas[0].nombre}"` : '';
        const todas = candidatas.flatMap(t => t.columnas);
        const exacta = !ref.conComillas ? todas.find(c => c === ref.columna) : undefined;
        const mensaje = exacta
            ? `"${exacta}" va entre comillas dobles: sin comillas, PostgreSQL busca "${efectivo}", que no existe.`
            : (() => {
                const sugerida = parecida(ref.columna, todas);
                return `La columna "${ref.columna}" no existe${donde}${sugerida ? `. ¿Quisiste decir "${sugerida}"?` : '.'}`;
            })();
        problemas.push({ severidad: 'aviso', mensaje, ...posicionColumna(texto, ref.columna, ref.conComillas) });
    }
    return problemas;
}

export function revisarConsulta(
    sql: string,
    opciones: { variables?: VariableDefinicion[] | null; zonaHoraria?: string | null; diccionario?: TablaDiccionario[] | null } = {}
): RevisionSQL {
    const texto = sql ?? '';
    if (!texto.trim()) return { valido: false, problemas: [{ severidad: 'error', mensaje: 'La consulta está vacía.' }], tablas: [] };

    const posicional = consultaPosicional(texto, opciones.variables);
    if (posicional.sinDefinir.length > 0) return { valido: false, problemas: posicional.sinDefinir, tablas: [] };

    let ast: any;
    try {
        ast = obtenerParser().astify(posicional.texto, { database: 'postgresql' });
    } catch (err) {
        return { valido: false, problemas: [errorDeSintaxis(err, texto.length)], tablas: [] };
    }

    // Seguridad: sobre la consulta tal como se va a ejecutar.
    const analisis = analizarSQL(resolverVariables(texto, opciones.variables, { zonaHoraria: opciones.zonaHoraria }));
    if (!analisis.valido) {
        return { valido: false, problemas: analisis.errores.map(mensaje => ({ severidad: 'error' as const, mensaje })), tablas: [] };
    }

    const avisos: ProblemaSQL[] = [];
    const raiz = (Array.isArray(ast) ? ast[0] : ast) ?? {};
    if (opciones.diccionario) {
        const porNombre = new Map(opciones.diccionario.map(t => [t.nombre.toLowerCase(), t]));
        for (const tabla of analisis.tablas) {
            const info = porNombre.get(tabla.toLowerCase());
            if (!info) {
                avisos.push({ severidad: 'aviso', mensaje: `La tabla "${tabla}" no está en el diccionario: puede que no exista o que falte sincronizar el diccionario.` });
            } else if (
                info.cantidadRegistros >= FILAS_TABLA_GRANDE
                && analisis.limite === 'ninguno'
                && !raiz.where
                && !raiz.groupby
                && (raiz.from ?? []).length === 1
            ) {
                avisos.push({
                    severidad: 'aviso',
                    mensaje: `Lee "${tabla}" entera (unas ${info.cantidadRegistros.toLocaleString('es-AR')} filas) sin WHERE ni LIMIT: puede ser lenta y cortarse en el límite de filas.`,
                });
            }
        }
    }
    if (opciones.diccionario) avisos.push(...revisarColumnas(ast, posicional.texto, opciones.diccionario));
    if (esSelectTodo(raiz.columns)) {
        avisos.push({ severidad: 'aviso', mensaje: 'SELECT * trae todas las columnas: elegí las que se usan, así el dataset no cambia si la tabla suma columnas.' });
    }
    return { valido: true, problemas: avisos, tablas: analisis.tablas };
}
