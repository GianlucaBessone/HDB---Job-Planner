/**
 * De SQL a la definición visual (versión 2): lo que permite pasar del modo SQL al constructor sin perder la consulta.
 *
 * Se lee el SQL con node-sql-parser y se reconstruyen los pasos: tabla principal y uniones (igualdades entre
 * columnas), columnas, filtros (grupos Y/O), resumen (medidas, agrupaciones con fechas por período y condiciones del
 * HAVING), orden y límite. Las expresiones que no son una columna se convierten en campos calculados cuando tienen
 * fórmula equivalente (`formulas.ts`).
 *
 * Si algo no se puede representar (WITH, UNION, subconsultas, funciones de ventana, OFFSET, funciones sin fórmula…)
 * se devuelve el motivo en palabras y la consulta sigue en modo SQL. Cuando la conversión cambia algo del resultado
 * (por ejemplo, una fecha que se comparaba en UTC y en modo visual se compara en la hora local), se devuelve un aviso.
 * Los nombres de las columnas del resultado se conservan, porque los usan los KPI.
 *
 * Solo servidor: usa node-sql-parser.
 */
import * as sqlParser from 'node-sql-parser/build/postgresql.js';
import {
    aliasPara,
    compilarVisual,
    definicionVacia,
    grupoVacio,
    nombresDeSalida,
    nuevoId,
    tipoCampo,
    type AgrupacionFecha,
    type CampoCalculado,
    type CondicionResumen,
    type DefinicionVisualV2,
    type FuncionMedida,
    type GrupoFiltro,
    type OperadorFiltro,
    type OperadorResumen,
    type RefCampo,
    type ReglaFiltro,
    type TipoCampo,
    type TipoUnion,
} from './compilador';
import { columnasDeFormula, compilarFormula } from './formulas';
import { variablesDeFecha, variablesNumericas } from './variables';
import { zonaValida } from './zonaHoraria';

export interface TablaConocida {
    nombre: string;
    columnas: { nombre: string; tipoDato?: string | null }[];
}

export type ResultadoDesdeSQL =
    | { representable: true; definicion: DefinicionVisualV2; avisos: string[]; motivo?: undefined }
    | { representable: false; motivo: string; definicion?: undefined; avisos?: undefined };

type Nodo = Record<string, any>;

class NoRepresentable extends Error {
    readonly motivo: string;
    constructor(motivo: string) { super(motivo); this.motivo = motivo; }
}
const no = (motivo: string): never => { throw new NoRepresentable(motivo); };

let parser: any = null;
function obtenerParser(): any {
    if (!parser) {
        const Clase = (sqlParser as any).Parser ?? (sqlParser as any).default?.Parser;
        parser = new Clase();
    }
    return parser;
}

const VARIABLES_SISTEMA = new Set([...Object.keys(variablesDeFecha()), ...Object.keys(variablesNumericas())].map(n => n.toUpperCase()));
const MARCA = '\u00a7\u00a7';
const VARIABLE_MARCADA = new RegExp(`^${MARCA}(.+)${MARCA}$`);
const ALIAS_VALIDO = /^[a-z][a-z0-9_]{0,30}$/;

const UNIONES: Record<string, TipoUnion> = {
    'JOIN': 'interna', 'INNER JOIN': 'interna',
    'LEFT JOIN': 'izquierda', 'LEFT OUTER JOIN': 'izquierda',
    'RIGHT JOIN': 'derecha', 'RIGHT OUTER JOIN': 'derecha',
    'FULL JOIN': 'completa', 'FULL OUTER JOIN': 'completa',
};
const MEDIDAS: Record<string, FuncionMedida> = { SUM: 'suma', AVG: 'promedio', MIN: 'minimo', MAX: 'maximo' };
const PERIODOS: Record<string, AgrupacionFecha> = { day: 'dia', week: 'semana', month: 'mes', quarter: 'trimestre', year: 'anio' };
const COMPARACIONES: Record<string, Exclude<OperadorFiltro, 'entre'>> = { '=': 'igual', '<>': 'distinto', '!=': 'distinto', '>': 'mayor', '>=': 'mayor_igual', '<': 'menor', '<=': 'menor_igual' };
const INVERSA: Record<string, string> = { '=': '=', '<>': '<>', '!=': '<>', '>': '<', '>=': '<=', '<': '>', '<=': '>=' };

// ─── Lectura del árbol ───────────────────────────────────────────────────────

const esTexto = (n: Nodo | null | undefined) => !!n && (n.type === 'single_quote_string' || n.type === 'string' || n.type === 'natural_string');
/** Valor de un texto entre comillas simples: el lector deja las comillas dobladas ('') como están. */
const valorTexto = (n: Nodo): string => String(n.value ?? '').replace(/''/g, "'");
const nombreColumnaDe = (c: any): string | null => (typeof c === 'string' ? c : typeof c?.expr?.value === 'string' ? c.expr.value : null);
const calificadorDe = (t: any): string | null => (typeof t === 'string' ? t : typeof t?.value === 'string' ? t.value : null);
function nombreFuncionDe(n: Nodo): string {
    if (typeof n.name === 'string') return n.name.toLowerCase();
    const partes = n.name?.name;
    return Array.isArray(partes) && partes.length > 0 ? String(partes[partes.length - 1]?.value ?? '').toLowerCase() : '';
}
const argumentos = (n: Nodo): Nodo[] => (Array.isArray(n.args?.value) ? n.args.value : n.args?.expr ? [n.args.expr] : []);
const tipoCast = (n: Nodo): string => String(n.target?.[0]?.dataType ?? '').toUpperCase();
const esCast = (n: Nodo | null | undefined, ...tipos: string[]) => !!n && n.type === 'cast' && tipos.includes(tipoCast(n));
const literal = (v: string) => `'${v.replace(/'/g, "''")}'`;

/** Texto corto de un nodo para los mensajes. */
function mostrar(n: Nodo): string {
    try {
        const texto = obtenerParser().exprToSQL(n, { database: 'postgresql' });
        return String(texto).replace(new RegExp(`'${MARCA}(.+?)${MARCA}'`, 'g'), '{{$1}}').slice(0, 80);
    } catch {
        return 'una expresión';
    }
}

/** ¿Hay en el nodo algo de este tipo (función de ventana, subconsulta, agregado)? */
function contiene(n: any, prueba: (x: Nodo) => boolean): boolean {
    if (!n || typeof n !== 'object') return false;
    if (Array.isArray(n)) return n.some(x => contiene(x, prueba));
    if (prueba(n)) return true;
    return Object.keys(n).some(k => k !== 'loc' && contiene(n[k], prueba));
}
const esAgregado = (n: Nodo) => n.type === 'aggr_func';

// ─── Conversión ──────────────────────────────────────────────────────────────

interface Fuente { nombre: string; alias: string; refs: string[]; columnas: Map<string, { nombre: string; tipo: TipoCampo }> | null }

class Conversor {
    def: DefinicionVisualV2 = definicionVacia();
    avisos = new Set<string>();
    fuentes: Fuente[] = [];
    zona: string;
    porTabla: Map<string, TablaConocida>;
    porTablaMin: Map<string, TablaConocida>;
    calculadoPorFormula = new Map<string, CampoCalculado>();

    constructor(zona: string, diccionario: TablaConocida[] | null) {
        this.zona = zona;
        this.porTabla = new Map((diccionario ?? []).map(t => [t.nombre, t]));
        this.porTablaMin = new Map((diccionario ?? []).map(t => [t.nombre.toLowerCase(), t]));
    }

    // Tablas ──────────────────────────────────────────────────────────────────

    agregarFuente(item: Nodo, i: number): Fuente {
        if (item.expr) no('Lee de una subconsulta (SELECT dentro del FROM): en modo visual se parte de una tabla.');
        if (item.db && String(item.db).toLowerCase() !== 'public') no(`Usa una tabla del esquema "${item.db}": el modo visual solo usa las tablas del sistema.`);
        let nombre = String(item.table);
        const conocida = this.porTabla.get(nombre) ?? this.porTablaMin.get(nombre.toLowerCase());
        if (conocida && conocida.nombre !== nombre) {
            this.avisos.add(`La tabla ${nombre} se tomó como "${conocida.nombre}", como está en la base.`);
            nombre = conocida.nombre;
        }
        const usados = this.fuentes.map(f => f.alias);
        const sqlAlias = typeof item.as === 'string' ? item.as : null;
        const alias = sqlAlias && ALIAS_VALIDO.test(sqlAlias) && !usados.includes(sqlAlias) ? sqlAlias : aliasPara(nombre, usados);
        const columnas = conocida ? new Map(conocida.columnas.map(c => [c.nombre, { nombre: c.nombre, tipo: tipoCampo(c.tipoDato) }])) : null;
        const fuente: Fuente = { nombre, alias, refs: Array.from(new Set([sqlAlias ?? String(item.table), String(item.table)])), columnas };
        this.fuentes.push(fuente);
        if (i === 0) this.def.tabla = { tabla: nombre, alias };
        return fuente;
    }

    fuenteDe(calificador: string): Fuente {
        return this.fuentes.find(f => f.refs.includes(calificador))
            ?? this.fuentes.find(f => f.refs.some(r => r.toLowerCase() === calificador.toLowerCase()))
            ?? no(`Usa "${calificador}", que no es una tabla de la consulta.`);
    }

    /** Columna de una tabla de la consulta (con el nombre y el tipo del diccionario, si está). */
    columna(n: Nodo, tipoPorForma?: TipoCampo): RefCampo {
        const campo = nombreColumnaDe(n.column);
        if (!campo || campo === '*') no('Usa * dentro de una expresión.');
        const calificador = calificadorDe(n.table);
        let fuente: Fuente;
        if (calificador) fuente = this.fuenteDe(calificador);
        else {
            const candidatas = this.fuentes.filter(f => !f.columnas || f.columnas.has(campo!) || Array.from(f.columnas.keys()).some(c => c.toLowerCase() === campo!.toLowerCase()));
            if (this.fuentes.length === 1) fuente = this.fuentes[0];
            else if (candidatas.length === 1) fuente = candidatas[0];
            else return no(`La columna "${campo}" puede ser de varias tablas: escribila con la tabla delante (alias.${campo}).`);
        }
        let nombre = campo!;
        let tipo: TipoCampo | undefined;
        if (fuente.columnas) {
            const exacta = fuente.columnas.get(nombre) ?? Array.from(fuente.columnas.values()).find(c => c.nombre.toLowerCase() === nombre.toLowerCase());
            if (exacta) {
                if (exacta.nombre !== nombre) this.avisos.add(`La columna ${nombre} se tomó como "${exacta.nombre}", como está en la base.`);
                nombre = exacta.nombre;
                tipo = exacta.tipo;
            }
        }
        if ((!tipo || tipo === 'otro') && tipoPorForma) tipo = tipoPorForma;
        return { alias: fuente.alias, campo: nombre, ...(tipo ? { tipo } : {}) };
    }

    uniones(from: Nodo[]) {
        from.forEach((item, i) => {
            const fuente = this.agregarFuente(item, i);
            if (i === 0) return;
            const join = String(item.join ?? '').toUpperCase();
            if (!join) no(`Une "${item.table}" con una coma: en modo visual las uniones se escriben con JOIN … ON.`);
            const tipo = UNIONES[join] ?? no(`Usa ${join}, que el modo visual no tiene.`);
            if (item.using) no(`La unión con "${fuente.nombre}" usa USING: escribí la condición con ON (a.columna = b.columna).`);
            if (!item.on) no(`La unión con "${fuente.nombre}" no tiene condición: el modo visual no hace productos cruzados.`);
            const igualdades: Nodo[] = [];
            const juntar = (n: Nodo) => {
                if (n.type === 'binary_expr' && n.operator === 'AND') { juntar(n.left); juntar(n.right); return; }
                igualdades.push(n);
            };
            juntar(item.on);
            const anteriores = this.fuentes.slice(0, -1).map(f => f.alias);
            const condiciones = igualdades.map(n => {
                if (n.type !== 'binary_expr' || n.operator !== '=' || n.left?.type !== 'column_ref' || n.right?.type !== 'column_ref') {
                    return no(`La unión con "${fuente.nombre}" usa una condición que no es una igualdad entre columnas (${mostrar(n)}).`);
                }
                const a = this.columna(n.left);
                const b = this.columna(n.right);
                if (b.alias === fuente.alias && anteriores.includes(a.alias)) return { desde: a, hasta: b };
                if (a.alias === fuente.alias && anteriores.includes(b.alias)) return { desde: b, hasta: a };
                return no(`La condición de la unión con "${fuente.nombre}" tiene que comparar una columna suya con una de una tabla anterior.`);
            });
            this.def.uniones.push({ id: nuevoId('u'), tabla: fuente.nombre, alias: fuente.alias, tipo, condiciones });
        });
    }

    // Fechas en la hora local ───────────────────────────────────────────────────

    /**
     * La columna de las formas con que el compilador lleva una fecha a la hora local: `timezone(z, timezone('UTC', c))`
     * (timestamp) o `timezone(z, c)` (timestamptz). Null si no es una de esas formas.
     */
    columnaEnHoraLocal(n: Nodo): RefCampo | null {
        if (n?.type !== 'function' || nombreFuncionDe(n) !== 'timezone') return null;
        const [zona, valor] = argumentos(n);
        if (!esTexto(zona) || !valor) return null;
        if (valorTexto(zona) !== this.zona) this.avisos.add(`Las fechas se pasaban a la zona ${valorTexto(zona)}: en modo visual se usa la del dataset (${this.zona}).`);
        if (valor.type === 'function' && nombreFuncionDe(valor) === 'timezone') {
            const [utc, interior] = argumentos(valor);
            if (esTexto(utc) && valorTexto(utc).toUpperCase() === 'UTC' && interior?.type === 'column_ref') return this.columna(interior, 'fechaHora');
            return null;
        }
        if (valor.type === 'column_ref') return this.columna(valor, 'fechaHoraZona');
        return null;
    }

    /** `X::date` con X una columna (en la hora local o no). */
    columnaComoDia(n: Nodo): RefCampo | null {
        if (!esCast(n, 'DATE')) return null;
        const local = this.columnaEnHoraLocal(n.expr);
        if (local) return local;
        if (n.expr?.type === 'column_ref') {
            const ref = this.columna(n.expr);
            if (ref.tipo === 'fechaHora' || ref.tipo === 'fechaHoraZona') this.avisoHoraLocal(ref);
            return ref;
        }
        return null;
    }

    avisoHoraLocal(ref: RefCampo) {
        this.avisos.add(`${ref.alias}.${ref.campo} se usaba en UTC: en modo visual las fechas se leen en la hora local del dataset (${this.zona}).`);
    }

    // Fórmulas ──────────────────────────────────────────────────────────────────

    textoColumna(ref: RefCampo) { return `${ref.alias}.${ref.campo}`; }

    /** Fórmula equivalente a una expresión de SQL, o el motivo por el que no la hay. */
    formula(n: Nodo): string {
        if (!n) return no('La consulta tiene una expresión vacía.');
        switch (n.type) {
            case 'column_ref': return this.textoColumna(this.columna(n));
            case 'number': return String(n.value);
            case 'bool': return n.value ? 'VERDADERO' : 'FALSO';
            case 'null': return no('Usa NULL en una expresión: en las fórmulas, un valor vacío sale de SI sin el tercer valor.');
            case 'unary_expr':
                if (n.operator === '-') return `-${this.formula(n.expr)}`;
                if (String(n.operator).toUpperCase() === 'NOT') return `NO(${this.formula(n.expr)})`;
                break;
            case 'case': return this.formulaCase(n);
            case 'cast': return this.formulaCast(n);
            case 'extract': {
                const campo = String(n.args?.field ?? '').toUpperCase();
                const funcion = { YEAR: 'ANIO', MONTH: 'MES', DAY: 'DIA' }[campo];
                if (!funcion) return no(`Usa EXTRACT(${campo} …), que no tiene fórmula equivalente.`);
                return `${funcion}(${this.formulaFecha(n.args.source)})`;
            }
            case 'function': return this.formulaFuncion(n);
            case 'binary_expr': return this.formulaBinaria(n);
            case 'aggr_func': return no(`Usa ${mostrar(n)} dentro de una expresión: en modo visual las medidas van solas.`);
        }
        if (esTexto(n)) {
            const marcada = valorTexto(n).match(VARIABLE_MARCADA);
            return marcada ? `{{${marcada[1]}}}` : literal(valorTexto(n));
        }
        return no(`Usa ${mostrar(n)}, que no tiene fórmula equivalente.`);
    }

    /** Una fecha dentro de ANIO(), MES(), DIAS_ENTRE()…: las fórmulas ya la llevan a la hora local. */
    formulaFecha(n: Nodo): string {
        const dia = this.columnaComoDia(n);
        if (dia) return this.textoColumna(dia);
        const local = this.columnaEnHoraLocal(n);
        if (local) return this.textoColumna(local);
        if (n?.type === 'column_ref') {
            const ref = this.columna(n);
            if (ref.tipo === 'fechaHora' || ref.tipo === 'fechaHoraZona') this.avisoHoraLocal(ref);
            return this.textoColumna(ref);
        }
        return this.formula(n);
    }

    formulaCase(n: Nodo): string {
        const ramas = (n.args ?? []) as Nodo[];
        const cuandos = ramas.filter(r => r.type === 'when');
        const sino = ramas.find(r => r.type === 'else');
        let resto = sino && sino.result?.type !== 'null' ? this.formula(sino.result) : null;
        for (let i = cuandos.length - 1; i >= 0; i--) {
            const c = cuandos[i];
            const condicion = n.expr ? `${this.formula(n.expr)} = ${this.formula(c.cond)}` : this.formula(c.cond);
            const valor = c.result?.type === 'null' ? no('Un CASE devuelve NULL en una rama que no es la última.') : this.formula(c.result);
            resto = `SI(${condicion}, ${valor}${resto !== null ? `, ${resto}` : ''})`;
        }
        return resto ?? no('Un CASE sin ramas.');
    }

    formulaCast(n: Nodo): string {
        const tipo = tipoCast(n);
        if (tipo === 'DATE') {
            const dia = this.columnaComoDia(n);
            if (dia) return `FECHA(${this.textoColumna(dia)})`;
            if (esTexto(n.expr)) {
                const marcada = valorTexto(n.expr).match(VARIABLE_MARCADA);
                return marcada ? `{{${marcada[1]}}}` : literal(valorTexto(n.expr));
            }
            if (n.expr?.type === 'function' && nombreFuncionDe(n.expr) === 'timezone') {
                const [zona, valor] = argumentos(n.expr);
                if (esTexto(zona) && valor?.type === 'function' && nombreFuncionDe(valor) === 'now') return 'HOY()';
            }
            return `FECHA(${this.formula(n.expr)})`;
        }
        if (['TEXT', 'VARCHAR', 'CHARACTER VARYING'].includes(tipo)) {
            return n.expr?.type === 'column_ref' || n.expr?.type === 'binary_expr' || n.expr?.type === 'function' ? `TEXTO(${this.formula(n.expr)})` : this.formula(n.expr);
        }
        if (['NUMERIC', 'DECIMAL', 'INT', 'INTEGER', 'INT4', 'BIGINT', 'FLOAT', 'DOUBLE PRECISION', 'REAL'].includes(tipo)) {
            const propia = n.expr?.type === 'number' || (n.expr?.type === 'function' && ['date_part', 'length', 'char_length'].includes(nombreFuncionDe(n.expr)));
            if (!['NUMERIC', 'DECIMAL'].includes(tipo) && !propia) {
                this.avisos.add(`Se quitó la conversión ${mostrar(n)}: las fórmulas no convierten entre tipos de número.`);
            }
            return this.formula(n.expr);
        }
        return no(`Convierte a ${tipo.toLowerCase()} (${mostrar(n)}), algo que las fórmulas no hacen.`);
    }

    formulaFuncion(n: Nodo): string {
        const nombre = nombreFuncionDe(n);
        const args = argumentos(n);
        const f = (i: number) => this.formula(args[i]);
        const sinTexto = (x: Nodo) => (esCast(x, 'TEXT', 'VARCHAR') ? x.expr : x);
        if (n.over) no(`Usa ${nombre}() con OVER (función de ventana), algo que el modo visual no tiene.`);
        switch (nombre) {
            case 'not': return `NO(${f(0)})`;
            case 'coalesce': {
                if (args.length < 2) break;
                let r = f(args.length - 1);
                for (let i = args.length - 2; i >= 0; i--) r = `SI_VACIO(${f(i)}, ${r})`;
                return r;
            }
            case 'round': {
                const valor = esCast(args[0], 'NUMERIC') ? args[0].expr : args[0];
                const decimales = args[1];
                if (decimales && !(decimales.type === 'number' || (decimales.type === 'unary_expr' && decimales.expr?.type === 'number'))) break;
                const d = decimales ? (decimales.type === 'number' ? String(decimales.value) : `-${decimales.expr.value}`) : '0';
                return `REDONDEAR(${this.formula(valor)}, ${d})`;
            }
            case 'floor': return `ENTERO(${f(0)})`;
            case 'abs': return `ABS(${f(0)})`;
            case 'greatest': return `MAYOR(${args.map((_, i) => f(i)).join(', ')})`;
            case 'least': return `MENOR(${args.map((_, i) => f(i)).join(', ')})`;
            case 'concat': return `CONCATENAR(${args.map((_, i) => f(i)).join(', ')})`;
            case 'upper': return `MAYUSCULAS(${this.formula(sinTexto(args[0]))})`;
            case 'lower': return `MINUSCULAS(${this.formula(sinTexto(args[0]))})`;
            case 'length': case 'char_length': return `LARGO(${this.formula(sinTexto(args[0]))})`;
            case 'date_part': {
                const parte = esTexto(args[0]) ? valorTexto(args[0]).toLowerCase() : '';
                const funcion = ({ year: 'ANIO', month: 'MES', day: 'DIA' } as Record<string, string>)[parte];
                if (!funcion) break;
                return `${funcion}(${this.formulaFecha(args[1])})`;
            }
            case 'current_date': case 'now': case 'current_timestamp':
                this.avisos.add(`${nombre.toUpperCase()} se tomó como HOY(), en la zona horaria del dataset.`);
                return 'HOY()';
            case 'nullif': return `SI(${f(0)} <> ${f(1)}, ${f(0)})`;
        }
        return no(`Usa la función ${nombre}(), que no tiene equivalente en las fórmulas.`);
    }

    formulaBinaria(n: Nodo): string {
        const op = String(n.operator).toUpperCase();
        if (op === 'AND' || op === 'OR') {
            const partes: Nodo[] = [];
            const juntar = (x: Nodo) => {
                if (x.type === 'binary_expr' && String(x.operator).toUpperCase() === op && !x.parentheses) { juntar(x.left); juntar(x.right); return; }
                partes.push(x);
            };
            juntar(n.left);
            juntar(n.right);
            return `${op === 'AND' ? 'Y' : 'O'}(${partes.map(p => this.formula(p)).join(', ')})`;
        }
        if (op === '/') {
            // La división del compilador: (a)::numeric / NULLIF((b)::numeric, 0).
            const a = esCast(n.left, 'NUMERIC') ? n.left.expr : n.left;
            const derecha = n.right;
            const segura = derecha?.type === 'function' && nombreFuncionDe(derecha) === 'nullif' && argumentos(derecha)[1]?.type === 'number' && argumentos(derecha)[1].value === 0;
            const b = segura ? (esCast(argumentos(derecha)[0], 'NUMERIC') ? argumentos(derecha)[0].expr : argumentos(derecha)[0]) : derecha;
            if (!segura || !esCast(n.left, 'NUMERIC')) this.avisos.add(`La división ${mostrar(n)} ahora siempre da decimales y no falla al dividir por cero (da vacío).`);
            return `(${this.formula(a)} / ${this.formula(b)})`;
        }
        if (op === '+' || op === '-' || op === '*') {
            // Fecha + días del compilador: (fecha + (n)::int).
            const b = op !== '*' && esCast(n.right, 'INT', 'INTEGER') ? n.right.expr : n.right;
            const izquierda = op !== '*' ? this.formulaPosibleFecha(n.left) : this.formula(n.left);
            const derecha = op !== '*' ? this.formulaPosibleFecha(b) : this.formula(b);
            return `(${izquierda} ${op} ${derecha})`;
        }
        if (op === '||') {
            this.avisos.add(`${mostrar(n)} se convirtió con &, que saltea los valores vacíos (con ||, un vacío daba vacío).`);
            return `(${this.formula(n.left)} & ${this.formula(n.right)})`;
        }
        if (COMPARACIONES[op]) {
            return `(${this.formulaPosibleFecha(n.left)} ${op === '!=' ? '<>' : op} ${this.formulaPosibleFecha(n.right)})`;
        }
        if (op === 'IS' || op === 'IS NOT') {
            if (n.right?.type === 'null') return op === 'IS' ? `ESVACIO(${this.formula(n.left)})` : `NO(ESVACIO(${this.formula(n.left)}))`;
            if (n.right?.type === 'bool' && op === 'IS') return n.right.value ? this.formula(n.left) : `NO(${this.formula(n.left)})`;
        }
        if ((op === 'IN' || op === 'NOT IN') && n.right?.type === 'expr_list') {
            const x = this.formula(n.left);
            const partes = (n.right.value as Nodo[]).map(v => `${x} ${op === 'IN' ? '=' : '<>'} ${this.formula(v)}`);
            return partes.length === 1 ? partes[0] : `${op === 'IN' ? 'O' : 'Y'}(${partes.join(', ')})`;
        }
        if (op === 'BETWEEN' && n.right?.type === 'expr_list') {
            const x = this.formulaPosibleFecha(n.left);
            const [a, b] = n.right.value as Nodo[];
            return `Y(${x} >= ${this.formulaPosibleFecha(a)}, ${x} <= ${this.formulaPosibleFecha(b)})`;
        }
        return no(`Usa ${op} en ${mostrar(n)}, que no tiene fórmula equivalente.`);
    }

    /** Un operando que puede ser una fecha en la hora local (la forma del compilador) o cualquier expresión. */
    formulaPosibleFecha(n: Nodo): string {
        const dia = this.columnaComoDia(n);
        if (dia) return this.textoColumna(dia);
        return this.formula(n);
    }

    /**
     * Referencia para una expresión: la columna, o un campo calculado con su fórmula (si ya hay uno con la misma
     * fórmula, se reutiliza).
     */
    ref(n: Nodo, nombreSugerido?: string | null, tipoPorForma?: TipoCampo): RefCampo {
        if (n?.type === 'column_ref') return this.columna(n, tipoPorForma);
        const formula = this.formula(n);
        const existente = this.calculadoPorFormula.get(formula);
        if (existente) return this.refCalculado(existente);
        const columnas = columnasDeFormula(formula).map(c => {
            const fuente = this.fuentes.find(f => f.alias === c.alias);
            const tipo = fuente?.columnas?.get(c.campo)?.tipo;
            return { alias: c.alias, campo: c.campo, ...(tipo ? { tipo } : {}) };
        });
        const usados = new Set(this.def.calculados.map(c => c.nombre.toLowerCase()));
        let nombre = (nombreSugerido ?? '').trim().slice(0, 63) || 'calculado';
        if (usados.has(nombre.toLowerCase())) {
            let i = 2;
            while (usados.has(`${nombre}_${i}`.toLowerCase())) i++;
            nombre = `${nombre}_${i}`;
        }
        const calculado: CampoCalculado = { id: nuevoId('f'), nombre, formula, columnas };
        const r = this.compilarCalculado(calculado);
        if (r.error) return no(`${mostrar(n)} no se pudo pasar a una fórmula: ${r.error.mensaje}`);
        this.def.calculados.push(calculado);
        this.calculadoPorFormula.set(formula, calculado);
        return this.refCalculado(calculado);
    }

    compilarCalculado(c: CampoCalculado) {
        return compilarFormula(c.formula, {
            zona: this.zona,
            tipoColumna: (alias, campo) => (this.fuentes.some(f => f.alias === alias) ? c.columnas.find(x => x.alias === alias && x.campo === campo)?.tipo : null),
        });
    }

    refCalculado(c: CampoCalculado): RefCampo {
        const tipo = this.compilarCalculado(c).resultado?.tipo;
        return { alias: '', campo: c.nombre, calculado: c.id, ...(tipo ? { tipo } : {}) };
    }

    // Filtros ─────────────────────────────────────────────────────────────────

    valor(n: Nodo): string | null {
        if (!n) return null;
        if (n.type === 'number') return String(n.value);
        if (n.type === 'unary_expr' && n.operator === '-' && n.expr?.type === 'number') return `-${n.expr.value}`;
        if (esTexto(n)) {
            const marcada = valorTexto(n).match(VARIABLE_MARCADA);
            return marcada ? `{{${marcada[1]}}}` : valorTexto(n);
        }
        if (esCast(n, 'DATE', 'TIMESTAMP', 'NUMERIC', 'INT', 'INTEGER', 'TEXT')) return this.valor(n.expr);
        return null;
    }

    /** Lo que se filtra: una columna (también como día local o como texto) o un campo calculado. */
    operando(n: Nodo): RefCampo {
        const dia = this.columnaComoDia(n);
        if (dia) return dia;
        if (esCast(n, 'TEXT', 'VARCHAR') && n.expr?.type === 'column_ref') return this.columna(n.expr);
        return this.ref(n);
    }

    filtros(where: Nodo | null): GrupoFiltro {
        if (!where) return grupoVacio();
        const raiz = this.grupoODe(where);
        return raiz.tipo === 'grupo' ? raiz : { ...grupoVacio(), reglas: [raiz] };
    }

    grupoODe(n: Nodo): ReglaFiltro | GrupoFiltro {
        const op = n.type === 'binary_expr' ? String(n.operator).toUpperCase() : '';
        if (op === 'AND' || op === 'OR') {
            const partes: Nodo[] = [];
            const juntar = (x: Nodo) => {
                if (x.type === 'binary_expr' && String(x.operator).toUpperCase() === op) { juntar(x.left); juntar(x.right); return; }
                partes.push(x);
            };
            juntar(n.left);
            juntar(n.right);
            return { id: nuevoId('g'), tipo: 'grupo', union: op === 'AND' ? 'Y' : 'O', reglas: partes.map(p => this.grupoODe(p)) };
        }
        return this.regla(n);
    }

    regla(n: Nodo): ReglaFiltro {
        const r = this.reglaSimple(n);
        if (r) return r;
        // Cualquier otra condición: un campo calculado sí/no y el filtro "es sí".
        const ref = this.ref(n, 'condicion');
        if (ref.tipo && ref.tipo !== 'logico' && ref.tipo !== 'otro') no(`El filtro ${mostrar(n)} no es una condición.`);
        return { id: nuevoId('r'), tipo: 'regla', ref: { ...ref, tipo: 'logico' }, operador: 'verdadero' };
    }

    reglaSimple(n: Nodo): ReglaFiltro | null {
        if (n.type !== 'binary_expr') return null;
        const op = String(n.operator).toUpperCase();
        const nueva = (ref: RefCampo, operador: OperadorFiltro, extra: Partial<ReglaFiltro> = {}): ReglaFiltro => ({ id: nuevoId('r'), tipo: 'regla', ref, operador, ...extra });
        if (op === 'IS' || op === 'IS NOT') {
            const ref = this.operando(n.left);
            if (n.right?.type === 'null') return nueva(ref, op === 'IS' ? 'vacio' : 'no_vacio');
            if (n.right?.type === 'bool' && op === 'IS') return nueva({ ...ref, tipo: ref.tipo ?? 'logico' }, n.right.value ? 'verdadero' : 'falso');
            return null;
        }
        if (COMPARACIONES[op]) {
            let izquierda = n.left;
            let derecha = n.right;
            let operador = op;
            if (this.valor(izquierda) !== null && this.valor(derecha) === null && derecha?.type !== 'bool') {
                [izquierda, derecha] = [derecha, izquierda];
                operador = INVERSA[op];
            }
            if (derecha?.type === 'bool' && (operador === '=' || operador === '<>')) {
                const ref = this.operando(izquierda);
                const verdadero = derecha.value === (operador === '=');
                return nueva({ ...ref, tipo: ref.tipo ?? 'logico' }, verdadero ? 'verdadero' : 'falso');
            }
            const valor = this.valor(derecha);
            if (valor === null || valor === '') return null;
            const ref = this.operando(izquierda);
            this.avisoFechaSinDia(izquierda, ref);
            return nueva(ref, COMPARACIONES[operador], { valor });
        }
        if ((op === 'IN' || op === 'NOT IN') && n.right?.type === 'expr_list') {
            const valores = (n.right.value as Nodo[]).map(v => this.valor(v));
            if (valores.some(v => v === null || v === '')) return null;
            const ref = this.operando(n.left);
            this.avisoFechaSinDia(n.left, ref);
            return nueva(ref, op === 'IN' ? 'en' : 'no_en', { valores: valores as string[] });
        }
        if (op === 'BETWEEN' && n.right?.type === 'expr_list') {
            const [a, b] = (n.right.value as Nodo[]).map(v => this.valor(v));
            if (!a || !b) return null;
            const ref = this.operando(n.left);
            this.avisoFechaSinDia(n.left, ref);
            return nueva(ref, 'entre', { valor: a, valor2: b });
        }
        if (['LIKE', 'ILIKE', 'NOT LIKE', 'NOT ILIKE'].includes(op)) {
            const patron = this.patron(n.right);
            if (!patron) return null;
            const negado = op.startsWith('NOT');
            if (negado && patron.operador !== 'contiene') return null;
            const ref = this.operando(n.left);
            if (!op.endsWith('ILIKE')) this.avisos.add(`${mostrar(n.left)} ${op} ahora no distingue mayúsculas de minúsculas.`);
            return nueva(ref, negado ? 'no_contiene' : patron.operador, { valor: patron.valor });
        }
        return null;
    }

    avisoFechaSinDia(original: Nodo, ref: RefCampo) {
        if (original?.type === 'column_ref' && (ref.tipo === 'fechaHora' || ref.tipo === 'fechaHoraZona')) {
            this.avisos.add(`El filtro sobre ${ref.alias}.${ref.campo} comparaba la fecha y hora en UTC: en modo visual compara el día en la hora local (${this.zona}).`);
        }
    }

    /** Patrón de LIKE: '%x%', 'x%', '%x', o ('%' || variable || '%'). */
    patron(n: Nodo): { operador: 'contiene' | 'empieza' | 'termina'; valor: string } | null {
        if (n?.type === 'binary_expr' && n.operator === '||') {
            const partes: Nodo[] = [];
            const juntar = (x: Nodo) => { if (x.type === 'binary_expr' && x.operator === '||') { juntar(x.left); juntar(x.right); } else partes.push(x); };
            juntar(n);
            const textos = partes.map(p => (esTexto(p) ? valorTexto(p) : null));
            const medio = partes.findIndex((p, i) => esTexto(p) && VARIABLE_MARCADA.test(valorTexto(p)) && textos[i] !== '%');
            if (medio < 0) return null;
            const antes = partes.slice(0, medio).map(p => (esTexto(p) ? valorTexto(p) : '?')).join('');
            const despues = partes.slice(medio + 1).map(p => (esTexto(p) ? valorTexto(p) : '?')).join('');
            if (!['', '%'].includes(antes) || !['', '%'].includes(despues) || (!antes && !despues)) return null;
            const valor = `{{${valorTexto(partes[medio]).match(VARIABLE_MARCADA)![1]}}}`;
            return { operador: antes && despues ? 'contiene' : antes ? 'termina' : 'empieza', valor };
        }
        if (!esTexto(n)) return null;
        const texto = valorTexto(n);
        const marcada = texto.match(VARIABLE_MARCADA);
        if (marcada) return null;
        const inicio = texto.startsWith('%');
        const fin = texto.length > 1 && texto.endsWith('%') && !texto.endsWith('\\%');
        const interior = texto.slice(inicio ? 1 : 0, fin ? -1 : undefined);
        if (/(^|[^\\])[%_]/.test(interior) || (!inicio && !fin)) return null;
        const valor = interior.replace(/\\([\\%_])/g, '$1');
        if (!valor) return null;
        return { operador: inicio && fin ? 'contiene' : inicio ? 'termina' : 'empieza', valor };
    }
}

// ─── Entrada ─────────────────────────────────────────────────────────────────

/** Nombre que PostgreSQL le da a una columna sin AS. */
function nombrePorDefecto(n: Nodo): string {
    if (n.type === 'column_ref') return nombreColumnaDe(n.column) ?? '?column?';
    if (n.type === 'aggr_func') return String(n.name).toLowerCase();
    if (n.type === 'function') return nombreFuncionDe(n);
    if (n.type === 'cast') return n.expr?.type === 'column_ref' || n.expr?.type === 'function' ? nombrePorDefecto(n.expr) : tipoCast(n).toLowerCase();
    if (n.type === 'case') return 'case';
    return '?column?';
}

/** Clave de una expresión para comparar el SELECT con el GROUP BY, el HAVING y el ORDER BY. */
function clave(c: Conversor, n: Nodo): string {
    const limpiar = (x: any): any => {
        if (Array.isArray(x)) return x.map(limpiar);
        if (!x || typeof x !== 'object') return x;
        if (x.type === 'column_ref' && nombreColumnaDe(x.column) !== '*') {
            try {
                const r = c.columna(x);
                return { col: `${r.alias}.${r.campo}` };
            } catch {
                return { col: `?.${nombreColumnaDe(x.column)}` };
            }
        }
        const r: Record<string, any> = {};
        for (const k of Object.keys(x)) if (k !== 'loc' && k !== 'parentheses' && k !== 'collate') r[k] = limpiar(x[k]);
        return r;
    };
    return JSON.stringify(limpiar(n));
}

/**
 * Convierte el SQL de un dataset en una definición visual, o explica por qué no se puede. `diccionario` da el nombre
 * exacto y el tipo de las columnas (sin él, los tipos se deducen de la forma del SQL cuando se puede).
 */
export function definicionDesdeSQL(sql: string, opciones: { zonaHoraria?: string | null; diccionario?: TablaConocida[] | null } = {}): ResultadoDesdeSQL {
    try {
        return convertir(sql, opciones);
    } catch (e) {
        if (e instanceof NoRepresentable) return { representable: false, motivo: e.motivo };
        // Una forma del árbol que no se previó: la consulta sigue en modo SQL, sin romper la revisión.
        console.error('[desdeSQL]', e);
        return { representable: false, motivo: 'Tiene partes que el modo visual no sabe leer: seguí en modo SQL.' };
    }
}

function convertir(sql: string, opciones: { zonaHoraria?: string | null; diccionario?: TablaConocida[] | null }): ResultadoDesdeSQL {
    const texto = (sql ?? '').trim().replace(/;\s*$/, '');
    if (!texto) return no('La consulta está vacía.');
    const c = new Conversor(zonaValida(opciones.zonaHoraria), opciones.diccionario ?? null);

    // Las variables del sistema pasan como textos marcados; las personalizadas (SQL sin comillas) no se representan.
    const marcado = texto.replace(/('?)\{\{\s*([^{}]*?)\s*\}\}('?)/g, (_todo: string, _a: string, nombre: string) => {
        if (!VARIABLES_SISTEMA.has(nombre.toUpperCase())) no(`Usa la variable {{${nombre}}}, que no es del sistema: el modo visual solo usa las variables del sistema.`);
        return `'${MARCA}${nombre}${MARCA}'`;
    });

    let ast: any;
    try {
        ast = obtenerParser().astify(marcado, { database: 'postgresql' });
    } catch {
        return no('No se pudo leer la consulta: corregí los errores en modo SQL antes de pasar a visual.');
    }
    const sentencias = (Array.isArray(ast) ? ast : [ast]).filter(Boolean);
    if (sentencias.length !== 1 || sentencias[0].type !== 'select') no('Solo se puede pasar a visual una consulta SELECT.');
    const raiz: Nodo = sentencias[0];
    if (raiz.with) no('Usa WITH (consultas con nombre): eso se arma solo en modo SQL.');
    if (raiz._next || raiz.set_op) no('Une varias consultas (UNION, INTERSECT o EXCEPT): eso se arma solo en modo SQL.');
    if (contiene(raiz, x => x.type === 'window_func' || (!!x.over && (x.type === 'aggr_func' || x.type === 'function')))) no('Usa funciones de ventana (OVER): eso se arma solo en modo SQL.');
    if (contiene([raiz.columns, raiz.where, raiz.having, raiz.groupby, raiz.orderby, raiz.from], x => !!x.ast)) no('Tiene una subconsulta (un SELECT dentro de otro): eso se arma solo en modo SQL.');
    if (contiene(raiz.columns, x => x.type === 'aggr_func' && !!x.filter)) no('Usa FILTER en una medida: en modo visual los filtros van en el paso Filtros.');
    if (raiz.distinct?.type && raiz.distinct.type !== 'DISTINCT') no(`Usa ${raiz.distinct.type}, que el modo visual no tiene.`);
    if (!Array.isArray(raiz.from) || raiz.from.length === 0) no('No lee ninguna tabla.');

    c.uniones(raiz.from);

    // Columnas del SELECT (con * expandido desde el diccionario).
    const items: { expr: Nodo; as: string | null }[] = [];
    const columnasSql = raiz.columns === '*' ? [{ expr: { type: 'column_ref', table: null, column: '*' }, as: null }] : raiz.columns ?? [];
    for (const col of columnasSql) {
        const e = col.expr;
        if (e?.type === 'column_ref' && nombreColumnaDe(e.column) === '*') {
            const calificador = calificadorDe(e.table);
            const fuentes = calificador ? [c.fuenteDe(calificador)] : c.fuentes;
            for (const f of fuentes) {
                if (!f.columnas) no(`Usa ${calificador ? `${calificador}.*` : '*'} con una tabla que no está en el diccionario: elegí las columnas una por una.`);
                for (const nombre of Array.from(f.columnas!.keys())) items.push({ expr: { type: 'column_ref', table: f.refs[0], column: nombre }, as: null });
            }
            c.avisos.add(`SELECT ${calificador ? `${calificador}.*` : '*'} se convirtió en sus columnas, una por una.`);
            continue;
        }
        items.push({ expr: e, as: typeof col.as === 'string' ? col.as : null });
    }
    if (items.length === 0) no('La consulta no tiene columnas.');

    const distinto = raiz.distinct?.type === 'DISTINCT';
    const grupos: Nodo[] = raiz.groupby?.columns ?? (Array.isArray(raiz.groupby) ? raiz.groupby : []);
    const resumir = distinto || grupos.length > 0 || items.some(i => contiene(i.expr, esAgregado)) || !!raiz.having;
    const nombres: { id: string; nombre: string }[] = [];
    const claves = new Map<string, string>(); // clave de la expresión → id de salida
    const medidas = new Map<string, string>(); // clave del agregado → id de medida

    items.forEach(({ expr, as }) => {
        const nombre = as ?? nombrePorDefecto(expr);
        if (nombre === '?column?') c.avisos.add(`La columna ${mostrar(expr)} no tenía nombre: se llama "calculado".`);
        const deseado = nombre === '?column?' ? 'calculado' : nombre;
        if (!resumir) {
            const id = nuevoId('c');
            c.def.columnas.push({ id, ref: c.ref(expr, deseado) });
            nombres.push({ id, nombre: deseado });
            claves.set(clave(c, expr), id);
            return;
        }
        if (expr.type === 'aggr_func') {
            if (distinto) no('Combina DISTINCT con medidas: usá solo agrupaciones.');
            const id = nuevoId('m');
            const funcion = String(expr.name).toUpperCase();
            const argumento = expr.args?.expr;
            let medida: FuncionMedida;
            if (funcion === 'COUNT') medida = argumento?.type === 'star' ? 'contar' : expr.args?.distinct ? 'contar_distintos' : 'contar_valores';
            else if (MEDIDAS[funcion] && !expr.args?.distinct) medida = MEDIDAS[funcion];
            else return no(`Usa ${mostrar(expr)}, una medida que el modo visual no tiene.`);
            c.def.resumen.medidas.push({ id, funcion: medida, ...(medida === 'contar' ? {} : { ref: c.ref(argumento, deseado) }) });
            nombres.push({ id, nombre: deseado });
            claves.set(clave(c, expr), id);
            medidas.set(clave(c, expr), id);
            return;
        }
        if (contiene(expr, esAgregado)) no(`${mostrar(expr)} combina medidas en una expresión: en modo visual cada medida va sola.`);
        const id = nuevoId('d');
        c.def.resumen.dimensiones.push({ id, ...dimension(c, expr, deseado) });
        nombres.push({ id, nombre: deseado });
        claves.set(clave(c, expr), id);
    });

    // GROUP BY: tiene que ser exactamente las agrupaciones del SELECT.
    if (resumir && !distinto) {
        const agrupadas = new Set<string>();
        for (const g of grupos) {
            let id: string | undefined;
            if (g.type === 'number') id = nombres[Number(g.value) - 1]?.id;
            else if (g.type === 'column_ref' && !calificadorDe(g.table)) {
                const porNombre = nombres.find(x => x.nombre === nombreColumnaDe(g.column));
                id = claves.get(clave(c, g)) ?? (porNombre && !porNombre.id.startsWith('m') ? porNombre.id : undefined);
            } else id = claves.get(clave(c, g));
            if (!id || !c.def.resumen.dimensiones.some(d => d.id === id)) no(`Agrupa por ${mostrar(g)}, que no está en el resultado: en modo visual se agrupa por columnas del resultado.`);
            agrupadas.add(id!);
        }
        const sueltas = c.def.resumen.dimensiones.filter(d => !agrupadas.has(d.id));
        if (sueltas.length > 0) no(`${nombres.find(n => n.id === sueltas[0].id)!.nombre} está en el resultado sin GROUP BY: agregala al GROUP BY.`);
    }

    c.def.filtros = c.filtros(raiz.where ?? null);

    // HAVING: condiciones sobre medidas del resultado, unidas con Y.
    if (raiz.having) {
        const partes: Nodo[] = [];
        const juntar = (x: Nodo) => { if (x.type === 'binary_expr' && String(x.operator).toUpperCase() === 'AND') { juntar(x.left); juntar(x.right); } else partes.push(x); };
        juntar(raiz.having);
        c.def.resumen.condiciones = partes.map(p => condicionResumen(c, p, medidas));
    }

    // ORDER BY
    for (const o of raiz.orderby ?? []) {
        const e = o.expr;
        const direccion = String(o.type ?? '').toUpperCase() === 'DESC' ? 'desc' as const : 'asc' as const;
        let salida: string | undefined;
        if (e?.type === 'number') salida = nombres[Number(e.value) - 1]?.id ?? no(`Ordena por la columna ${e.value}, que no existe.`);
        else {
            salida = claves.get(clave(c, e));
            if (!salida && e?.type === 'column_ref' && !calificadorDe(e.table)) salida = nombres.find(x => x.nombre === nombreColumnaDe(e.column))?.id;
        }
        if (salida) c.def.orden.push({ id: nuevoId('o'), salida, direccion });
        else if (!resumir) c.def.orden.push({ id: nuevoId('o'), ref: c.ref(e), direccion });
        else no(`Ordena por ${mostrar(e)}, que no está en el resultado.`);
    }

    // LIMIT
    const limite = raiz.limit?.value ?? [];
    if (raiz.limit?.seperator === 'offset' || limite.length > 1) no('Usa OFFSET (saltear filas): eso se arma solo en modo SQL.');
    if (limite.length === 1) {
        const v = limite[0];
        if (v.type === 'number' && Number.isInteger(v.value) && v.value > 0) c.def.limite = v.value;
        else if (!(v.type === 'origin' && String(v.value).toLowerCase() === 'all')) no(`Usa LIMIT ${mostrar(v)}: en modo visual el límite es un número fijo.`);
    }

    // Nombres del resultado: solo los que difieren del que pondría el constructor.
    const sinNombre = nombresDeSalida(c.def);
    const elementos = [...c.def.columnas, ...c.def.resumen.medidas, ...c.def.resumen.dimensiones];
    for (const { id, nombre } of nombres) {
        const porDefecto = sinNombre.find(s => s.id === id)?.nombre;
        if (porDefecto !== nombre) elementos.find(e => e.id === id)!.nombre = nombre;
    }

    const compilada = compilarVisual(c.def, { zonaHoraria: c.zona });
    if (!compilada.sql) no(`En modo visual faltaría algo: ${compilada.problemas[0]}`);
    const finales = compilada.salidas.map(s => s.nombre);
    const originales = (resumir ? [...c.def.resumen.dimensiones, ...c.def.resumen.medidas] : c.def.columnas).map(e => nombres.find(n => n.id === e.id)!.nombre);
    if (finales.join('\u0000') !== originales.join('\u0000')) no('Hay columnas del resultado con el mismo nombre: poneles nombres distintos con AS.');
    if (resumir) {
        const orden = nombres.map(n => n.id);
        const visual = [...c.def.resumen.dimensiones, ...c.def.resumen.medidas].map(e => e.id);
        if (orden.join() !== visual.join()) c.avisos.add('En modo visual las agrupaciones van antes que las medidas: cambió el orden de las columnas del resultado.');
    }
    return { representable: true, definicion: c.def, avisos: Array.from(c.avisos) };
}

/** Agrupación: una columna, una fecha por período (`date_trunc` o `::date`) o un campo calculado. */
function dimension(c: Conversor, n: Nodo, nombre: string): { ref: RefCampo; fecha?: AgrupacionFecha } {
    let interior: Nodo | null = null;
    let periodo: AgrupacionFecha | null = null;
    const truncar = (x: Nodo) => {
        if (x?.type !== 'function' || nombreFuncionDe(x) !== 'date_trunc') return false;
        const [unidad, valor] = argumentos(x);
        const p = esTexto(unidad) ? PERIODOS[valorTexto(unidad).toLowerCase()] : undefined;
        if (!p) return false;
        interior = valor;
        periodo = p;
        return true;
    };
    if (esCast(n, 'DATE') && truncar(n.expr)) { /* date_trunc(…)::date */ }
    else if (truncar(n)) c.avisos.add(`${nombre} ahora da solo la fecha (sin la hora 00:00).`);
    else if (esCast(n, 'DATE')) {
        const dia = c.columnaComoDia(n);
        if (dia) return { ref: dia, fecha: 'dia' };
    }
    if (interior && periodo) {
        const local = c.columnaEnHoraLocal(interior);
        if (local) return { ref: local, fecha: periodo };
        const dia = c.columnaComoDia(interior);
        if (dia) return { ref: dia, fecha: periodo };
        if ((interior as Nodo).type === 'column_ref') {
            const ref = c.columna(interior);
            if (ref.tipo === 'fechaHora' || ref.tipo === 'fechaHoraZona') c.avisoHoraLocal(ref);
            return { ref, fecha: periodo };
        }
        return { ref: c.ref(interior, nombre), fecha: periodo };
    }
    return { ref: c.ref(n, nombre) };
}

function condicionResumen(c: Conversor, n: Nodo, medidas: Map<string, string>): CondicionResumen {
    const op = n.type === 'binary_expr' ? String(n.operator).toUpperCase() : '';
    const medida = (x: Nodo) => medidas.get(clave(c, x)) ?? no(`HAVING usa ${mostrar(x)}, que no está en el resultado: agregala como medida.`);
    const numero = (x: Nodo) => {
        const v = c.valor(x);
        if (v === null || !(/^-?\d+(\.\d+)?$/.test(v) || /^\{\{.+\}\}$/.test(v))) no(`HAVING compara con ${mostrar(x)}: en modo visual se compara con un número.`);
        return v!;
    };
    const operadores: Record<string, OperadorResumen> = { '=': 'igual', '<>': 'distinto', '!=': 'distinto', '>': 'mayor', '>=': 'mayor_igual', '<': 'menor', '<=': 'menor_igual' };
    if (op === 'BETWEEN' && n.right?.type === 'expr_list') {
        const [a, b] = n.right.value as Nodo[];
        return { id: nuevoId('h'), medida: medida(n.left), operador: 'entre', valor: numero(a), valor2: numero(b) };
    }
    if (operadores[op]) {
        if (n.left?.type === 'aggr_func') return { id: nuevoId('h'), medida: medida(n.left), operador: operadores[op], valor: numero(n.right) };
        if (n.right?.type === 'aggr_func') return { id: nuevoId('h'), medida: medida(n.right), operador: operadores[INVERSA[op]], valor: numero(n.left) };
    }
    return no(`HAVING usa ${mostrar(n)}: en modo visual las condiciones del resumen comparan una medida con un número.`);
}
