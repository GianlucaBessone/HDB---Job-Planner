/**
 * Períodos de medición de un indicador según su frecuencia (diario, semanal, mensual, trimestral, semestral, anual),
 * en fechas de calendario de la zona horaria de la empresa. Lógica pura, sin Prisma: la usan la API y la pantalla.
 *
 * Cada registro de un indicador guarda la clave de su período (`KpiHistorico.periodo`, desde la fase 6):
 *   Diario "2026-11-18" · Semanal "2026-W47" (semana ISO, de lunes a domingo) · Mensual "2026-11"
 *   Trimestral "2026-T4" · Semestral "2026-S2" · Anual "2026"
 * Un registro sin período (anterior a la migración) lo toma de su fecha: una fecha cargada sin hora (medianoche UTC,
 * lo que guarda un `<input type="date">`) se toma tal cual; una con hora, en la zona horaria.
 */
import { formatoISO, partesLocales, sumarDias, ultimoDiaDelMes, type FechaCalendario } from '@/lib/datos/zonaHoraria';

export const FRECUENCIAS = ['Diario', 'Semanal', 'Mensual', 'Trimestral', 'Semestral', 'Anual'] as const;
export type Frecuencia = (typeof FRECUENCIAS)[number];

/** Frecuencia que se usa si un indicador no tiene una conocida (la migración las dejó en "Mensual"). */
export const FRECUENCIA_PREDETERMINADA: Frecuencia = 'Mensual';

export interface Periodo {
    /** "2026-11" (ver el encabezado) */
    clave: string;
    /** "2026-11-01" */
    inicio: string;
    /** "2026-11-30" */
    fin: string;
    /** "noviembre 2026", "T4 2026", "semana del 14/12"… */
    etiqueta: string;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dd = (n: number) => String(n).padStart(2, '0');

/** La frecuencia guardada ("Mensual", "mensual", "Diaria"…) o null si no es una conocida. */
export function frecuenciaValida(valor: string | null | undefined): Frecuencia | null {
    const v = (valor ?? '').trim().toLowerCase();
    if (!v) return null;
    if (v === 'diaria') return 'Diario';
    return FRECUENCIAS.find(f => f.toLowerCase() === v) ?? null;
}

/** La frecuencia guardada, o la predeterminada si no hay una conocida. */
export function frecuenciaEfectiva(valor: string | null | undefined): Frecuencia {
    return frecuenciaValida(valor) ?? FRECUENCIA_PREDETERMINADA;
}

const desdeISO = (iso: string): FechaCalendario => {
    const [anio, mes, dia] = iso.split('-').map(Number);
    return { anio, mes, dia };
};

const diaSemanaISO = (f: FechaCalendario) => ((new Date(Date.UTC(f.anio, f.mes - 1, f.dia)).getUTCDay() + 6) % 7) + 1; // 1 = lunes

/** Año y número de la semana ISO (la semana es del año en que cae su jueves). */
function semanaISO(fecha: FechaCalendario): { anio: number; semana: number; lunes: FechaCalendario } {
    const lunes = sumarDias(fecha, 1 - diaSemanaISO(fecha));
    const jueves = sumarDias(lunes, 3);
    const diaDelAnio = Math.round((Date.UTC(jueves.anio, jueves.mes - 1, jueves.dia) - Date.UTC(jueves.anio, 0, 1)) / 86400000) + 1;
    return { anio: jueves.anio, semana: Math.floor((diaDelAnio - 1) / 7) + 1, lunes };
}

/** El período de la frecuencia que contiene la fecha. */
export function periodoDe(frecuencia: Frecuencia, fecha: FechaCalendario): Periodo {
    const { anio, mes, dia } = fecha;
    switch (frecuencia) {
        case 'Diario':
            return { clave: formatoISO(fecha), inicio: formatoISO(fecha), fin: formatoISO(fecha), etiqueta: `${dd(dia)}/${dd(mes)}/${anio}` };
        case 'Semanal': {
            const s = semanaISO(fecha);
            return {
                clave: `${s.anio}-W${dd(s.semana)}`,
                inicio: formatoISO(s.lunes),
                fin: formatoISO(sumarDias(s.lunes, 6)),
                etiqueta: `semana del ${dd(s.lunes.dia)}/${dd(s.lunes.mes)}`,
            };
        }
        case 'Mensual':
            return {
                clave: `${anio}-${dd(mes)}`,
                inicio: formatoISO({ anio, mes, dia: 1 }),
                fin: formatoISO({ anio, mes, dia: ultimoDiaDelMes(anio, mes) }),
                etiqueta: `${MESES[mes - 1]} ${anio}`,
            };
        case 'Trimestral': {
            const t = Math.ceil(mes / 3);
            const ultimo = t * 3;
            return {
                clave: `${anio}-T${t}`,
                inicio: formatoISO({ anio, mes: ultimo - 2, dia: 1 }),
                fin: formatoISO({ anio, mes: ultimo, dia: ultimoDiaDelMes(anio, ultimo) }),
                etiqueta: `T${t} ${anio}`,
            };
        }
        case 'Semestral': {
            const s = mes <= 6 ? 1 : 2;
            const ultimo = s * 6;
            return {
                clave: `${anio}-S${s}`,
                inicio: formatoISO({ anio, mes: ultimo - 5, dia: 1 }),
                fin: formatoISO({ anio, mes: ultimo, dia: ultimoDiaDelMes(anio, ultimo) }),
                etiqueta: `S${s} ${anio}`,
            };
        }
        case 'Anual':
            return { clave: String(anio), inicio: `${anio}-01-01`, fin: `${anio}-12-31`, etiqueta: String(anio) };
    }
}

/** El período de una clave ("2026-11"), o null si la clave no es de esa frecuencia o no es válida. */
export function periodoDeClave(frecuencia: Frecuencia, clave: string | null | undefined): Periodo | null {
    const c = (clave ?? '').trim();
    let m: RegExpMatchArray | null;
    let p: Periodo | null = null;
    switch (frecuencia) {
        case 'Diario':
            if ((m = c.match(/^(\d{4})-(\d{2})-(\d{2})$/))) {
                const f = { anio: +m[1], mes: +m[2], dia: +m[3] };
                if (f.mes >= 1 && f.mes <= 12 && f.dia >= 1 && f.dia <= ultimoDiaDelMes(f.anio, f.mes)) p = periodoDe('Diario', f);
            }
            break;
        case 'Semanal':
            if ((m = c.match(/^(\d{4})-W(\d{2})$/))) {
                const anio = +m[1];
                const semana = +m[2];
                const primera = semanaISO({ anio, mes: 1, dia: 4 }).lunes; // el 4 de enero siempre está en la semana 1
                if (semana >= 1 && semana <= 53) p = periodoDe('Semanal', sumarDias(primera, (semana - 1) * 7));
            }
            break;
        case 'Mensual':
            if ((m = c.match(/^(\d{4})-(\d{2})$/)) && +m[2] >= 1 && +m[2] <= 12) p = periodoDe('Mensual', { anio: +m[1], mes: +m[2], dia: 1 });
            break;
        case 'Trimestral':
            if ((m = c.match(/^(\d{4})-T([1-4])$/))) p = periodoDe('Trimestral', { anio: +m[1], mes: +m[2] * 3, dia: 1 });
            break;
        case 'Semestral':
            if ((m = c.match(/^(\d{4})-S([12])$/))) p = periodoDe('Semestral', { anio: +m[1], mes: +m[2] * 6, dia: 1 });
            break;
        case 'Anual':
            if ((m = c.match(/^(\d{4})$/))) p = periodoDe('Anual', { anio: +m[1], mes: 1, dia: 1 });
            break;
    }
    // Una semana 53 que no existe cae en la semana 1 del año siguiente: no es la clave pedida.
    return p && p.clave === c ? p : null;
}

/** El período inmediatamente anterior. */
export function periodoAnterior(frecuencia: Frecuencia, periodo: Periodo): Periodo {
    return periodoDe(frecuencia, sumarDias(desdeISO(periodo.inicio), -1));
}

/** El último período que ya terminó a la fecha dada (para un mensual, el 22/12 es noviembre). */
export function ultimoPeriodoCerrado(frecuencia: Frecuencia, hoy: FechaCalendario): Periodo {
    return periodoAnterior(frecuencia, periodoDe(frecuencia, hoy));
}

/** El período en curso a un instante, en la zona. */
export function periodoActual(frecuencia: Frecuencia, instante: Date, zona: string): Periodo {
    const p = partesLocales(instante, zona);
    return periodoDe(frecuencia, { anio: p.anio, mes: p.mes, dia: p.dia });
}

/** Etiqueta corta para celdas ("nov 2026", "T4 2026", "sem. 21/12", "18/11/2026"). */
export function etiquetaCorta(frecuencia: Frecuencia, periodo: Periodo): string {
    if (frecuencia === 'Mensual') {
        const [a, m] = periodo.clave.split('-');
        return `${MESES_CORTOS[+m - 1]} ${a}`;
    }
    if (frecuencia === 'Semanal') return periodo.etiqueta.replace('semana del', 'sem.');
    return periodo.etiqueta;
}

/** La fecha de calendario de un registro (ver el encabezado). */
export function fechaDeRegistro(instante: Date, zona: string): FechaCalendario {
    const medianocheUTC = instante.getUTCHours() === 0 && instante.getUTCMinutes() === 0 && instante.getUTCSeconds() === 0 && instante.getUTCMilliseconds() === 0;
    if (medianocheUTC) return { anio: instante.getUTCFullYear(), mes: instante.getUTCMonth() + 1, dia: instante.getUTCDate() };
    const p = partesLocales(instante, zona);
    return { anio: p.anio, mes: p.mes, dia: p.dia };
}

/** La clave del período de un registro: la guardada o, si no tiene, la de su fecha. */
export function claveDeRegistro(frecuencia: Frecuencia, registro: { periodo?: string | null; fechaMedicion: Date }, zona: string): string {
    return registro.periodo || periodoDe(frecuencia, fechaDeRegistro(registro.fechaMedicion, zona)).clave;
}

/**
 * Los períodos cerrados sin registro vigente, del más reciente al más viejo, a partir de `desde` (alta del indicador
 * o inicio de la vigencia del objetivo: un período que terminó antes no se le pide). Mira como mucho `maximo`
 * períodos hacia atrás.
 */
export function periodosFaltantes(opciones: {
    frecuencia: string | null | undefined;
    /** Claves de los períodos con registro vigente. */
    registrados: Iterable<string>;
    desde: Date | null;
    hoy: Date;
    zona: string;
    maximo?: number;
}): Periodo[] {
    const f = frecuenciaEfectiva(opciones.frecuencia);
    const hoy = partesLocales(opciones.hoy, opciones.zona);
    const desde = opciones.desde ? formatoISO(fechaDeRegistro(opciones.desde, opciones.zona)) : null;
    const registrados = new Set(Array.from(opciones.registrados));
    const faltan: Periodo[] = [];
    let p = ultimoPeriodoCerrado(f, { anio: hoy.anio, mes: hoy.mes, dia: hoy.dia });
    for (let i = 0; i < (opciones.maximo ?? 24); i++) {
        if (desde && desde > p.fin) break;
        if (!registrados.has(p.clave)) faltan.push(p);
        p = periodoAnterior(f, p);
    }
    return faltan;
}

/**
 * El último período cerrado, si no tiene registro vigente (lo que se le pide registrar hoy), o null si está al día.
 * Ver `periodosFaltantes`.
 */
export function registroPendiente(opciones: {
    frecuencia: string | null | undefined;
    registrados: Iterable<string>;
    desde: Date | null;
    hoy: Date;
    zona: string;
}): Periodo | null {
    const f = frecuenciaEfectiva(opciones.frecuencia);
    const hoy = partesLocales(opciones.hoy, opciones.zona);
    const ultimo = ultimoPeriodoCerrado(f, { anio: hoy.anio, mes: hoy.mes, dia: hoy.dia });
    const faltan = periodosFaltantes({ ...opciones, maximo: 1 });
    return faltan[0]?.clave === ultimo.clave ? ultimo : null;
}

/**
 * Para un indicador automático: el último período cerrado si no se actualizó desde que empezó (la fecha de la última
 * actualización es anterior a su inicio), o null si está al día. El valor de noviembre calculado a principios de
 * diciembre cuenta.
 */
export function actualizacionPendiente(opciones: {
    frecuencia: string | null | undefined;
    ultimaActualizacion: Date | null;
    desde: Date | null;
    hoy: Date;
    zona: string;
}): Periodo | null {
    const f = frecuenciaEfectiva(opciones.frecuencia);
    const hoy = partesLocales(opciones.hoy, opciones.zona);
    const periodo = ultimoPeriodoCerrado(f, { anio: hoy.anio, mes: hoy.mes, dia: hoy.dia });
    if (opciones.desde && formatoISO(fechaDeRegistro(opciones.desde, opciones.zona)) > periodo.fin) return null;
    if (opciones.ultimaActualizacion && formatoISO(fechaDeRegistro(opciones.ultimaActualizacion, opciones.zona)) >= periodo.inicio) return null;
    return periodo;
}

/**
 * Los períodos que se ofrecen al registrar: el actual y los `cantidad` anteriores, del más reciente al más viejo.
 * No se registra un período futuro.
 */
export function periodosParaRegistrar(frecuencia: Frecuencia, hoy: Date, zona: string, cantidad = 12): Periodo[] {
    const lista: Periodo[] = [];
    let p = periodoActual(frecuencia, hoy, zona);
    for (let i = 0; i <= cantidad; i++) {
        lista.push(p);
        p = periodoAnterior(frecuencia, p);
    }
    return lista;
}

/** Si la clave es de un período que todavía no empezó (no se puede registrar). */
export function esPeriodoFuturo(frecuencia: Frecuencia, periodo: Periodo, hoy: Date, zona: string): boolean {
    return periodo.inicio > periodoActual(frecuencia, hoy, zona).inicio;
}
