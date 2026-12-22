/**
 * Consulta visual por pasos (versión 2 de `Dataset.definicionVisual`) y su traducción a SQL de PostgreSQL.
 *
 * Los pasos, en el orden en que se leen: **datos** (tabla principal, uniones y campos calculados), **columnas**,
 * **filtros** (grupos Y/O anidados), **resumir** (medidas por agrupaciones, con fechas por día, semana, mes, trimestre
 * o año, y condiciones sobre las medidas), **ordenar** y **límite**. Con medidas o agrupaciones, el resultado son esas
 * agrupaciones y medidas (las columnas quedan guardadas pero no se usan). Un campo calculado (fórmula de
 * `formulas.ts`) se usa como una columna más: su expresión se repite donde haga falta (SQL no deja usar un alias del
 * SELECT en el WHERE ni en el GROUP BY).
 *
 * Código puro (sin Prisma): lo usan el editor en el navegador, la API al guardar y el motor al ejecutar. Las
 * definiciones de la versión 1 (el constructor anterior) se convierten con `aVersion2`, conservando los nombres de
 * las columnas del resultado, que es lo que usan los KPI.
 */
import { tipoLegible } from './diccionarioSQL';
import { compilarFormula, type FormulaCompilada } from './formulas';
import { zonaValida } from './zonaHoraria';

// ─── Modelo ──────────────────────────────────────────────────────────────────

/** Tipo de una columna, para elegir operadores, validar valores y agrupar fechas. */
export type TipoCampo = 'texto' | 'numero' | 'fecha' | 'fechaHora' | 'fechaHoraZona' | 'logico' | 'otro';

export interface RefCampo {
    /** Alias de la tabla en la consulta (vacío en un campo calculado). */
    alias: string;
    /** Columna de la tabla, o el nombre del campo calculado. */
    campo: string;
    tipo?: TipoCampo;
    /** Id del campo calculado al que apunta, si no es una columna de una tabla. */
    calculado?: string;
}

/**
 * Campo calculado con una fórmula (`lib/datos/formulas.ts`). Se usa como cualquier columna: en el resultado, en los
 * filtros, en las medidas y en las agrupaciones.
 */
export interface CampoCalculado {
    id: string;
    nombre: string;
    formula: string;
    /** Columnas que usa la fórmula, con su tipo (lo completa el editor desde el diccionario). */
    columnas: RefCampo[];
}

export type TipoUnion = 'interna' | 'izquierda' | 'derecha' | 'completa';

export interface CondicionUnion {
    /** Columna de una tabla anterior de la consulta. */
    desde: RefCampo;
    /** Columna de la tabla que se une. */
    hasta: RefCampo;
}

export interface UnionVisual {
    id: string;
    tabla: string;
    alias: string;
    tipo: TipoUnion;
    condiciones: CondicionUnion[];
}

export interface ColumnaVisual {
    id: string;
    ref: RefCampo;
    /** Nombre en el resultado; sin él, el de la columna. */
    nombre?: string;
}

export type OperadorFiltro =
    | 'igual' | 'distinto' | 'mayor' | 'mayor_igual' | 'menor' | 'menor_igual' | 'entre'
    | 'contiene' | 'no_contiene' | 'empieza' | 'termina' | 'en' | 'no_en'
    | 'vacio' | 'no_vacio' | 'verdadero' | 'falso';

export interface ReglaFiltro {
    id: string;
    tipo: 'regla';
    ref: RefCampo | null;
    operador: OperadorFiltro;
    /** Valor (o primer valor de "entre"): un texto, un número, una fecha AAAA-MM-DD o una variable {{…}}. */
    valor?: string;
    valor2?: string;
    /** Para "es uno de" / "no es ninguno de". */
    valores?: string[];
}

export interface GrupoFiltro {
    id: string;
    tipo: 'grupo';
    union: 'Y' | 'O';
    reglas: (ReglaFiltro | GrupoFiltro)[];
}

export type FuncionMedida = 'contar' | 'contar_valores' | 'contar_distintos' | 'suma' | 'promedio' | 'minimo' | 'maximo';

export interface MedidaVisual {
    id: string;
    funcion: FuncionMedida;
    /** Sin columna solo para "contar" (cantidad de filas). */
    ref?: RefCampo | null;
    nombre?: string;
}

export type AgrupacionFecha = 'dia' | 'semana' | 'mes' | 'trimestre' | 'anio';

export interface DimensionVisual {
    id: string;
    ref: RefCampo;
    /** Para fechas: agrupar por día, semana, mes, trimestre o año. */
    fecha?: AgrupacionFecha | null;
    nombre?: string;
}

export interface OrdenVisual {
    id: string;
    /** Id de la columna, medida o agrupación por la que se ordena. */
    salida?: string;
    /** Una columna que no está en el resultado (solo sin resumir; viene de la versión 1). */
    ref?: RefCampo;
    direccion: 'asc' | 'desc';
}

export type OperadorResumen = 'igual' | 'distinto' | 'mayor' | 'mayor_igual' | 'menor' | 'menor_igual' | 'entre';

/** Condición sobre una medida del resumen ("solo los grupos con más de 5 filas"): el HAVING de SQL. */
export interface CondicionResumen {
    id: string;
    /** Id de la medida. */
    medida: string;
    operador: OperadorResumen;
    valor?: string;
    valor2?: string;
}

export interface DefinicionVisualV2 {
    version: 2;
    tabla: { tabla: string; alias: string } | null;
    uniones: UnionVisual[];
    calculados: CampoCalculado[];
    columnas: ColumnaVisual[];
    filtros: GrupoFiltro;
    resumen: { medidas: MedidaVisual[]; dimensiones: DimensionVisual[]; condiciones: CondicionResumen[] };
    orden: OrdenVisual[];
    limite: number | null;
}

/** Definición de la versión 1 (constructor anterior), solo para convertirla. */
export interface DefinicionVisualV1 {
    tablas: { nombreTabla: string; alias?: string }[];
    relaciones?: { tablaOrigen: string; campoOrigen: string; tablaDestino: string; campoDestino: string; tipoJoin: string }[];
    campos?: { tabla: string; nombreCampo: string; alias?: string; funcion?: string | null }[];
    filtros?: { campo: string; operador: string; valor?: string; valor2?: string; conector?: 'AND' | 'OR' }[];
    agrupaciones?: { campo: string }[];
    ordenamiento?: { campo: string; direccion: 'ASC' | 'DESC' }[];
    limite?: number;
}

// ─── Catálogos ───────────────────────────────────────────────────────────────

export const ETIQUETA_UNION: Record<TipoUnion, (a: string, b: string) => string> = {
    interna: () => 'Solo las que coinciden',
    izquierda: a => `Todas las de ${a}`,
    derecha: (_a, b) => `Todas las de ${b}`,
    completa: () => 'Todas las de ambas',
};

export const ETIQUETA_OPERADOR: Record<OperadorFiltro, string> = {
    igual: 'es', distinto: 'no es', mayor: 'mayor que', mayor_igual: 'desde', menor: 'menor que', menor_igual: 'hasta',
    entre: 'entre', contiene: 'contiene', no_contiene: 'no contiene', empieza: 'empieza con', termina: 'termina con',
    en: 'es uno de', no_en: 'no es ninguno de', vacio: 'está vacío', no_vacio: 'tiene valor', verdadero: 'es sí', falso: 'es no',
};

/** Operadores de las condiciones del resumen, en el orden en que se ofrecen. */
export const OPERADORES_RESUMEN: OperadorResumen[] = ['mayor', 'mayor_igual', 'menor', 'menor_igual', 'igual', 'distinto', 'entre'];

const OPERADORES_POR_TIPO: Record<TipoCampo, OperadorFiltro[]> = {
    texto: ['igual', 'distinto', 'contiene', 'no_contiene', 'empieza', 'termina', 'en', 'no_en', 'vacio', 'no_vacio'],
    numero: ['igual', 'distinto', 'mayor', 'mayor_igual', 'menor', 'menor_igual', 'entre', 'en', 'no_en', 'vacio', 'no_vacio'],
    fecha: ['igual', 'distinto', 'mayor_igual', 'menor_igual', 'mayor', 'menor', 'entre', 'vacio', 'no_vacio'],
    fechaHora: ['igual', 'distinto', 'mayor_igual', 'menor_igual', 'mayor', 'menor', 'entre', 'vacio', 'no_vacio'],
    fechaHoraZona: ['igual', 'distinto', 'mayor_igual', 'menor_igual', 'mayor', 'menor', 'entre', 'vacio', 'no_vacio'],
    logico: ['verdadero', 'falso', 'vacio', 'no_vacio'],
    otro: ['igual', 'distinto', 'contiene', 'en', 'no_en', 'vacio', 'no_vacio'],
};

/** Operadores que tienen sentido para un tipo de columna, en el orden en que se ofrecen. */
export function operadoresPara(tipo: TipoCampo | undefined): OperadorFiltro[] {
    return OPERADORES_POR_TIPO[tipo ?? 'otro'];
}

export const ETIQUETA_MEDIDA: Record<FuncionMedida, string> = {
    contar: 'Cantidad de filas',
    contar_valores: 'Cantidad con valor',
    contar_distintos: 'Cantidad de distintos',
    suma: 'Suma',
    promedio: 'Promedio',
    minimo: 'Mínimo',
    maximo: 'Máximo',
};

export const ETIQUETA_FECHA: Record<AgrupacionFecha, string> = { dia: 'día', semana: 'semana', mes: 'mes', trimestre: 'trimestre', anio: 'año' };

const TRUNC_FECHA: Record<AgrupacionFecha, string> = { dia: 'day', semana: 'week', mes: 'month', trimestre: 'quarter', anio: 'year' };

/** Tipo de columna a partir del tipo de PostgreSQL que guarda el diccionario. */
export function tipoCampo(tipoDato: string | null | undefined): TipoCampo {
    const t = (tipoDato ?? '').trim().toLowerCase();
    if (t === 'timestamp') return 'fechaHora';
    if (t === 'timestamptz') return 'fechaHoraZona';
    if (t === 'date') return 'fecha';
    const { categoria } = tipoLegible(t);
    if (t.startsWith('_')) return 'otro';
    if (categoria === 'texto') return 'texto';
    if (categoria === 'numero') return 'numero';
    if (categoria === 'logico') return 'logico';
    return 'otro';
}

const NOMBRE_TIPO: Record<TipoCampo, string> = {
    texto: 'un texto', numero: 'un número', fecha: 'una fecha', fechaHora: 'una fecha y hora', fechaHoraZona: 'una fecha y hora', logico: 'un sí/no', otro: 'un valor',
};

export const esFecha = (tipo: TipoCampo | undefined) => tipo === 'fecha' || tipo === 'fechaHora' || tipo === 'fechaHoraZona';

// ─── Construcción ────────────────────────────────────────────────────────────

let contador = 0;
/** Id corto para los elementos de la definición (no tiene que ser global, solo único en la definición). */
export function nuevoId(prefijo = 'e'): string {
    contador = (contador + 1) % 1_000_000;
    return `${prefijo}${Date.now().toString(36)}${contador.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function grupoVacio(union: 'Y' | 'O' = 'Y'): GrupoFiltro {
    return { id: nuevoId('g'), tipo: 'grupo', union, reglas: [] };
}

export function definicionVacia(): DefinicionVisualV2 {
    return { version: 2, tabla: null, uniones: [], calculados: [], columnas: [], filtros: grupoVacio(), resumen: { medidas: [], dimensiones: [], condiciones: [] }, orden: [], limite: null };
}

const ALIAS_VALIDO = /^[a-z][a-z0-9_]{0,30}$/;

/** Alias corto para una tabla: las iniciales de su nombre ("HdbClient" → "hc"), sin repetir uno en uso. */
export function aliasPara(tabla: string, usados: Iterable<string>): string {
    const enUso = new Set(Array.from(usados));
    const palabras = tabla.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
    let base = palabras.map(p => p[0]).join('').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!base || !/^[a-z]/.test(base)) base = 't' + base;
    base = base.slice(0, 6);
    if (!enUso.has(base)) return base;
    for (let i = 2; ; i++) if (!enUso.has(`${base}${i}`)) return `${base}${i}`;
}

/** Alias de la consulta, en orden: la tabla principal y después las uniones. */
export function aliasesDe(def: DefinicionVisualV2): { alias: string; tabla: string }[] {
    return [...(def.tabla ? [def.tabla] : []), ...def.uniones.map(u => ({ alias: u.alias, tabla: u.tabla }))];
}

/** Todas las reglas (no grupos) de un árbol de filtros. */
export function reglasDe(grupo: GrupoFiltro): ReglaFiltro[] {
    return grupo.reglas.flatMap(r => (r.tipo === 'grupo' ? reglasDe(r) : [r]));
}

/** Cómo se muestra una referencia: `p.nombre`, o el nombre del campo calculado. */
export const textoRef = (ref: RefCampo) => (ref.calculado ? ref.campo : `${ref.alias}.${ref.campo}`);

/** Nombre libre para un campo calculado nuevo ("calculado", "calculado_2"…). */
export function nombreCalculadoLibre(def: DefinicionVisualV2, base = 'calculado'): string {
    const usados = new Set(def.calculados.map(c => c.nombre.toLowerCase()));
    if (!usados.has(base)) return base;
    for (let i = 2; ; i++) if (!usados.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** ¿Resume (agrupa o mide)? Entonces el resultado son las agrupaciones y medidas. */
export const resume = (def: DefinicionVisualV2) => def.resumen.medidas.length > 0 || def.resumen.dimensiones.length > 0;

// ─── Nombres de salida ───────────────────────────────────────────────────────

const limpiarNombre = (n: string) => n.trim().slice(0, 63);

function nombrePorDefecto(def: DefinicionVisualV2, elemento: ColumnaVisual | MedidaVisual | DimensionVisual, tipo: 'columna' | 'medida' | 'dimension'): string {
    if (tipo === 'medida') {
        const m = elemento as MedidaVisual;
        if (m.funcion === 'contar' || !m.ref) return 'cantidad';
        const prefijo: Record<FuncionMedida, string> = {
            contar: 'cantidad', contar_valores: 'cantidad', contar_distintos: 'distintos', suma: 'suma', promedio: 'promedio', minimo: 'minimo', maximo: 'maximo',
        };
        return `${prefijo[m.funcion]}_${m.ref.campo}`;
    }
    const ref = (elemento as ColumnaVisual | DimensionVisual).ref;
    if (tipo === 'dimension' && (elemento as DimensionVisual).fecha) {
        const f = (elemento as DimensionVisual).fecha!;
        return `${ref.campo}_${f === 'anio' ? 'anio' : f}`;
    }
    if (ref.calculado) return ref.campo;
    // Si dos tablas aportan una columna con el mismo nombre, se distingue por el alias.
    const repetida = def.columnas.filter(c => c.ref.campo === ref.campo).length > 1 && tipo === 'columna';
    return repetida ? `${ref.alias}_${ref.campo}` : ref.campo;
}

/** Nombres de las columnas del resultado (únicos), por id de columna, medida o agrupación. */
export function nombresDeSalida(def: DefinicionVisualV2): { id: string; nombre: string; tipo: 'columna' | 'medida' | 'dimension' }[] {
    const elementos: { el: ColumnaVisual | MedidaVisual | DimensionVisual; tipo: 'columna' | 'medida' | 'dimension' }[] = resume(def)
        ? [...def.resumen.dimensiones.map(el => ({ el, tipo: 'dimension' as const })), ...def.resumen.medidas.map(el => ({ el, tipo: 'medida' as const }))]
        : def.columnas.map(el => ({ el, tipo: 'columna' as const }));
    const usados = new Set<string>();
    return elementos.map(({ el, tipo }) => {
        const base = limpiarNombre(el.nombre || '') || nombrePorDefecto(def, el, tipo);
        let nombre = base;
        for (let i = 2; usados.has(nombre.toLowerCase()); i++) nombre = `${base}_${i}`;
        usados.add(nombre.toLowerCase());
        return { id: el.id, nombre, tipo };
    });
}

// ─── Compilación ─────────────────────────────────────────────────────────────

export interface ResultadoCompilacion {
    /** SQL de la consulta, o null si la definición tiene problemas. */
    sql: string | null;
    /** Qué falta o está mal, en palabras (vacío si se pudo compilar). */
    problemas: string[];
    /** Columnas del resultado, en orden. */
    salidas: { id: string; nombre: string }[];
}

/** Identificador entre comillas dobles. */
export const q = (identificador: string) => `"${String(identificador).replace(/"/g, '""')}"`;
const literal = (valor: string) => `'${String(valor).replace(/'/g, "''")}'`;
const VARIABLE = /^\{\{\s*[A-Za-zÑñ_][A-Za-zÑñ0-9_]*\s*\}\}$/;
const NUMERO = /^-?\d+(?:[.,]\d+)?$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Para LIKE: los comodines del valor se toman como texto. */
const sinComodines = (valor: string) => valor.replace(/[\\%_]/g, m => `\\${m}`);

interface Contexto {
    def: DefinicionVisualV2;
    zona: string;
    aliases: Map<string, string>;
    /** Campos calculados ya traducidos (null si la fórmula tiene un error, que ya está en los problemas). */
    calculados: Map<string, FormulaCompilada | null>;
    problemas: string[];
}

function nombreRef(ctx: Contexto, ref: RefCampo): string {
    if (ref.calculado) return ctx.def.calculados.find(c => c.id === ref.calculado)?.nombre ?? ref.campo;
    const tabla = ctx.aliases.get(ref.alias);
    return tabla ? `${tabla}.${ref.campo}` : `${ref.alias}.${ref.campo}`;
}

/** Tipo de una referencia: el de la columna, o el que da la fórmula del campo calculado. */
function tipoRef(ctx: Contexto, ref: RefCampo | null | undefined): TipoCampo | undefined {
    if (!ref) return undefined;
    if (ref.calculado) return ctx.calculados.get(ref.calculado)?.tipo ?? ref.tipo;
    return ref.tipo;
}

function columna(ctx: Contexto, ref: RefCampo | null | undefined, donde: string): string | null {
    if (ref?.calculado) {
        const calculado = ctx.calculados.get(ref.calculado);
        if (calculado === undefined) {
            ctx.problemas.push(`${donde[0].toUpperCase()}${donde.slice(1)} usa un campo calculado que ya no existe ("${ref.campo}").`);
            return null;
        }
        return calculado ? `(${calculado.sql})` : null;
    }
    if (!ref || !ref.alias || !ref.campo) {
        ctx.problemas.push(`Falta elegir la columna ${donde}.`);
        return null;
    }
    if (!ctx.aliases.has(ref.alias)) {
        ctx.problemas.push(`${donde[0].toUpperCase()}${donde.slice(1)} usa la tabla "${ref.alias}", que ya no está en la consulta.`);
        return null;
    }
    return `${q(ref.alias)}.${q(ref.campo)}`;
}

/**
 * La columna en la hora local de la consulta (para comparar y agrupar fechas como las ve la gente). Las columnas
 * `timestamp` de Prisma guardan UTC. Se usa `timezone(zona, valor)`, que es lo mismo que `AT TIME ZONE` pero lo
 * entiende el validador de consultas (`analizarSQL`), que rechaza `AT TIME ZONE`.
 */
function enHoraLocal(ctx: Contexto, expr: string, tipo: TipoCampo | undefined): string {
    if (tipo === 'fechaHora') return `timezone(${literal(ctx.zona)}, timezone('UTC', ${expr}))`;
    if (tipo === 'fechaHoraZona') return `timezone(${literal(ctx.zona)}, ${expr})`;
    return expr;
}

function valorSQL(ctx: Contexto, valor: string | undefined, tipo: TipoCampo | undefined, donde: string): string | null {
    const v = (valor ?? '').trim();
    if (!v) {
        ctx.problemas.push(`Falta el valor del filtro sobre ${donde}.`);
        return null;
    }
    if (VARIABLE.test(v)) return v.replace(/\s+/g, '');
    if (tipo === 'numero') {
        if (!NUMERO.test(v)) { ctx.problemas.push(`El valor "${v}" del filtro sobre ${donde} no es un número.`); return null; }
        return v.replace(',', '.');
    }
    if (esFecha(tipo) && !FECHA.test(v)) {
        ctx.problemas.push(`El valor "${v}" del filtro sobre ${donde} no es una fecha (AAAA-MM-DD).`);
        return null;
    }
    return literal(v);
}

function condicionRegla(ctx: Contexto, r: ReglaFiltro): string | null {
    const donde = r.ref ? `"${nombreRef(ctx, r.ref)}"` : 'un filtro';
    const base = columna(ctx, r.ref, `del filtro`);
    if (!base || !r.ref) return null;
    const tipo = tipoRef(ctx, r.ref);
    if (tipo && tipo !== 'otro' && !operadoresPara(tipo).includes(r.operador)) {
        ctx.problemas.push(`El filtro sobre ${donde} usa "${ETIQUETA_OPERADOR[r.operador] ?? r.operador}", que no corresponde a ${NOMBRE_TIPO[tipo]}.`);
        return null;
    }
    // Las fechas se comparan por día, en la hora local.
    const expr = esFecha(tipo) && tipo !== 'fecha' ? `${enHoraLocal(ctx, base, tipo)}::date` : base;
    const comoTexto = tipo === 'texto' ? base : `${base}::text`;
    switch (r.operador) {
        case 'vacio': return `${base} IS NULL`;
        case 'no_vacio': return `${base} IS NOT NULL`;
        case 'verdadero': return `${base} IS TRUE`;
        case 'falso': return `${base} IS FALSE`;
        case 'contiene': case 'no_contiene': case 'empieza': case 'termina': {
            const v = (r.valor ?? '').trim();
            if (!v) { ctx.problemas.push(`Falta el valor del filtro sobre ${donde}.`); return null; }
            // Con una variable, el patrón va entre paréntesis: sin ellos el validador de consultas no lee `ILIKE '%' || …`.
            const patron = VARIABLE.test(v)
                ? `(${r.operador === 'empieza' ? '' : `'%' || `}${v.replace(/\s+/g, '')}${r.operador === 'termina' ? '' : ` || '%'`})`
                : literal(`${r.operador === 'empieza' ? '' : '%'}${sinComodines(v)}${r.operador === 'termina' ? '' : '%'}`);
            return `${comoTexto} ${r.operador === 'no_contiene' ? 'NOT ILIKE' : 'ILIKE'} ${patron}`;
        }
        case 'en': case 'no_en': {
            const valores = (r.valores ?? []).map(v => v.trim()).filter(Boolean);
            if (valores.length === 0) { ctx.problemas.push(`Elegí al menos un valor en el filtro sobre ${donde}.`); return null; }
            const lista = valores.map(v => valorSQL(ctx, v, tipo, donde));
            if (lista.some(v => v === null)) return null;
            return `${expr} ${r.operador === 'en' ? 'IN' : 'NOT IN'} (${lista.join(', ')})`;
        }
        case 'entre': {
            const a = valorSQL(ctx, r.valor, tipo, donde);
            const b = valorSQL(ctx, r.valor2, tipo, donde);
            return a && b ? `${expr} BETWEEN ${a} AND ${b}` : null;
        }
        default: {
            const operadores: Partial<Record<OperadorFiltro, string>> = { igual: '=', distinto: '<>', mayor: '>', mayor_igual: '>=', menor: '<', menor_igual: '<=' };
            const op = operadores[r.operador];
            if (!op) { ctx.problemas.push(`Operador no válido en el filtro sobre ${donde}.`); return null; }
            const v = valorSQL(ctx, r.valor, tipo, donde);
            return v ? `${expr} ${op} ${v}` : null;
        }
    }
}

function condicionGrupo(ctx: Contexto, g: GrupoFiltro, raiz: boolean): string | null {
    const partes = g.reglas
        .map(r => (r.tipo === 'grupo' ? condicionGrupo(ctx, r, false) : condicionRegla(ctx, r)))
        .filter((p): p is string => !!p);
    if (partes.length === 0) return null;
    const unidas = partes.join(g.union === 'O' ? ' OR ' : ' AND ');
    return partes.length > 1 && !raiz ? `(${unidas})` : unidas;
}

function expresionDimension(ctx: Contexto, d: DimensionVisual): string | null {
    const base = columna(ctx, d.ref, 'de una agrupación');
    if (!base) return null;
    if (!d.fecha) return base;
    const tipo = tipoRef(ctx, d.ref);
    if (!esFecha(tipo)) {
        ctx.problemas.push(`"${nombreRef(ctx, d.ref)}" no es una fecha: no se puede agrupar por ${ETIQUETA_FECHA[d.fecha]}.`);
        return null;
    }
    const local = enHoraLocal(ctx, base, tipo);
    return d.fecha === 'dia' ? `${local}::date` : `date_trunc('${TRUNC_FECHA[d.fecha]}', ${local})::date`;
}

function expresionMedida(ctx: Contexto, m: MedidaVisual): string | null {
    if (m.funcion === 'contar') return 'COUNT(*)';
    const base = columna(ctx, m.ref, `de la medida "${ETIQUETA_MEDIDA[m.funcion]}"`);
    if (!base || !m.ref) return null;
    const tipo = tipoRef(ctx, m.ref);
    if ((m.funcion === 'suma' || m.funcion === 'promedio') && tipo && tipo !== 'numero' && tipo !== 'otro') {
        ctx.problemas.push(`${ETIQUETA_MEDIDA[m.funcion]} necesita una columna numérica y "${nombreRef(ctx, m.ref)}" no lo es.`);
        return null;
    }
    switch (m.funcion) {
        case 'contar_valores': return `COUNT(${base})`;
        case 'contar_distintos': return `COUNT(DISTINCT ${base})`;
        case 'suma': return `SUM(${base})`;
        case 'promedio': return `AVG(${base})`;
        case 'minimo': return `MIN(${base})`;
        case 'maximo': return `MAX(${base})`;
    }
    return null;
}

/** Tipo del valor de una medida: las cantidades, sumas y promedios son números; mínimo y máximo, el de la columna. */
function tipoMedida(ctx: Contexto, m: MedidaVisual): TipoCampo | undefined {
    if (m.funcion === 'minimo' || m.funcion === 'maximo') return tipoRef(ctx, m.ref);
    return 'numero';
}

const SQL_COMPARACION: Record<Exclude<OperadorResumen, 'entre'>, string> = { igual: '=', distinto: '<>', mayor: '>', mayor_igual: '>=', menor: '<', menor_igual: '<=' };

function condicionResumen(ctx: Contexto, c: CondicionResumen, medidas: Map<string, { m: MedidaVisual; expr: string }>): string | null {
    const medida = medidas.get(c.medida);
    if (!medida) {
        ctx.problemas.push('Una condición del resumen usa una medida que ya no está.');
        return null;
    }
    const donde = `"${describirMedida(medida.m)}"`;
    const tipo = tipoMedida(ctx, medida.m);
    if (tipo && tipo !== 'numero' && tipo !== 'otro') {
        ctx.problemas.push(`Las condiciones del resumen comparan números: ${donde} no lo es.`);
        return null;
    }
    const valor = (v: string | undefined) => {
        const x = (v ?? '').trim();
        if (!x) { ctx.problemas.push(`Falta el valor de la condición sobre ${donde}.`); return null; }
        if (VARIABLE.test(x)) return x.replace(/\s+/g, '');
        if (!NUMERO.test(x)) { ctx.problemas.push(`El valor "${x}" de la condición sobre ${donde} no es un número.`); return null; }
        return x.replace(',', '.');
    };
    if (c.operador === 'entre') {
        const a = valor(c.valor);
        const b = valor(c.valor2);
        return a && b ? `${medida.expr} BETWEEN ${a} AND ${b}` : null;
    }
    const op = SQL_COMPARACION[c.operador];
    if (!op) { ctx.problemas.push(`Operador no válido en la condición sobre ${donde}.`); return null; }
    const v = valor(c.valor);
    return v ? `${medida.expr} ${op} ${v}` : null;
}

/** Traduce los campos calculados (necesitan los alias ya registrados). */
function compilarCalculados(ctx: Contexto) {
    const nombres = new Set<string>();
    for (const c of ctx.def.calculados) {
        const nombre = c.nombre.trim();
        if (!nombre) ctx.problemas.push('Un campo calculado no tiene nombre.');
        else if (nombres.has(nombre.toLowerCase())) ctx.problemas.push(`Hay dos campos calculados con el nombre "${nombre}".`);
        nombres.add(nombre.toLowerCase());
        const r = compilarFormula(c.formula, {
            zona: ctx.zona,
            tipoColumna: (alias, campo) => (ctx.aliases.has(alias) ? c.columnas.find(x => x.alias === alias && x.campo === campo)?.tipo : null),
        });
        if (r.error) ctx.problemas.push(`Campo calculado "${nombre || '(sin nombre)'}": ${r.error.mensaje}`);
        ctx.calculados.set(c.id, r.resultado);
    }
}

const SQL_UNION: Record<TipoUnion, string> = { interna: 'INNER JOIN', izquierda: 'LEFT JOIN', derecha: 'RIGHT JOIN', completa: 'FULL JOIN' };

/**
 * SQL de una definición visual (de la versión 1 o 2). No lanza: si falta algo, devuelve `sql: null` y los problemas
 * en palabras. La seguridad (solo lectura, columnas protegidas) la sigue controlando `analizarSQL` al ejecutar.
 */
export function compilarVisual(definicion: unknown, opciones: { zonaHoraria?: string | null } = {}): ResultadoCompilacion {
    const def = aVersion2(definicion);
    const zona = zonaValida(opciones.zonaHoraria);
    const ctx: Contexto = { def, zona: /^[A-Za-z0-9_+\-/]+$/.test(zona) ? zona : 'UTC', aliases: new Map(), calculados: new Map(), problemas: [] };

    if (!def.tabla?.tabla) return { sql: null, problemas: ['Elegí la tabla de datos.'], salidas: [] };

    // Tablas y alias, en orden: una condición de unión solo puede usar tablas anteriores.
    const registrar = (alias: string, tabla: string) => {
        if (!ALIAS_VALIDO.test(alias)) ctx.problemas.push(`El alias "${alias}" de "${tabla}" no es válido: usá letras minúsculas, números y _, empezando por una letra.`);
        else if (ctx.aliases.has(alias)) ctx.problemas.push(`El alias "${alias}" se usa para dos tablas.`);
        ctx.aliases.set(alias, tabla);
    };
    registrar(def.tabla.alias, def.tabla.tabla);
    const lineas: string[] = [];
    const uniones: string[] = [];
    for (const u of def.uniones) {
        const anteriores = new Set(ctx.aliases.keys());
        registrar(u.alias, u.tabla);
        if (u.condiciones.length === 0) {
            ctx.problemas.push(`La unión con "${u.tabla}" (${u.alias}) no tiene condición.`);
            continue;
        }
        const condiciones = u.condiciones.map(c => {
            if (c.desde.calculado || c.hasta.calculado) {
                ctx.problemas.push(`La unión con "${u.tabla}" compara un campo calculado: las uniones se hacen por columnas de las tablas.`);
                return null;
            }
            const desde = columna(ctx, c.desde, `de la unión con "${u.tabla}"`);
            const hasta = columna(ctx, c.hasta, `de la unión con "${u.tabla}"`);
            if (!desde || !hasta) return null;
            if (!anteriores.has(c.desde.alias) || c.hasta.alias !== u.alias) {
                ctx.problemas.push(`La condición de la unión con "${u.tabla}" tiene que comparar una columna de una tabla anterior con una de "${u.tabla}".`);
                return null;
            }
            return `${desde} = ${hasta}`;
        });
        if (condiciones.every(Boolean)) {
            uniones.push(`${SQL_UNION[u.tipo] ?? 'INNER JOIN'} ${q(u.tabla)} AS ${q(u.alias)} ON ${condiciones.join(' AND ')}`);
        }
    }

    compilarCalculados(ctx);

    // SELECT
    const salidas = nombresDeSalida(def);
    const nombrePorId = new Map(salidas.map(s => [s.id, s.nombre]));
    const seleccion: string[] = [];
    const grupos: string[] = [];
    const condicionesResumen: string[] = [];
    if (resume(def)) {
        for (const d of def.resumen.dimensiones) {
            const e = expresionDimension(ctx, d);
            if (e) { seleccion.push(`${e} AS ${q(nombrePorId.get(d.id)!)}`); grupos.push(e); }
        }
        const medidas = new Map<string, { m: MedidaVisual; expr: string }>();
        for (const m of def.resumen.medidas) {
            const e = expresionMedida(ctx, m);
            if (e) { seleccion.push(`${e} AS ${q(nombrePorId.get(m.id)!)}`); medidas.set(m.id, { m, expr: e }); }
        }
        for (const c of def.resumen.condiciones) {
            // Una medida con problemas ya está informada: su condición no suma otro aviso.
            if (!medidas.has(c.medida) && def.resumen.medidas.some(m => m.id === c.medida)) continue;
            const e = condicionResumen(ctx, c, medidas);
            if (e) condicionesResumen.push(e);
        }
    } else {
        if (def.columnas.length === 0) ctx.problemas.push('Elegí al menos una columna (o resumí los datos).');
        for (const c of def.columnas) {
            const e = columna(ctx, c.ref, 'de una columna');
            if (e) seleccion.push(`${e} AS ${q(nombrePorId.get(c.id)!)}`);
        }
    }

    const donde = condicionGrupo(ctx, def.filtros, true);

    const orden = def.orden.flatMap(o => {
        const dir = o.direccion === 'desc' ? 'DESC NULLS LAST' : 'ASC';
        if (o.salida) {
            const nombre = nombrePorId.get(o.salida);
            return nombre ? [`${q(nombre)} ${dir}`] : [];
        }
        if (o.ref && !resume(def)) {
            const e = columna(ctx, o.ref, 'del orden');
            return e ? [`${e} ${dir}`] : [];
        }
        return [];
    });

    if (def.limite !== null && def.limite !== undefined && !(Number.isInteger(def.limite) && def.limite > 0)) {
        ctx.problemas.push('El límite tiene que ser un número entero mayor que cero.');
    }

    if (ctx.problemas.length > 0) return { sql: null, problemas: Array.from(new Set(ctx.problemas)), salidas };

    lineas.push(`SELECT ${seleccion.join(',\n       ')}`);
    lineas.push(`FROM ${q(def.tabla.tabla)} AS ${q(def.tabla.alias)}`);
    lineas.push(...uniones);
    if (donde) lineas.push(`WHERE ${donde}`);
    if (grupos.length > 0) lineas.push(`GROUP BY ${grupos.join(', ')}`);
    if (condicionesResumen.length > 0) lineas.push(`HAVING ${condicionesResumen.join(' AND ')}`);
    if (orden.length > 0) lineas.push(`ORDER BY ${orden.join(', ')}`);
    if (def.limite) lineas.push(`LIMIT ${def.limite}`);
    return { sql: lineas.join('\n'), problemas: [], salidas };
}

// ─── Versión 1 → 2 ───────────────────────────────────────────────────────────

const OPERADOR_V1: Record<string, OperadorFiltro> = {
    EQUAL: 'igual', NOT_EQUAL: 'distinto', GREATER: 'mayor', LESS: 'menor', GREATER_EQUAL: 'mayor_igual', LESS_EQUAL: 'menor_igual',
    LIKE: 'contiene', ILIKE: 'contiene', NOT_LIKE: 'no_contiene', IN: 'en', NOT_IN: 'no_en', BETWEEN: 'entre', IS_NULL: 'vacio', IS_NOT_NULL: 'no_vacio',
};
const MEDIDA_V1: Record<string, FuncionMedida> = { SUM: 'suma', COUNT: 'contar_valores', AVG: 'promedio', MIN: 'minimo', MAX: 'maximo' };
const UNION_V1: Record<string, TipoUnion> = { 'INNER JOIN': 'interna', 'LEFT JOIN': 'izquierda', 'RIGHT JOIN': 'derecha', 'FULL JOIN': 'completa' };

function esV2(def: any): def is DefinicionVisualV2 {
    return !!def && typeof def === 'object' && def.version === 2;
}

/** Completa una definición v2 que llega de afuera (campos faltantes, arreglos vacíos). */
function normalizarV2(def: any): DefinicionVisualV2 {
    const grupo = (g: any): GrupoFiltro => ({
        id: typeof g?.id === 'string' ? g.id : nuevoId('g'),
        tipo: 'grupo',
        union: g?.union === 'O' ? 'O' : 'Y',
        reglas: Array.isArray(g?.reglas) ? g.reglas.filter(Boolean).map((r: any) => (r.tipo === 'grupo' ? grupo(r) : { ...r, tipo: 'regla' })) : [],
    });
    return {
        version: 2,
        tabla: def.tabla && typeof def.tabla.tabla === 'string' ? { tabla: def.tabla.tabla, alias: String(def.tabla.alias ?? '') } : null,
        uniones: Array.isArray(def.uniones) ? def.uniones.map((u: any) => ({ ...u, condiciones: Array.isArray(u?.condiciones) ? u.condiciones : [] })) : [],
        calculados: Array.isArray(def.calculados)
            ? def.calculados.filter((c: any) => c && typeof c.id === 'string').map((c: any) => ({
                id: c.id,
                nombre: String(c.nombre ?? ''),
                formula: String(c.formula ?? ''),
                columnas: Array.isArray(c.columnas) ? c.columnas.filter((x: any) => x && typeof x.alias === 'string' && typeof x.campo === 'string') : [],
            }))
            : [],
        columnas: Array.isArray(def.columnas) ? def.columnas : [],
        filtros: grupo(def.filtros),
        resumen: {
            medidas: Array.isArray(def.resumen?.medidas) ? def.resumen.medidas : [],
            dimensiones: Array.isArray(def.resumen?.dimensiones) ? def.resumen.dimensiones : [],
            condiciones: Array.isArray(def.resumen?.condiciones) ? def.resumen.condiciones.filter((c: any) => c && typeof c.id === 'string') : [],
        },
        orden: Array.isArray(def.orden) ? def.orden : [],
        limite: Number.isFinite(Number(def.limite)) && Number(def.limite) > 0 ? Math.floor(Number(def.limite)) : null,
    };
}

/**
 * Convierte cualquier definición guardada a la versión 2. La de la versión 1 conserva las tablas, uniones, filtros
 * (con la precedencia de SQL: los Y antes que los O), el orden, el límite y los nombres de las columnas del
 * resultado. Dos diferencias: "contiene" no distingue mayúsculas (antes, LIKE sí) y una columna ordenada que no está
 * en el resultado se sigue ordenando por su valor.
 */
export function aVersion2(definicion: unknown): DefinicionVisualV2 {
    if (esV2(definicion)) return normalizarV2(definicion);
    const v1 = definicion as DefinicionVisualV1 | null;
    if (!v1 || !Array.isArray(v1.tablas) || v1.tablas.length === 0 || !v1.tablas[0]?.nombreTabla) return definicionVacia();

    const def = definicionVacia();
    const aliasDeTabla = new Map<string, string>();
    const usados: string[] = [];
    const alias = (tabla: string) => {
        if (!aliasDeTabla.has(tabla)) {
            const a = aliasPara(tabla, usados);
            usados.push(a);
            aliasDeTabla.set(tabla, a);
        }
        return aliasDeTabla.get(tabla)!;
    };
    const principal = v1.tablas[0].nombreTabla;
    def.tabla = { tabla: principal, alias: alias(principal) };

    for (const r of v1.relaciones ?? []) {
        if (!r?.tablaOrigen || !r.campoOrigen || !r.tablaDestino || !r.campoDestino || r.tablaDestino === principal) continue;
        const desde = alias(r.tablaOrigen);
        const hasta = alias(r.tablaDestino);
        def.uniones.push({
            id: nuevoId('u'),
            tabla: r.tablaDestino,
            alias: hasta,
            tipo: UNION_V1[r.tipoJoin] ?? 'interna',
            condiciones: [{ desde: { alias: desde, campo: r.campoOrigen }, hasta: { alias: hasta, campo: r.campoDestino } }],
        });
    }

    const refDe = (texto: string, tablaPorDefecto?: string): RefCampo => {
        const partes = texto.split('.').map(p => p.trim());
        const [tabla, campo] = partes.length > 1 ? [partes[0], partes.slice(1).join('.')] : [tablaPorDefecto ?? principal, partes[0]];
        return { alias: alias(tabla), campo };
    };

    const campos = (v1.campos ?? []).filter(c => c?.nombreCampo?.trim());
    const agregados = campos.filter(c => c.funcion && c.funcion !== 'DISTINCT' && MEDIDA_V1[c.funcion]);
    const conDistinct = campos.some(c => c.funcion === 'DISTINCT');
    const agrupaManual = (v1.agrupaciones ?? []).some(g => g?.campo);
    const idPorRef = new Map<string, string>();
    if (agregados.length > 0 || conDistinct || agrupaManual) {
        for (const c of campos) {
            const ref: RefCampo = { alias: alias(c.tabla || principal), campo: c.nombreCampo };
            const medida = c.funcion && c.funcion !== 'DISTINCT' ? MEDIDA_V1[c.funcion] : undefined;
            if (medida) {
                // El nombre que generaba la versión 1 (lo usan los KPI).
                def.resumen.medidas.push({ id: nuevoId('m'), funcion: medida, ref, nombre: c.alias?.trim() || `${c.nombreCampo}_${c.funcion!.toLowerCase()}` });
            } else {
                const id = nuevoId('d');
                idPorRef.set(`${ref.alias}.${ref.campo}`, id);
                def.resumen.dimensiones.push({ id, ref, nombre: c.alias?.trim() || c.nombreCampo });
            }
        }
    } else {
        for (const c of campos) {
            const ref: RefCampo = { alias: alias(c.tabla || principal), campo: c.nombreCampo };
            const id = nuevoId('c');
            idPorRef.set(`${ref.alias}.${ref.campo}`, id);
            def.columnas.push({ id, ref, nombre: c.alias?.trim() || c.nombreCampo });
        }
    }

    // Filtros: "a Y b O c" en SQL es "(a Y b) O c".
    const reglas = (v1.filtros ?? []).filter(f => f?.campo?.trim() && OPERADOR_V1[f.operador]);
    const tramos: ReglaFiltro[][] = [[]];
    reglas.forEach((f, i) => {
        if (i > 0 && f.conector === 'OR') tramos.push([]);
        const operador = OPERADOR_V1[f.operador];
        const valor = f.valor !== undefined && f.valor !== null ? String(f.valor) : undefined;
        tramos[tramos.length - 1].push({
            id: nuevoId('r'),
            tipo: 'regla',
            ref: refDe(f.campo),
            operador,
            ...(operador === 'en' || operador === 'no_en'
                ? { valores: (valor ?? '').split(',').map(v => v.trim()).filter(Boolean) }
                : { valor, ...(operador === 'entre' ? { valor2: f.valor2 !== undefined ? String(f.valor2) : undefined } : {}) }),
        });
    });
    if (tramos.length === 1) {
        def.filtros.reglas = tramos[0];
    } else {
        def.filtros = { id: nuevoId('g'), tipo: 'grupo', union: 'O', reglas: tramos.map(t => (t.length === 1 ? t[0] : { id: nuevoId('g'), tipo: 'grupo' as const, union: 'Y' as const, reglas: t })) };
    }

    for (const o of v1.ordenamiento ?? []) {
        if (!o?.campo?.trim()) continue;
        const ref = refDe(o.campo);
        const salida = idPorRef.get(`${ref.alias}.${ref.campo}`);
        def.orden.push({ id: nuevoId('o'), direccion: o.direccion === 'DESC' ? 'desc' : 'asc', ...(salida ? { salida } : { ref }) });
    }
    const limite = Math.floor(Number(v1.limite));
    def.limite = Number.isFinite(limite) && limite > 0 ? limite : null;
    return def;
}

// ─── Textos para el editor ───────────────────────────────────────────────────

/** Un valor en palabras: los textos y fechas entre comillas; los números y las variables, tal cual. */
const valorEnPalabras = (v: string | undefined, tipo?: TipoCampo) => {
    if (v === undefined || v === '') return '…';
    if (VARIABLE.test(v.trim())) return v.trim();
    return tipo === 'numero' && NUMERO.test(v.trim()) ? v.trim() : `'${v}'`;
};

/** Una regla en palabras, para el editor: `p.estado no es 'finalizado'`, `p.horas mayor que 8`. */
export function describirRegla(r: ReglaFiltro): string {
    const campo = r.ref ? textoRef(r.ref) : '(columna)';
    const mostrarValor = (v: string | undefined) => valorEnPalabras(v, r.ref?.tipo);
    const op = ETIQUETA_OPERADOR[r.operador] ?? r.operador;
    switch (r.operador) {
        case 'vacio': case 'no_vacio': case 'verdadero': case 'falso': return `${campo} ${op}`;
        case 'entre': return `${campo} entre ${mostrarValor(r.valor)} y ${mostrarValor(r.valor2)}`;
        case 'en': case 'no_en': {
            const vs = r.valores ?? [];
            return `${campo} ${op} ${vs.length === 0 ? '…' : vs.length <= 3 ? vs.map(mostrarValor).join(', ') : `${vs.slice(0, 2).map(mostrarValor).join(', ')} y ${vs.length - 2} más`}`;
        }
        default: return `${campo} ${op} ${mostrarValor(r.valor)}`;
    }
}

/** Una medida en palabras: "Suma de horas". */
export function describirMedida(m: MedidaVisual): string {
    if (m.funcion === 'contar' || !m.ref) return ETIQUETA_MEDIDA.contar;
    return `${ETIQUETA_MEDIDA[m.funcion]} de ${textoRef(m.ref)}`;
}

const SIMBOLO_RESUMEN: Record<OperadorResumen, string> = { igual: '=', distinto: '≠', mayor: '>', mayor_igual: '≥', menor: '<', menor_igual: '≤', entre: 'entre' };

/** Una condición del resumen en palabras: "Cantidad de filas > 5". */
export function describirCondicionResumen(c: CondicionResumen, def: DefinicionVisualV2): string {
    const m = def.resumen.medidas.find(x => x.id === c.medida);
    const medida = m ? describirMedida(m) : '(medida)';
    const v = (x: string | undefined) => (x?.trim() ? x.trim() : '…');
    if (c.operador === 'entre') return `${medida} entre ${v(c.valor)} y ${v(c.valor2)}`;
    return `${medida} ${SIMBOLO_RESUMEN[c.operador] ?? c.operador} ${v(c.valor)}`;
}

/** Una agrupación en palabras: "p.fecha por mes". */
export function describirDimension(d: DimensionVisual): string {
    return `${textoRef(d.ref)}${d.fecha ? ` por ${ETIQUETA_FECHA[d.fecha]}` : ''}`;
}

// ─── Uniones sugeridas ───────────────────────────────────────────────────────

export interface TablaConCampos {
    nombreTabla: string;
    campos: { nombreCampo: string; tipoDato?: string; esClaveForanea?: boolean; referenciaTabla?: string | null; referenciaCampo?: string | null }[];
}

export interface UnionSugerida {
    tabla: string;
    desde: RefCampo;
    /** Columna de la tabla sugerida. */
    campoHasta: string;
    /** "muchos a uno": la columna de la consulta apunta a la tabla sugerida; "uno a muchos": al revés. */
    sentido: 'muchos_a_uno' | 'uno_a_muchos';
}

/**
 * Uniones posibles a partir de las claves foráneas del diccionario, en los dos sentidos, con las tablas que ya están
 * en la consulta. Primero las que apuntan a una tabla de referencia (no multiplican filas).
 */
export function unionesSugeridas(def: DefinicionVisualV2, tablas: TablaConCampos[]): UnionSugerida[] {
    const enUso = aliasesDe(def);
    if (enUso.length === 0) return [];
    const porNombre = new Map(tablas.map(t => [t.nombreTabla, t]));
    const yaUnidas = new Set(def.uniones.flatMap(u => u.condiciones.map(c => `${c.desde.alias}.${c.desde.campo}>${u.tabla}.${c.hasta.campo}`)));
    const sugeridas: UnionSugerida[] = [];
    for (const { alias, tabla } of enUso) {
        const t = porNombre.get(tabla);
        for (const c of t?.campos ?? []) {
            if (c.esClaveForanea && c.referenciaTabla && c.referenciaCampo && porNombre.has(c.referenciaTabla)) {
                sugeridas.push({ tabla: c.referenciaTabla, desde: { alias, campo: c.nombreCampo, tipo: tipoCampo(c.tipoDato) }, campoHasta: c.referenciaCampo, sentido: 'muchos_a_uno' });
            }
        }
        for (const otra of tablas) {
            for (const c of otra.campos) {
                if (c.esClaveForanea && c.referenciaTabla === tabla && c.referenciaCampo) {
                    const campoOrigen = t?.campos.find(x => x.nombreCampo === c.referenciaCampo);
                    sugeridas.push({ tabla: otra.nombreTabla, desde: { alias, campo: c.referenciaCampo, tipo: tipoCampo(campoOrigen?.tipoDato) }, campoHasta: c.nombreCampo, sentido: 'uno_a_muchos' });
                }
            }
        }
    }
    const vistas = new Set<string>();
    return sugeridas
        .filter(s => {
            const clave = `${s.desde.alias}.${s.desde.campo}>${s.tabla}.${s.campoHasta}`;
            if (vistas.has(clave) || yaUnidas.has(clave)) return false;
            vistas.add(clave);
            return true;
        })
        .sort((a, b) => (a.sentido === b.sentido ? a.tabla.localeCompare(b.tabla) : a.sentido === 'muchos_a_uno' ? -1 : 1));
}

/** Agrega a la definición la unión sugerida (todas las filas de la consulta, aunque no tengan coincidencia). */
export function agregarUnionSugerida(def: DefinicionVisualV2, s: UnionSugerida, tablas: TablaConCampos[]): { def: DefinicionVisualV2; union: UnionVisual } {
    const alias = aliasPara(s.tabla, aliasesDe(def).map(a => a.alias));
    const campo = tablas.find(t => t.nombreTabla === s.tabla)?.campos.find(c => c.nombreCampo === s.campoHasta);
    const union: UnionVisual = {
        id: nuevoId('u'),
        tabla: s.tabla,
        alias,
        tipo: 'izquierda',
        condiciones: [{ desde: s.desde, hasta: { alias, campo: s.campoHasta, tipo: tipoCampo(campo?.tipoDato) } }],
    };
    return { def: { ...def, uniones: [...def.uniones, union] }, union };
}
