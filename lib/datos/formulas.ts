/**
 * Fórmulas de los campos calculados del constructor visual de datasets.
 *
 * Un lenguaje chico, parecido al de una planilla, que se traduce a una expresión de PostgreSQL:
 *
 *     SI(p.horasConsumidas > 100, 'Alta', 'Normal')
 *     REDONDEAR(p.horasConsumidas / 8, 1)
 *     DIAS_ENTRE(p.createdAt, HOY())
 *
 * - Columnas como `alias.columna` (las tablas de la consulta), números con punto decimal, textos entre comillas
 *   simples o dobles, `VERDADERO` / `FALSO` y las variables del sistema (`{{FECHA_ACTUAL}}`, `{{MES_ACTUAL}}`…).
 * - Operadores: `+ - * /`, `&` (une textos) y comparaciones `= <> < > <= >=`. La división siempre es decimal y una
 *   división por cero da vacío en vez de un error.
 * - Funciones: las de `FUNCIONES_FORMULA` (lógica, números, textos y fechas). Las fechas se leen en la hora local del
 *   dataset, igual que en los filtros y las agrupaciones.
 *
 * Se escribió un analizador propio en vez de usar node-sql-parser porque el lenguaje no es SQL (funciones en
 * castellano, `&`, la división segura), tiene que dar errores en palabras con su posición y corre en el navegador
 * mientras se escribe, donde no conviene cargar el analizador de SQL. Todo lo que no está en este archivo se rechaza:
 * no hay forma de escribir SQL arbitrario en una fórmula. Código puro, sin Prisma.
 */
import type { TipoCampo } from './compilador';
import { variablesDeFecha, variablesNumericas } from './variables';

// ─── Árbol ───────────────────────────────────────────────────────────────────

interface Posicion { desde: number; hasta: number }

export type NodoFormula = Posicion & (
    | { k: 'numero'; valor: string }
    | { k: 'texto'; valor: string }
    | { k: 'logico'; valor: boolean }
    | { k: 'variable'; nombre: string }
    | { k: 'campo'; alias: string; campo: string }
    | { k: 'binario'; op: Operador; a: NodoFormula; b: NodoFormula }
    | { k: 'negativo'; a: NodoFormula }
    | { k: 'funcion'; nombre: string; args: NodoFormula[] }
);

type Operador = '+' | '-' | '*' | '/' | '&' | '=' | '<>' | '<' | '>' | '<=' | '>=';

export interface ErrorFormula extends Posicion {
    mensaje: string;
}

class FalloFormula extends Error {
    readonly error: ErrorFormula;
    constructor(error: ErrorFormula) { super(error.mensaje); this.error = error; }
}
const fallar = (mensaje: string, p: Posicion): never => { throw new FalloFormula({ mensaje, desde: p.desde, hasta: p.hasta }); };

export const LARGO_MAXIMO_FORMULA = 2000;
const PROFUNDIDAD_MAXIMA = 40;

// ─── Funciones ───────────────────────────────────────────────────────────────

export type CategoriaFuncion = 'Lógica' | 'Números' | 'Texto' | 'Fechas';

export interface FuncionFormula {
    nombre: string;
    categoria: CategoriaFuncion;
    /** Cómo se escribe, para la ayuda: `SI(condición, si es verdad, si no)`. */
    firma: string;
    descripcion: string;
    ejemplo: string;
}

/** Funciones de las fórmulas, en el orden en que se muestran en la ayuda. */
export const FUNCIONES_FORMULA: FuncionFormula[] = [
    { nombre: 'SI', categoria: 'Lógica', firma: 'SI(condición, si es verdad, si no)', descripcion: 'Un valor u otro según la condición. Sin el tercer valor, queda vacío cuando no se cumple.', ejemplo: "SI(p.horasConsumidas > 100, 'Alta', 'Normal')" },
    { nombre: 'SI_VACIO', categoria: 'Lógica', firma: 'SI_VACIO(valor, reemplazo)', descripcion: 'El valor, o el reemplazo cuando está vacío.', ejemplo: 'SI_VACIO(p.horasConsumidas, 0)' },
    { nombre: 'ESVACIO', categoria: 'Lógica', firma: 'ESVACIO(valor)', descripcion: 'Verdadero si el valor está vacío.', ejemplo: 'ESVACIO(p.clientId)' },
    { nombre: 'Y', categoria: 'Lógica', firma: 'Y(condición, condición, …)', descripcion: 'Verdadero si se cumplen todas.', ejemplo: "Y(p.activo, p.estado = 'activo')" },
    { nombre: 'O', categoria: 'Lógica', firma: 'O(condición, condición, …)', descripcion: 'Verdadero si se cumple alguna.', ejemplo: "O(p.estado = 'activo', p.estado = 'pausado')" },
    { nombre: 'NO', categoria: 'Lógica', firma: 'NO(condición)', descripcion: 'Lo contrario de la condición.', ejemplo: 'NO(p.activo)' },
    { nombre: 'REDONDEAR', categoria: 'Números', firma: 'REDONDEAR(número, decimales)', descripcion: 'Redondea a la cantidad de decimales (0 si no se indica).', ejemplo: 'REDONDEAR(p.horasConsumidas / 8, 1)' },
    { nombre: 'ENTERO', categoria: 'Números', firma: 'ENTERO(número)', descripcion: 'La parte entera, hacia abajo.', ejemplo: 'ENTERO(p.horasConsumidas / 8)' },
    { nombre: 'ABS', categoria: 'Números', firma: 'ABS(número)', descripcion: 'El valor sin signo.', ejemplo: 'ABS(p.horasEstimadas - p.horasConsumidas)' },
    { nombre: 'MAYOR', categoria: 'Números', firma: 'MAYOR(valor, valor, …)', descripcion: 'El mayor de los valores de la fila (no de la columna: para eso, resumí con Máximo).', ejemplo: 'MAYOR(p.horasConsumidas, 0)' },
    { nombre: 'MENOR', categoria: 'Números', firma: 'MENOR(valor, valor, …)', descripcion: 'El menor de los valores de la fila.', ejemplo: 'MENOR(p.horasConsumidas, 100)' },
    { nombre: 'CONCATENAR', categoria: 'Texto', firma: 'CONCATENAR(valor, valor, …)', descripcion: 'Une los valores en un texto; los vacíos se saltean. También se puede usar &.', ejemplo: "CONCATENAR(p.codigo, ' - ', p.nombre)" },
    { nombre: 'MAYUSCULAS', categoria: 'Texto', firma: 'MAYUSCULAS(texto)', descripcion: 'El texto en mayúsculas.', ejemplo: 'MAYUSCULAS(p.nombre)' },
    { nombre: 'MINUSCULAS', categoria: 'Texto', firma: 'MINUSCULAS(texto)', descripcion: 'El texto en minúsculas.', ejemplo: 'MINUSCULAS(p.nombre)' },
    { nombre: 'LARGO', categoria: 'Texto', firma: 'LARGO(texto)', descripcion: 'Cantidad de caracteres.', ejemplo: 'LARGO(p.nombre)' },
    { nombre: 'TEXTO', categoria: 'Texto', firma: 'TEXTO(valor)', descripcion: 'El valor como texto.', ejemplo: 'TEXTO(p.horasConsumidas)' },
    { nombre: 'ANIO', categoria: 'Fechas', firma: 'ANIO(fecha)', descripcion: 'El año (también se puede escribir AÑO).', ejemplo: 'ANIO(p.createdAt)' },
    { nombre: 'MES', categoria: 'Fechas', firma: 'MES(fecha)', descripcion: 'El mes, de 1 a 12.', ejemplo: 'MES(p.createdAt)' },
    { nombre: 'DIA', categoria: 'Fechas', firma: 'DIA(fecha)', descripcion: 'El día del mes.', ejemplo: 'DIA(p.createdAt)' },
    { nombre: 'FECHA', categoria: 'Fechas', firma: 'FECHA(fecha y hora)', descripcion: 'Solo el día, sin la hora.', ejemplo: 'FECHA(p.createdAt)' },
    { nombre: 'DIAS_ENTRE', categoria: 'Fechas', firma: 'DIAS_ENTRE(desde, hasta)', descripcion: 'Días de una fecha a otra (negativo si la segunda es anterior).', ejemplo: 'DIAS_ENTRE(p.createdAt, HOY())' },
    { nombre: 'HOY', categoria: 'Fechas', firma: 'HOY()', descripcion: 'La fecha de hoy en la zona horaria del dataset.', ejemplo: 'DIAS_ENTRE(p.createdAt, HOY())' },
];

const ARIDAD: Record<string, [number, number]> = {
    SI: [2, 3], SI_VACIO: [2, 2], ESVACIO: [1, 1], Y: [1, 20], O: [1, 20], NO: [1, 1],
    REDONDEAR: [1, 2], ENTERO: [1, 1], ABS: [1, 1], MAYOR: [2, 20], MENOR: [2, 20],
    CONCATENAR: [1, 20], MAYUSCULAS: [1, 1], MINUSCULAS: [1, 1], LARGO: [1, 1], TEXTO: [1, 1],
    ANIO: [1, 1], MES: [1, 1], DIA: [1, 1], FECHA: [1, 1], DIAS_ENTRE: [2, 2], HOY: [0, 0],
};

/** Nombre de función normalizado: sin tildes y en mayúsculas ("Año" → "ANIO", "días_entre" → "DIAS_ENTRE"). */
export function nombreFuncion(nombre: string): string {
    return nombre.toUpperCase().replace(/Ñ/g, 'NI').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const FIRMA = new Map(FUNCIONES_FORMULA.map(f => [f.nombre, f.firma]));
const VARIABLES_FECHA = new Set(Object.keys(variablesDeFecha()).map(n => n.toUpperCase()));
const VARIABLES_NUMERO = new Set(Object.keys(variablesNumericas()).map(n => n.toUpperCase()));

// ─── Lectura ─────────────────────────────────────────────────────────────────

type Token = Posicion & (
    | { t: 'numero'; v: string }
    | { t: 'texto'; v: string }
    | { t: 'nombre'; v: string }
    | { t: 'variable'; v: string }
    | { t: 'simbolo'; v: string }
    | { t: 'fin' }
);

const LETRA = /[A-Za-z_ÁÉÍÓÚÜÑáéíóúüñ]/;
const LETRA_O_DIGITO = /[A-Za-z0-9_ÁÉÍÓÚÜÑáéíóúüñ]/;

function tokenizar(texto: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    while (i < texto.length) {
        const c = texto[i];
        if (/\s/.test(c)) { i++; continue; }
        const desde = i;
        if (/[0-9]/.test(c)) {
            while (i < texto.length && /[0-9]/.test(texto[i])) i++;
            if (texto[i] === '.' && /[0-9]/.test(texto[i + 1] ?? '')) {
                i++;
                while (i < texto.length && /[0-9]/.test(texto[i])) i++;
            }
            tokens.push({ t: 'numero', v: texto.slice(desde, i), desde, hasta: i });
            continue;
        }
        if (c === "'" || c === '"') {
            let valor = '';
            i++;
            for (;;) {
                if (i >= texto.length) fallar(`Falta cerrar el texto con ${c}.`, { desde, hasta: texto.length });
                if (texto[i] === c) {
                    if (texto[i + 1] === c) { valor += c; i += 2; continue; }
                    i++;
                    break;
                }
                valor += texto[i++];
            }
            tokens.push({ t: 'texto', v: valor, desde, hasta: i });
            continue;
        }
        if (c === '{' && texto[i + 1] === '{') {
            const fin = texto.indexOf('}}', i);
            if (fin < 0) fallar('Falta cerrar la variable con }}.', { desde, hasta: texto.length });
            const nombre = texto.slice(i + 2, fin).trim();
            i = fin + 2;
            tokens.push({ t: 'variable', v: nombre, desde, hasta: i });
            continue;
        }
        if (LETRA.test(c)) {
            while (i < texto.length && LETRA_O_DIGITO.test(texto[i])) i++;
            tokens.push({ t: 'nombre', v: texto.slice(desde, i), desde, hasta: i });
            continue;
        }
        const dos = texto.slice(i, i + 2);
        if (dos === '<>' || dos === '!=' || dos === '<=' || dos === '>=') {
            tokens.push({ t: 'simbolo', v: dos === '!=' ? '<>' : dos, desde, hasta: i + 2 });
            i += 2;
            continue;
        }
        if ('+-*/&=<>(),;.'.includes(c)) {
            tokens.push({ t: 'simbolo', v: c === ';' ? ',' : c, desde, hasta: i + 1 });
            i++;
            continue;
        }
        fallar(`"${c}" no se puede usar en una fórmula.`, { desde, hasta: i + 1 });
    }
    tokens.push({ t: 'fin', desde: texto.length, hasta: texto.length });
    return tokens;
}

function leer(texto: string): NodoFormula {
    if (texto.length > LARGO_MAXIMO_FORMULA) fallar(`La fórmula es demasiado larga (máximo ${LARGO_MAXIMO_FORMULA} caracteres).`, { desde: 0, hasta: texto.length });
    const tokens = tokenizar(texto);
    let i = 0;
    let profundidad = 0;
    const actual = () => tokens[i];
    const es = (v: string) => { const t = tokens[i]; return t.t === 'simbolo' && t.v === v; };
    const esperar = (v: string, mensaje: string) => {
        if (!es(v)) fallar(mensaje, actual());
        return tokens[i++];
    };

    const comparacion = (): NodoFormula => {
        const a = concatenacion();
        const t = actual();
        if (t.t === 'simbolo' && ['=', '<>', '<', '>', '<=', '>='].includes(t.v)) {
            i++;
            const b = concatenacion();
            const siguiente = actual();
            if (siguiente.t === 'simbolo' && ['=', '<>', '<', '>', '<=', '>='].includes(siguiente.v)) {
                fallar('Una comparación por vez: para varias, usá Y(…) u O(…).', siguiente);
            }
            return { k: 'binario', op: t.v as Operador, a, b, desde: a.desde, hasta: b.hasta };
        }
        return a;
    };
    const concatenacion = (): NodoFormula => {
        let a = aditiva();
        while (es('&')) { i++; const b = aditiva(); a = { k: 'binario', op: '&', a, b, desde: a.desde, hasta: b.hasta }; }
        return a;
    };
    const aditiva = (): NodoFormula => {
        let a = multiplicativa();
        while (es('+') || es('-')) { const op = tokens[i++] as any; const b = multiplicativa(); a = { k: 'binario', op: op.v, a, b, desde: a.desde, hasta: b.hasta }; }
        return a;
    };
    const multiplicativa = (): NodoFormula => {
        let a = unaria();
        while (es('*') || es('/')) { const op = tokens[i++] as any; const b = unaria(); a = { k: 'binario', op: op.v, a, b, desde: a.desde, hasta: b.hasta }; }
        return a;
    };
    const unaria = (): NodoFormula => {
        if (es('-')) { const t = tokens[i++]; const a = unaria(); return { k: 'negativo', a, desde: t.desde, hasta: a.hasta }; }
        if (es('+')) { i++; return unaria(); }
        return primaria();
    };
    const primaria = (): NodoFormula => {
        if (++profundidad > PROFUNDIDAD_MAXIMA) fallar('La fórmula tiene demasiados niveles anidados.', actual());
        try {
            const t = actual();
            if (t.t === 'numero') { i++; return { k: 'numero', valor: t.v, desde: t.desde, hasta: t.hasta }; }
            if (t.t === 'texto') { i++; return { k: 'texto', valor: t.v, desde: t.desde, hasta: t.hasta }; }
            if (t.t === 'variable') { i++; return { k: 'variable', nombre: t.v, desde: t.desde, hasta: t.hasta }; }
            if (t.t === 'simbolo' && t.v === '(') {
                i++;
                const e = comparacion();
                const cierre = esperar(')', 'Falta cerrar el paréntesis.');
                return { ...e, desde: t.desde, hasta: cierre.hasta };
            }
            if (t.t === 'nombre') {
                i++;
                if (es('(')) {
                    i++;
                    const nombre = nombreFuncion(t.v);
                    const args: NodoFormula[] = [];
                    if (!es(')')) {
                        for (;;) {
                            args.push(comparacion());
                            if (es(',')) { i++; continue; }
                            break;
                        }
                    }
                    const cierre = esperar(')', `Falta cerrar el paréntesis de ${t.v.toUpperCase()}( o separar los valores con una coma.`);
                    return { k: 'funcion', nombre, args, desde: t.desde, hasta: cierre.hasta };
                }
                if (es('.')) {
                    i++;
                    const campo = actual();
                    if (campo.t !== 'nombre') fallar(`Falta el nombre de la columna después de "${t.v}.".`, campo);
                    i++;
                    return { k: 'campo', alias: t.v, campo: (campo as any).v, desde: t.desde, hasta: campo.hasta };
                }
                const palabra = nombreFuncion(t.v);
                if (palabra === 'VERDADERO' || palabra === 'FALSO') return { k: 'logico', valor: palabra === 'VERDADERO', desde: t.desde, hasta: t.hasta };
                if (ARIDAD[palabra]) fallar(`Falta abrir el paréntesis: ${FIRMA.get(palabra) ?? `${palabra}(…)`}.`, t);
                fallar(`"${t.v}" no es una columna: escribí la tabla y la columna, por ejemplo p.${t.v}.`, t);
            }
            if (t.t === 'fin') fallar('La fórmula está incompleta.', t);
            fallar(`Sobra "${(t as any).v}".`, t);
        } finally {
            profundidad--;
        }
        throw new Error('inalcanzable');
    };

    if (tokens.length === 1) fallar('Escribí la fórmula.', { desde: 0, hasta: 0 });
    const nodo = comparacion();
    const resto = actual();
    if (resto.t !== 'fin') fallar(resto.t === 'simbolo' && resto.v === ')' ? 'Sobra un paréntesis de cierre.' : `Sobra "${texto.slice(resto.desde, resto.hasta)}": ¿falta un operador o una coma?`, resto);
    return nodo;
}

/** El árbol de una fórmula, o el error de sintaxis con su posición. */
export function analizarFormula(texto: string): { nodo: NodoFormula; error: null } | { nodo: null; error: ErrorFormula } {
    try {
        return { nodo: leer(texto ?? ''), error: null };
    } catch (e) {
        if (e instanceof FalloFormula) return { nodo: null, error: e.error };
        throw e;
    }
}

/** Columnas (`alias.columna`) que usa una fórmula, sin repetir. Vacío si no se puede leer. */
export function columnasDeFormula(texto: string): { alias: string; campo: string; desde: number; hasta: number }[] {
    const r = analizarFormula(texto);
    if (!r.nodo) return [];
    const vistas = new Map<string, { alias: string; campo: string; desde: number; hasta: number }>();
    const recorrer = (n: NodoFormula) => {
        if (n.k === 'campo') { const k = `${n.alias}.${n.campo}`; if (!vistas.has(k)) vistas.set(k, { alias: n.alias, campo: n.campo, desde: n.desde, hasta: n.hasta }); }
        if (n.k === 'binario') { recorrer(n.a); recorrer(n.b); }
        if (n.k === 'negativo') recorrer(n.a);
        if (n.k === 'funcion') n.args.forEach(recorrer);
    };
    recorrer(r.nodo);
    return Array.from(vistas.values());
}

/**
 * La fórmula con un alias de tabla cambiado (`p.nombre` → `pr.nombre`), sin tocar textos ni otras palabras. Si la
 * fórmula no se puede leer, queda como está.
 */
export function reemplazarAlias(texto: string, viejo: string, nuevo: string): string {
    const r = analizarFormula(texto);
    if (!r.nodo) return texto;
    const posiciones: number[] = [];
    const recorrer = (n: NodoFormula) => {
        if (n.k === 'campo' && n.alias === viejo) posiciones.push(n.desde);
        if (n.k === 'binario') { recorrer(n.a); recorrer(n.b); }
        if (n.k === 'negativo') recorrer(n.a);
        if (n.k === 'funcion') n.args.forEach(recorrer);
    };
    recorrer(r.nodo);
    let resultado = texto;
    for (const desde of posiciones.sort((a, b) => b - a)) {
        resultado = resultado.slice(0, desde) + nuevo + resultado.slice(desde + viejo.length);
    }
    return resultado;
}

// ─── Traducción a SQL ────────────────────────────────────────────────────────

export interface ContextoFormula {
    /** Zona horaria del dataset (ya validada). */
    zona: string;
    /**
     * Tipo de una columna de la consulta: `null` si el alias no está en la consulta, `undefined` si no se conoce el
     * tipo (se trata como un valor cualquiera).
     */
    tipoColumna: (alias: string, campo: string) => TipoCampo | undefined | null;
    /** Tablas de la consulta, para los mensajes ("p" → "Project"). */
    tablaDe?: (alias: string) => string | undefined;
}

interface Tipado { sql: string; tipo: TipoCampo }

export interface FormulaCompilada {
    sql: string;
    tipo: TipoCampo;
}

const q = (identificador: string) => `"${identificador.replace(/"/g, '""')}"`;
const literal = (valor: string) => `'${valor.replace(/'/g, "''")}'`;

const FECHA_TEXTO = /^\d{4}-\d{2}-\d{2}$/;
const esFecha = (t: TipoCampo) => t === 'fecha' || t === 'fechaHora' || t === 'fechaHoraZona';
const esInstante = (t: TipoCampo) => t === 'fechaHora' || t === 'fechaHoraZona';
const NOMBRE_TIPO: Record<TipoCampo, string> = {
    texto: 'un texto', numero: 'un número', fecha: 'una fecha', fechaHora: 'una fecha y hora', fechaHoraZona: 'una fecha y hora',
    logico: 'un sí/no', otro: 'un valor',
};
type Familia = 'numero' | 'texto' | 'fecha' | 'logico' | 'otro';
const familia = (t: TipoCampo): Familia => (esFecha(t) ? 'fecha' : t === 'numero' || t === 'texto' || t === 'logico' ? t : 'otro');

function traducir(texto: string, raiz: NodoFormula, ctx: ContextoFormula): Tipado {
    const fragmento = (n: Posicion) => texto.slice(n.desde, n.hasta).trim();
    /** Día en la hora local: las fechas y horas de la base están en UTC. */
    const diaLocal = (v: Tipado): string => {
        if (v.tipo === 'fechaHora') return `timezone(${literal(ctx.zona)}, timezone('UTC', ${v.sql}))::date`;
        if (v.tipo === 'fechaHoraZona') return `timezone(${literal(ctx.zona)}, ${v.sql})::date`;
        if (v.tipo === 'fecha') return v.sql;
        return `(${v.sql})::date`;
    };
    const exigir = (v: Tipado, n: NodoFormula, familias: Familia[], para: string) => {
        const f = familia(v.tipo);
        if (f === 'otro' || familias.includes(f)) return;
        const esperado = familias.map(x => NOMBRE_TIPO[x === 'fecha' ? 'fecha' : (x as TipoCampo)]).join(' o ');
        fallar(`${para} necesita ${esperado} y "${fragmento(n)}" es ${NOMBRE_TIPO[v.tipo]}.`, n);
    };
    /** Tipo común de valores que se devuelven juntos (SI, SI_VACIO, MAYOR…). Las fechas mezcladas pasan a día local. */
    const unificar = (valores: { v: Tipado; n: NodoFormula }[], funcion: string): Tipado[] => {
        const conocidos = valores.filter(x => familia(x.v.tipo) !== 'otro');
        if (conocidos.length === 0) return valores.map(x => x.v);
        const base = familia(conocidos[0].v.tipo);
        const distinto = conocidos.find(x => familia(x.v.tipo) !== base);
        if (distinto) fallar(`${funcion} devuelve valores de distinto tipo: "${fragmento(conocidos[0].n)}" es ${NOMBRE_TIPO[conocidos[0].v.tipo]} y "${fragmento(distinto.n)}" es ${NOMBRE_TIPO[distinto.v.tipo]}.`, distinto.n);
        if (base === 'fecha' && conocidos.some(x => x.v.tipo === 'fecha') && conocidos.some(x => esInstante(x.v.tipo))) {
            return valores.map(x => (esFecha(x.v.tipo) ? { sql: diaLocal(x.v), tipo: 'fecha' as TipoCampo } : x.v));
        }
        return valores.map(x => x.v);
    };
    const tipoResultado = (vs: Tipado[]): TipoCampo => vs.find(v => v.tipo !== 'otro')?.tipo ?? 'otro';

    const nodo = (n: NodoFormula): Tipado => {
        switch (n.k) {
            case 'numero': return { sql: n.valor, tipo: 'numero' };
            case 'texto': return { sql: literal(n.valor), tipo: 'texto' };
            case 'logico': return { sql: n.valor ? 'TRUE' : 'FALSE', tipo: 'logico' };
            case 'variable': {
                const nombre = n.nombre.toUpperCase();
                if (VARIABLES_FECHA.has(nombre)) return { sql: `{{${n.nombre}}}::date`, tipo: 'fecha' };
                if (VARIABLES_NUMERO.has(nombre)) return { sql: `{{${n.nombre}}}`, tipo: 'numero' };
                return fallar(`{{${n.nombre}}} no es una variable del sistema. En las fórmulas se pueden usar las de fecha y las numéricas.`, n);
            }
            case 'campo': {
                const tipo = ctx.tipoColumna(n.alias, n.campo);
                if (tipo === null) return fallar(`No hay ninguna tabla con el alias "${n.alias}" en la consulta.`, n);
                return { sql: `${q(n.alias)}.${q(n.campo)}`, tipo: tipo ?? 'otro' };
            }
            case 'negativo': {
                const a = nodo(n.a);
                exigir(a, n.a, ['numero'], 'El signo menos');
                return { sql: `(-${a.sql})`, tipo: 'numero' };
            }
            case 'binario': return binario(n as Extract<NodoFormula, { k: 'binario' }>);
            case 'funcion': return funcion(n as Extract<NodoFormula, { k: 'funcion' }>);
        }
    };

    /** Un texto AAAA-MM-DD comparado con una fecha es una fecha ("p.fechaInicio >= '2026-01-01'"). */
    const textoComoFecha = (n: NodoFormula, v: Tipado): Tipado => {
        if (n.k !== 'texto' || !FECHA_TEXTO.test(n.valor)) return v;
        const [anio, mes, dia] = n.valor.split('-').map(Number);
        const d = new Date(Date.UTC(anio, mes - 1, dia));
        if (d.getUTCFullYear() !== anio || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) fallar(`"${n.valor}" no es una fecha válida.`, n);
        return { sql: `${v.sql}::date`, tipo: 'fecha' };
    };

    const binario = (n: Extract<NodoFormula, { k: 'binario' }>): Tipado => {
        let a = nodo(n.a);
        let b = nodo(n.b);
        if (['=', '<>', '<', '>', '<=', '>='].includes(n.op)) {
            if (esFecha(a.tipo)) b = textoComoFecha(n.b, b);
            if (esFecha(b.tipo)) a = textoComoFecha(n.a, a);
        }
        const fa = familia(a.tipo);
        const fb = familia(b.tipo);
        switch (n.op) {
            case '&': return { sql: `concat(${a.sql}, ${b.sql})`, tipo: 'texto' };
            case '+': case '-': {
                // Fecha ± días, y fecha − fecha (días entre las dos).
                if (fa === 'fecha' && (fb === 'numero' || fb === 'otro')) return { sql: `(${diaLocal(a)} ${n.op} (${b.sql})::int)`, tipo: 'fecha' };
                if (n.op === '-' && fa === 'fecha' && fb === 'fecha') return { sql: `(${diaLocal(a)} - ${diaLocal(b)})`, tipo: 'numero' };
                if (n.op === '+' && fb === 'fecha' && fa === 'numero') return { sql: `(${diaLocal(b)} + (${a.sql})::int)`, tipo: 'fecha' };
                exigir(a, n.a, ['numero'], `"${n.op}"`);
                exigir(b, n.b, ['numero'], `"${n.op}"`);
                return { sql: `(${a.sql} ${n.op} ${b.sql})`, tipo: 'numero' };
            }
            case '*': {
                exigir(a, n.a, ['numero'], '"*"');
                exigir(b, n.b, ['numero'], '"*"');
                return { sql: `(${a.sql} * ${b.sql})`, tipo: 'numero' };
            }
            case '/': {
                exigir(a, n.a, ['numero'], '"/"');
                exigir(b, n.b, ['numero'], '"/"');
                // Siempre decimal (en PostgreSQL, 5 / 2 entre enteros da 2) y sin error al dividir por cero.
                return { sql: `(${a.sql})::numeric / NULLIF((${b.sql})::numeric, 0)`, tipo: 'numero' };
            }
            default: {
                if (fa !== 'otro' && fb !== 'otro' && fa !== fb) {
                    fallar(`No se puede comparar ${NOMBRE_TIPO[a.tipo]} ("${fragmento(n.a)}") con ${NOMBRE_TIPO[b.tipo]} ("${fragmento(n.b)}").`, n);
                }
                if ((fa === 'logico' || fb === 'logico') && n.op !== '=' && n.op !== '<>') fallar('Un sí/no solo se compara con = o <>.', n);
                // Dos fechas y horas se comparan con la hora; si una es solo fecha, por día local.
                if (fa === 'fecha' && fb === 'fecha' && !(esInstante(a.tipo) && esInstante(b.tipo))) {
                    return { sql: `(${diaLocal(a)} ${n.op} ${diaLocal(b)})`, tipo: 'logico' };
                }
                return { sql: `(${a.sql} ${n.op} ${b.sql})`, tipo: 'logico' };
            }
        }
    };

    const funcion = (n: Extract<NodoFormula, { k: 'funcion' }>): Tipado => {
        const aridad = ARIDAD[n.nombre];
        if (!aridad) {
            const parecida = FUNCIONES_FORMULA.find(f => f.nombre.startsWith(n.nombre.slice(0, 3)));
            return fallar(`No existe la función ${n.nombre}.${parecida ? ` ¿Quisiste decir ${parecida.nombre}?` : ''}`, n);
        }
        const [min, max] = aridad;
        if (n.args.length < min || n.args.length > max) {
            fallar(`${n.nombre} lleva ${min === max ? (min === 0 ? 'ningún valor' : `${min} valor${min === 1 ? '' : 'es'}`) : `de ${min} a ${max} valores`}: ${FIRMA.get(n.nombre)}.`, n);
        }
        const args = n.args.map(a => ({ v: nodo(a), n: a }));
        const numerico = (i: number) => { exigir(args[i].v, args[i].n, ['numero'], n.nombre); return args[i].v.sql; };
        const logico = (i: number) => { exigir(args[i].v, args[i].n, ['logico'], n.nombre); return args[i].v.sql; };
        const fecha = (i: number) => { exigir(args[i].v, args[i].n, ['fecha'], n.nombre); return diaLocal(args[i].v); };
        const comoTexto = (i: number) => (args[i].v.tipo === 'texto' ? args[i].v.sql : `(${args[i].v.sql})::text`);
        switch (n.nombre) {
            case 'SI': {
                const condicion = logico(0);
                const [si, sino] = unificar(args.slice(1), 'SI');
                return { sql: `CASE WHEN ${condicion} THEN ${si.sql}${sino ? ` ELSE ${sino.sql}` : ''} END`, tipo: tipoResultado([si, ...(sino ? [sino] : [])]) };
            }
            case 'SI_VACIO': {
                const vs = unificar(args, 'SI_VACIO');
                return { sql: `COALESCE(${vs.map(v => v.sql).join(', ')})`, tipo: tipoResultado(vs) };
            }
            case 'ESVACIO': return { sql: `(${args[0].v.sql} IS NULL)`, tipo: 'logico' };
            case 'Y': case 'O': {
                const partes = args.map((_, i) => logico(i));
                return { sql: partes.length === 1 ? partes[0] : `(${partes.join(n.nombre === 'Y' ? ' AND ' : ' OR ')})`, tipo: 'logico' };
            }
            case 'NO': return { sql: `(NOT ${logico(0)})`, tipo: 'logico' };
            case 'REDONDEAR': {
                const valor = numerico(0);
                let decimales = '0';
                if (args[1]) {
                    const d = n.args[1];
                    const negativo = d.k === 'negativo' && d.a.k === 'numero' ? `-${d.a.valor}` : null;
                    const texto = d.k === 'numero' ? d.valor : negativo;
                    if (texto === null || !/^-?\d+$/.test(texto) || Number(texto) > 10 || Number(texto) < -6) {
                        fallar('Los decimales de REDONDEAR tienen que ser un número entero entre -6 y 10.', d);
                    }
                    decimales = texto!;
                }
                return { sql: `ROUND((${valor})::numeric, ${decimales})`, tipo: 'numero' };
            }
            case 'ENTERO': return { sql: `FLOOR(${numerico(0)})`, tipo: 'numero' };
            case 'ABS': return { sql: `ABS(${numerico(0)})`, tipo: 'numero' };
            case 'MAYOR': case 'MENOR': {
                const vs = unificar(args, n.nombre);
                return { sql: `${n.nombre === 'MAYOR' ? 'GREATEST' : 'LEAST'}(${vs.map(v => v.sql).join(', ')})`, tipo: tipoResultado(vs) };
            }
            case 'CONCATENAR': return { sql: `concat(${args.map(a => a.v.sql).join(', ')})`, tipo: 'texto' };
            case 'MAYUSCULAS': return { sql: `upper(${comoTexto(0)})`, tipo: 'texto' };
            case 'MINUSCULAS': return { sql: `lower(${comoTexto(0)})`, tipo: 'texto' };
            case 'LARGO': return { sql: `length(${comoTexto(0)})`, tipo: 'numero' };
            case 'TEXTO': return { sql: comoTexto(0), tipo: 'texto' };
            case 'ANIO': return { sql: `date_part('year', ${fecha(0)})::int`, tipo: 'numero' };
            case 'MES': return { sql: `date_part('month', ${fecha(0)})::int`, tipo: 'numero' };
            case 'DIA': return { sql: `date_part('day', ${fecha(0)})::int`, tipo: 'numero' };
            case 'FECHA': return { sql: fecha(0), tipo: 'fecha' };
            case 'DIAS_ENTRE': return { sql: `(${fecha(1)} - ${fecha(0)})`, tipo: 'numero' };
            case 'HOY': return { sql: `timezone(${literal(ctx.zona)}, now())::date`, tipo: 'fecha' };
        }
        return fallar(`No existe la función ${n.nombre}.`, n);
    };

    return nodo(raiz);
}

/** Traduce una fórmula a una expresión de PostgreSQL y dice qué tipo de valor da, o el error con su posición. */
export function compilarFormula(texto: string, ctx: ContextoFormula): { resultado: FormulaCompilada; error: null } | { resultado: null; error: ErrorFormula } {
    try {
        const raiz = leer(texto ?? '');
        const r = traducir(texto, raiz, ctx);
        return { resultado: { sql: r.sql, tipo: r.tipo }, error: null };
    } catch (e) {
        if (e instanceof FalloFormula) return { resultado: null, error: e.error };
        throw e;
    }
}
