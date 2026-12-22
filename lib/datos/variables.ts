/**
 * Variables `{{NOMBRE}}` de las consultas de datasets.
 *
 * Las fechas se calculan en la zona horaria del dataset: a las 22:00 de
 * Argentina, {{FECHA_ACTUAL}} es ese día y no el siguiente (el servidor corre en UTC).
 */
import {
    type FechaCalendario,
    formatoISO,
    partesLocales,
    sumarDias,
    ultimoDiaDelMes,
    zonaValida,
} from './zonaHoraria';

export interface VariableDefinicion {
    nombre: string;
    tipo: 'sistema' | 'personalizada';
    valorDefecto?: string;
}

export interface OpcionesVariables {
    zonaHoraria?: string | null;
    /** Momento de referencia; por defecto, ahora. */
    ahora?: Date;
    /**
     * Período que se calcula (fechas AAAA-MM-DD): lo pasa un indicador automático al ejecutar el dataset. Sin él,
     * {{INICIO_PERIODO}} y {{FIN_PERIODO}} son el mes en curso.
     */
    periodo?: { inicio: string; fin: string } | null;
}

/** Variables del período que calcula un indicador. */
export const VARIABLES_PERIODO = ['INICIO_PERIODO', 'FIN_PERIODO'] as const;

/** Si la consulta usa {{INICIO_PERIODO}} o {{FIN_PERIODO}} (puede calcular cualquier período, no solo el de hoy). */
export function usaVariablesDePeriodo(sql: string | null | undefined): boolean {
    return /\{\{\s*(INICIO|FIN)_PERIODO\s*\}\}/i.test(sql ?? '');
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Variables de fecha (se reemplazan por un texto entre comillas: '2026-12-18'). */
export function variablesDeFecha(opciones: OpcionesVariables = {}): Record<string, string> {
    const zona = zonaValida(opciones.zonaHoraria);
    const { anio, mes, dia } = partesLocales(opciones.ahora ?? new Date(), zona);
    const hoy: FechaCalendario = { anio, mes, dia };
    const inicioAnio = `${anio}-01-01`;
    const finAnio = `${anio}-12-31`;
    const inicioMes = formatoISO({ anio, mes, dia: 1 });
    const finMes = formatoISO({ anio, mes, dia: ultimoDiaDelMes(anio, mes) });
    const periodo = opciones.periodo && FECHA_ISO.test(opciones.periodo.inicio) && FECHA_ISO.test(opciones.periodo.fin) ? opciones.periodo : null;
    return {
        FECHA_ACTUAL: formatoISO(hoy),
        INICIO_MES: inicioMes,
        FIN_MES: finMes,
        AYER: formatoISO(sumarDias(hoy, -1)),
        HACE_7_DIAS: formatoISO(sumarDias(hoy, -7)),
        HACE_30_DIAS: formatoISO(sumarDias(hoy, -30)),
        'INICIO_AÑO': inicioAnio,
        INICIO_ANIO: inicioAnio,
        'FIN_AÑO': finAnio,
        FIN_ANIO: finAnio,
        INICIO_PERIODO: periodo?.inicio ?? inicioMes,
        FIN_PERIODO: periodo?.fin ?? finMes,
    };
}

/** Variables numéricas (se reemplazan sin comillas). */
export function variablesNumericas(opciones: OpcionesVariables = {}): Record<string, string> {
    const zona = zonaValida(opciones.zonaHoraria);
    const { anio, mes, dia } = partesLocales(opciones.ahora ?? new Date(), zona);
    return {
        MES_ACTUAL: String(mes),
        'AÑO_ACTUAL': String(anio),
        ANIO_ACTUAL: String(anio),
        DIA_ACTUAL: String(dia),
    };
}

const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function resolverVariables(
    sql: string,
    variables?: VariableDefinicion[] | null,
    opciones: OpcionesVariables = {}
): string {
    let resultado = sql;

    // Fechas: con o sin comillas alrededor, quedan siempre como un único texto entre comillas.
    for (const [nombre, valor] of Object.entries(variablesDeFecha(opciones))) {
        resultado = resultado.replace(new RegExp(`'?\\{\\{${escaparRegex(nombre)}\\}\\}'?`, 'gi'), `'${valor}'`);
    }
    for (const [nombre, valor] of Object.entries(variablesNumericas(opciones))) {
        resultado = resultado.replace(new RegExp(`\\{\\{${escaparRegex(nombre)}\\}\\}`, 'gi'), valor);
    }

    // Personalizadas: se insertan tal cual las definió quien escribió la consulta.
    if (Array.isArray(variables)) {
        for (const v of variables) {
            if (v?.nombre && v.valorDefecto !== undefined && v.valorDefecto !== null) {
                resultado = resultado.replace(new RegExp(`\\{\\{${escaparRegex(v.nombre)}\\}\\}`, 'gi'), () => String(v.valorDefecto));
            }
        }
    }

    return resultado;
}

/**
 * Valores con que se resuelven las variables que usa una consulta (para el historial de ejecuciones).
 * Solo las que aparecen en el texto; una variable sin valor queda fuera.
 */
export function valoresDeVariables(
    sql: string,
    variables?: VariableDefinicion[] | null,
    opciones: OpcionesVariables = {}
): Record<string, string> {
    const usadas = new Set<string>();
    const patron = /\{\{([^{}]+)\}\}/g;
    let m: RegExpExecArray | null;
    while ((m = patron.exec(sql ?? '')) !== null) usadas.add(m[1].trim().toUpperCase());
    if (usadas.size === 0) return {};

    const disponibles: Record<string, string> = { ...variablesDeFecha(opciones), ...variablesNumericas(opciones) };
    if (Array.isArray(variables)) {
        for (const v of variables) {
            if (v?.nombre && v.valorDefecto !== undefined && v.valorDefecto !== null) disponibles[v.nombre] = String(v.valorDefecto);
        }
    }
    const resultado: Record<string, string> = {};
    for (const [nombre, valor] of Object.entries(disponibles)) {
        if (usadas.has(nombre.toUpperCase())) resultado[nombre] = valor;
    }
    return resultado;
}
