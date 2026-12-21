/** Tipos y ayudas del constructor visual. */
import { aliasesDe, tipoCampo, type DefinicionVisualV2, type RefCampo, type TipoCampo } from '@/lib/datos/compilador';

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
    | { tipo: 'union' | 'columna' | 'regla' | 'grupo' | 'medida' | 'dimension' | 'orden'; id: string }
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
