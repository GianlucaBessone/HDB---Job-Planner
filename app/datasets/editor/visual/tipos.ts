/** Tipos y ayudas del constructor visual. */
import { aliasesDe, tipoCampo, type CampoCalculado, type DefinicionVisualV2, type RefCampo, type TipoCampo } from '@/lib/datos/compilador';
import { columnasDeFormula, compilarFormula, type ErrorFormula } from '@/lib/datos/formulas';

/** Columna del diccionario, como la usa el constructor. */
export interface CampoVisual {
    nombreCampo: string;
    tipoDato: string;
    tipo: TipoCampo;
    /** Tipo en palabras ("texto", "fecha y hora"…). */
    tipoTexto: string;
    descripcion: string | null;
    clave: 'PK' | 'FK' | null;
    esClaveForanea: boolean;
    referenciaTabla: string | null;
    referenciaCampo: string | null;
}

export interface TablaVisual {
    nombreTabla: string;
    descripcion: string | null;
    cantidadRegistros: number | null;
    campos: CampoVisual[];
}

/** Lo que está elegido en el constructor: sus propiedades se editan en el panel derecho. */
export type Seleccion =
    | { tipo: 'tabla' }
    | { tipo: 'union' | 'columna' | 'regla' | 'grupo' | 'medida' | 'dimension' | 'orden' | 'calculado' | 'condicion'; id: string }
    | null;

/** Las tablas de la consulta, con sus columnas, para elegir una columna. */
export interface GrupoCampos {
    alias: string;
    tabla: string;
    campos: CampoVisual[];
}

export function gruposDeCampos(def: DefinicionVisualV2, tablas: TablaVisual[]): GrupoCampos[] {
    const porNombre = new Map(tablas.map(t => [t.nombreTabla, t]));
    return aliasesDe(def).map(({ alias, tabla }) => ({ alias, tabla, campos: porNombre.get(tabla)?.campos ?? [] }));
}

export function refDe(alias: string, c: CampoVisual): RefCampo {
    return { alias, campo: c.nombreCampo, tipo: c.tipo };
}

/** La columna del diccionario a la que apunta una referencia (si la tabla y la columna siguen existiendo). */
export function campoDeRef(def: DefinicionVisualV2, tablas: TablaVisual[], ref: RefCampo | null | undefined): CampoVisual | null {
    if (!ref) return null;
    const tabla = aliasesDe(def).find(a => a.alias === ref.alias)?.tabla;
    return tablas.find(t => t.nombreTabla === tabla)?.campos.find(c => c.nombreCampo === ref.campo) ?? null;
}

export function campoVisual(c: { nombreCampo: string; tipoDato: string; descripcion?: string | null; esClavePrimaria?: boolean; esClaveForanea?: boolean; referenciaTabla?: string | null; referenciaCampo?: string | null }, tipoTexto: string): CampoVisual {
    return {
        nombreCampo: c.nombreCampo,
        tipoDato: c.tipoDato,
        tipo: tipoCampo(c.tipoDato),
        tipoTexto,
        descripcion: c.descripcion ?? null,
        clave: c.esClavePrimaria ? 'PK' : c.esClaveForanea ? 'FK' : null,
        esClaveForanea: !!c.esClaveForanea,
        referenciaTabla: c.referenciaTabla ?? null,
        referenciaCampo: c.referenciaCampo ?? null,
    };
}

/** Clases de un elemento del constructor (una "ficha"): compacto, con borde, resaltado si está elegido. */
export function claseFicha(elegida: boolean, apagada = false): string {
    return [
        'inline-flex h-7 max-w-full items-center gap-1 rounded-md border px-2 text-[12.5px] transition-colors',
        elegida
            ? 'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-950/40 dark:text-brand-100'
            : 'border-border bg-card text-foreground hover:border-slate-300 hover:bg-slate-50 dark:hover:border-slate-600 dark:hover:bg-slate-800/40',
        apagada ? 'opacity-55' : '',
    ].join(' ');
}

// ── Campos calculados ────────────────────────────────────────────────────────

/** Tipo en pocas palabras, para las fichas y los menús. */
export const TIPO_CORTO: Record<TipoCampo, string> = {
    texto: 'texto', numero: 'número', fecha: 'fecha', fechaHora: 'fecha y hora', fechaHoraZona: 'fecha y hora', logico: 'sí/no', otro: 'valor',
};

/** Tipo de una columna según el diccionario: null si el alias no es una tabla de la consulta. */
export function tipoColumnaDiccionario(def: DefinicionVisualV2, tablas: TablaVisual[]) {
    const porAlias = new Map(aliasesDe(def).map(a => [a.alias, tablas.find(t => t.nombreTabla === a.tabla)]));
    return (alias: string, campo: string): TipoCampo | undefined | null => {
        if (!porAlias.has(alias)) return null;
        return porAlias.get(alias)?.campos.find(c => c.nombreCampo === campo)?.tipo;
    };
}

/** Columnas que usa una fórmula, con el tipo del diccionario (así las guarda el campo calculado). */
export function columnasParaFormula(def: DefinicionVisualV2, tablas: TablaVisual[], formula: string): RefCampo[] {
    const tipo = tipoColumnaDiccionario(def, tablas);
    return columnasDeFormula(formula).map(c => {
        const t = tipo(c.alias, c.campo);
        return { alias: c.alias, campo: c.campo, ...(t ? { tipo: t } : {}) };
    });
}

/** Un campo calculado con lo que da su fórmula: tipo, SQL, error y columnas que no están en el diccionario. */
export interface CalculadoVisual {
    c: CampoCalculado;
    tipo: TipoCampo | null;
    sql: string | null;
    error: ErrorFormula | null;
    /** Columnas de la fórmula que no existen en su tabla (con su posición, para marcarlas). */
    desconocidas: { texto: string; desde: number; hasta: number }[];
}

export function analizarCalculado(def: DefinicionVisualV2, tablas: TablaVisual[], c: CampoCalculado, zona: string): CalculadoVisual {
    const tipoColumna = tipoColumnaDiccionario(def, tablas);
    const tablaDe = (alias: string) => aliasesDe(def).find(a => a.alias === alias)?.tabla;
    if (!c.formula.trim()) return { c, tipo: null, sql: null, error: { mensaje: 'Escribí la fórmula.', desde: 0, hasta: 0 }, desconocidas: [] };
    const r = compilarFormula(c.formula, { zona, tipoColumna, tablaDe });
    const desconocidas = r.error ? [] : columnasDeFormula(c.formula)
        .filter(x => tipoColumna(x.alias, x.campo) === undefined && tablas.some(t => t.nombreTabla === tablaDe(x.alias)))
        .map(x => ({ texto: `${x.alias}.${x.campo}`, desde: x.desde, hasta: x.hasta }));
    return { c, tipo: r.resultado?.tipo ?? null, sql: r.resultado?.sql ?? null, error: r.error, desconocidas };
}

export function calculadosVisuales(def: DefinicionVisualV2, tablas: TablaVisual[], zona: string): CalculadoVisual[] {
    return def.calculados.map(c => analizarCalculado(def, tablas, c, zona));
}
