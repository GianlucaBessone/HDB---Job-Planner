/**
 * Indicadores automáticos (lógica pura): cómo se lleva el resultado de un dataset a un valor y qué período se calcula.
 *
 * - Agregaciones según el tipo de la columna: con números, suma, promedio, mínimo, máximo, primer o último valor y
 *   cantidad; con textos y fechas, solo cantidad y cantidad de valores distintos.
 * - Período de cálculo: el período en curso o el anterior (cerrado), según la frecuencia del indicador.
 */
import { describirProgramacion, programacionDeDataset } from '@/lib/datos/programacion';
import { usaVariablesDePeriodo } from '@/lib/datos/variables';
import { redondearValor, tipoValorValido } from './indicadores';
import { frecuenciaEfectiva, periodoActual, periodoAnterior, type Periodo } from './periodos';

/** `PRIMERO` se guarda como null (así estaban los indicadores anteriores). */
export const AGREGACIONES = ['PRIMERO', 'LAST', 'SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'COUNT_DISTINCT'] as const;
export type Agregacion = (typeof AGREGACIONES)[number];

/** Lo que se guarda en `Kpi.funcionAgregacion` (sin `PRIMERO`, que es null). */
export const FUNCIONES_GUARDADAS = ['LAST', 'SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'COUNT_DISTINCT'] as const;

export const ETIQUETA_AGREGACION: Record<Agregacion, string> = {
    PRIMERO: 'Primer valor',
    LAST: 'Último valor',
    SUM: 'Suma',
    AVG: 'Promedio',
    MIN: 'Mínimo',
    MAX: 'Máximo',
    COUNT: 'Cantidad',
    COUNT_DISTINCT: 'Cantidad distinta',
};

export const AYUDA_AGREGACION: Record<Agregacion, string> = {
    PRIMERO: 'El valor de la primera fila (sirve si el dataset devuelve una sola fila o la más reciente primero).',
    LAST: 'El valor de la última fila del resultado.',
    SUM: 'La suma de la columna en todas las filas.',
    AVG: 'El promedio de la columna en todas las filas.',
    MIN: 'El menor valor de la columna.',
    MAX: 'El mayor valor de la columna.',
    COUNT: 'Cuántas filas tienen un valor en la columna (sin columna, cuántas filas hay).',
    COUNT_DISTINCT: 'Cuántos valores distintos tiene la columna.',
};

/** Tipos de columna que guarda un dataset (`ultimoSchema`). */
export type TipoColumna = 'number' | 'string' | 'date' | 'boolean' | 'json' | 'null' | string;

export const esNumerica = (tipo: TipoColumna | null | undefined) => tipo === 'number';

/**
 * Tipo que no se puede confirmar: `json` es como quedaban las columnas numeric (promedios, sumas de decimales) antes
 * de la fase 8, hasta que el dataset se vuelve a ejecutar. Se ofrece todo y se controla al actualizar.
 */
export const tipoDudoso = (tipo: TipoColumna | null | undefined) => tipo === 'json';

/** De lo guardado a la agregación (null o vacío = primer valor). */
export function agregacionDe(valor: string | null | undefined): Agregacion | null {
    const v = (valor ?? '').trim().toUpperCase();
    if (!v) return 'PRIMERO';
    return (AGREGACIONES as readonly string[]).includes(v) ? (v as Agregacion) : null;
}

/** Lo que se guarda para una agregación. */
export const agregacionAGuardar = (a: Agregacion): (typeof FUNCIONES_GUARDADAS)[number] | null => (a === 'PRIMERO' ? null : a);

/** Cuenta filas: no necesita una columna numérica (con COUNT, ni siquiera una columna). */
export const esConteo = (a: Agregacion | null) => a === 'COUNT' || a === 'COUNT_DISTINCT';

/**
 * Las agregaciones que sirven para una columna de este tipo (sin columna: solo contar filas). Sin tipo conocido
 * (columna escrita a mano, dataset sin ejecutar) se ofrecen todas: se controla al actualizar.
 */
export function agregacionesPara(tipo: TipoColumna | null | undefined, hayColumna = true): Agregacion[] {
    if (!hayColumna) return ['COUNT'];
    if (tipo === undefined || tipo === null || esNumerica(tipo) || tipoDudoso(tipo)) return [...AGREGACIONES];
    return ['COUNT', 'COUNT_DISTINCT'];
}

/**
 * Por qué la agregación no sirve para la columna, o null. Sin tipo conocido (el dataset no se ejecutó) no se
 * controla el tipo: se controla al actualizar.
 */
export function errorDeAgregacion(agregacion: Agregacion | null, campo: string | null | undefined, tipo: TipoColumna | null | undefined): string | null {
    if (!agregacion) return 'La función no es válida.';
    const hayCampo = !!campo?.trim();
    if (!hayCampo) return agregacion === 'COUNT' ? null : 'Elegí el campo del dataset.';
    if (tipo === undefined || tipo === null || tipoDudoso(tipo)) return null;
    if (!esNumerica(tipo) && !esConteo(agregacion)) {
        return `El campo «${campo}» no es numérico: con él solo se puede contar (Cantidad o Cantidad distinta).`;
    }
    return null;
}

const numero = (v: unknown): number => {
    if (v === null || v === undefined || v === '') return NaN;
    if (typeof v === 'number') return v;
    if (typeof v === 'bigint') return Number(v);
    if (typeof v === 'boolean') return NaN;
    const n = Number(String(v).trim());
    return n;
};

export type ResultadoCalculo = { valor: number; filas: number } | { error: string; filas: number };

/** El valor del indicador a partir de las filas del resultado del dataset. */
export function calcularValor(filas: readonly Record<string, unknown>[], campo: string | null | undefined, funcion: string | null | undefined): ResultadoCalculo {
    const cantidad = filas?.length ?? 0;
    const agregacion = agregacionDe(funcion);
    if (!agregacion) return { error: `La función «${funcion}» no es válida.`, filas: cantidad };
    const columna = campo?.trim() || '';
    if (!columna && agregacion !== 'COUNT') return { error: 'Falta elegir el campo del dataset del que sale el valor.', filas: cantidad };
    if (cantidad === 0) {
        // Contar en un resultado vacío da 0; los demás no tienen de dónde sacar el valor.
        return esConteo(agregacion) ? { valor: 0, filas: 0 } : { error: 'El dataset no devolvió filas.', filas: 0 };
    }
    if (columna && !filas.some(f => Object.prototype.hasOwnProperty.call(f, columna))) {
        return { error: `El resultado del dataset no tiene la columna «${columna}».`, filas: cantidad };
    }

    if (agregacion === 'COUNT') {
        return { valor: columna ? filas.filter(f => f[columna] !== null && f[columna] !== undefined && f[columna] !== '').length : cantidad, filas: cantidad };
    }
    if (agregacion === 'COUNT_DISTINCT') {
        const distintos = new Set(filas.map(f => f[columna]).filter(v => v !== null && v !== undefined && v !== '').map(v => (typeof v === 'object' ? JSON.stringify(v) : String(v))));
        return { valor: distintos.size, filas: cantidad };
    }

    if (agregacion === 'PRIMERO' || agregacion === 'LAST') {
        const fila = agregacion === 'PRIMERO' ? filas[0] : filas[cantidad - 1];
        const v = numero(fila[columna]);
        if (!Number.isFinite(v)) return { error: `La ${agregacion === 'PRIMERO' ? 'primera' : 'última'} fila no tiene un número en «${columna}».`, filas: cantidad };
        return { valor: v, filas: cantidad };
    }

    const valores = filas.map(f => numero(f[columna])).filter(Number.isFinite);
    if (valores.length === 0) return { error: `La columna «${columna}» no tiene valores numéricos en el resultado del dataset.`, filas: cantidad };
    switch (agregacion) {
        case 'SUM': return { valor: valores.reduce((a, b) => a + b, 0), filas: cantidad };
        case 'AVG': return { valor: valores.reduce((a, b) => a + b, 0) / valores.length, filas: cantidad };
        case 'MIN': return { valor: valores.reduce((a, b) => (b < a ? b : a)), filas: cantidad };
        case 'MAX': return { valor: valores.reduce((a, b) => (b > a ? b : a)), filas: cantidad };
    }
    return { error: 'La función no es válida.', filas: cantidad };
}

/**
 * El valor como lo guarda un indicador de este tipo: un entero se redondea (un promedio de un indicador entero no
 * debería fallar por los decimales); el resto, a 4 decimales.
 */
export function valorParaTipo(valor: number, tipoValor: string | null | undefined): number {
    return tipoValorValido(tipoValor) === 'entero' ? Math.round(valor) : redondearValor(valor);
}

// ── Período de cálculo ──────────────────────────────────────────────

export const PERIODOS_CALCULO = ['anterior', 'en_curso'] as const;
export type PeriodoCalculo = (typeof PERIODOS_CALCULO)[number];

export const ETIQUETA_PERIODO_CALCULO: Record<PeriodoCalculo, string> = {
    anterior: 'El período anterior (cerrado)',
    en_curso: 'El período en curso',
};

export const AYUDA_PERIODO_CALCULO: Record<PeriodoCalculo, string> = {
    anterior: 'Lo habitual: en diciembre se calcula noviembre, ya terminado.',
    en_curso: 'Se recalcula a medida que avanza el período: el valor cambia hasta que termina.',
};

export const periodoCalculoValido = (v: string | null | undefined): PeriodoCalculo => (v === 'en_curso' ? 'en_curso' : 'anterior');

/** El período que calcula una actualización automática ahora. */
export function periodoACalcular(frecuencia: string | null | undefined, periodoCalculo: string | null | undefined, ahora: Date, zona: string): Periodo {
    const f = frecuenciaEfectiva(frecuencia);
    const actual = periodoActual(f, ahora, zona);
    return periodoCalculoValido(periodoCalculo) === 'en_curso' ? actual : periodoAnterior(f, actual);
}

// ── Estado de actualización ────────────────────────────────────────

export const ESTADOS_ACTUALIZACION = ['ok', 'error'] as const;
export type EstadoActualizacion = (typeof ESTADOS_ACTUALIZACION)[number];

// ── El dataset de origen ───────────────────────────────────────────

/** Si la consulta que se ejecuta usa las variables de período. */
export function datasetUsaPeriodo(ds: { modoConsulta: string; consultaSQL: string | null; definicionVisual: unknown }): boolean {
    if (ds.modoConsulta === 'Visual' && ds.definicionVisual) return usaVariablesDePeriodo(JSON.stringify(ds.definicionVisual));
    return usaVariablesDePeriodo(ds.consultaSQL);
}

/** Cómo y cuándo se actualiza un indicador de este dataset: después de cada ejecución programada del dataset. */
export function actualizacionDelDataset(ds: {
    tipoEjecucion: string;
    programacionActiva: boolean;
    habilitado: boolean;
    estado: string;
    eliminadoEn: Date | null;
    programacion: unknown;
    frecuencia: string | null;
    horaEjecucion: string | null;
    proximaEjecucion: Date | null;
}): { programado: boolean; texto: string; proxima: string | null } {
    const p = programacionDeDataset(ds);
    const programado = !!p && ds.tipoEjecucion === 'Programada' && ds.programacionActiva && ds.habilitado && ds.estado !== 'Inactivo' && !ds.eliminadoEn;
    if (!p || ds.tipoEjecucion !== 'Programada') return { programado: false, texto: 'Sin programación', proxima: null };
    return {
        programado,
        texto: programado ? describirProgramacion(p) : `${describirProgramacion(p)} (pausada)`,
        proxima: programado ? ds.proximaEjecucion?.toISOString() ?? null : null,
    };
}

/** Tipo de una columna del resultado de un dataset, en palabras. */
export function etiquetaTipoColumna(tipo: TipoColumna | null | undefined): string {
    switch (tipo) {
        case 'number': return 'número';
        case 'date': return 'fecha';
        case 'boolean': return 'sí/no';
        case 'string': return 'texto';
        case 'json': return 'sin confirmar';
        case 'null': return 'vacía';
        default: return tipo ? String(tipo) : 'sin tipo';
    }
}

/** La agregación que queda al cambiar de campo: la que había, si sigue siendo compatible, o la primera que lo es. */
export function agregacionParaCampo(actual: Agregacion, tipo: TipoColumna | null | undefined, hayColumna: boolean): Agregacion {
    const posibles = agregacionesPara(tipo, hayColumna);
    return posibles.includes(actual) ? actual : posibles[0];
}
