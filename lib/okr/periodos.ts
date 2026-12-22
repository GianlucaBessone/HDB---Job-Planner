/**
 * Períodos de medición de un indicador según su frecuencia (diario, semanal, mensual, trimestral, semestral, anual),
 * en fechas de calendario de la zona horaria de la empresa. Lógica pura, sin Prisma: la usan la API y la pantalla.
 *
 * Mientras los registros no guarden su período (fase 6), el período de un registro sale de su fecha: una fecha
 * cargada sin hora (medianoche UTC, lo que guarda un `<input type="date">`) se toma tal cual; una con hora, en la
 * zona horaria.
 */
import { formatoISO, partesLocales, sumarDias, ultimoDiaDelMes, type FechaCalendario } from '@/lib/datos/zonaHoraria';

export const FRECUENCIAS = ['Diario', 'Semanal', 'Mensual', 'Trimestral', 'Semestral', 'Anual'] as const;
export type Frecuencia = (typeof FRECUENCIAS)[number];

export interface Periodo {
    /** "2026-11-01" */
    inicio: string;
    /** "2026-11-30" */
    fin: string;
    /** "noviembre 2026", "T4 2026", "semana del 14/12"… */
    etiqueta: string;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dd = (n: number) => String(n).padStart(2, '0');

/** La frecuencia guardada ("Mensual", "mensual", "Diaria"…) o null si no es una conocida. */
export function frecuenciaValida(valor: string | null | undefined): Frecuencia | null {
    const v = (valor ?? '').trim().toLowerCase();
    if (!v) return null;
    if (v === 'diaria') return 'Diario';
    return FRECUENCIAS.find(f => f.toLowerCase() === v) ?? null;
}

/** El período de la frecuencia que contiene la fecha. */
export function periodoDe(frecuencia: Frecuencia, fecha: FechaCalendario): Periodo {
    const { anio, mes, dia } = fecha;
    switch (frecuencia) {
        case 'Diario':
            return { inicio: formatoISO(fecha), fin: formatoISO(fecha), etiqueta: `${dd(dia)}/${dd(mes)}/${anio}` };
        case 'Semanal': {
            // Semanas de lunes a domingo.
            const diaSemana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(); // 0 = domingo
            const lunes = sumarDias(fecha, -((diaSemana + 6) % 7));
            return { inicio: formatoISO(lunes), fin: formatoISO(sumarDias(lunes, 6)), etiqueta: `semana del ${dd(lunes.dia)}/${dd(lunes.mes)}` };
        }
        case 'Mensual':
            return { inicio: formatoISO({ anio, mes, dia: 1 }), fin: formatoISO({ anio, mes, dia: ultimoDiaDelMes(anio, mes) }), etiqueta: `${MESES[mes - 1]} ${anio}` };
        case 'Trimestral': {
            const t = Math.ceil(mes / 3);
            const ultimo = t * 3;
            return { inicio: formatoISO({ anio, mes: ultimo - 2, dia: 1 }), fin: formatoISO({ anio, mes: ultimo, dia: ultimoDiaDelMes(anio, ultimo) }), etiqueta: `T${t} ${anio}` };
        }
        case 'Semestral': {
            const s = mes <= 6 ? 1 : 2;
            const ultimo = s * 6;
            return { inicio: formatoISO({ anio, mes: ultimo - 5, dia: 1 }), fin: formatoISO({ anio, mes: ultimo, dia: ultimoDiaDelMes(anio, ultimo) }), etiqueta: `S${s} ${anio}` };
        }
        case 'Anual':
            return { inicio: `${anio}-01-01`, fin: `${anio}-12-31`, etiqueta: String(anio) };
    }
}

const desdeISO = (iso: string): FechaCalendario => {
    const [anio, mes, dia] = iso.split('-').map(Number);
    return { anio, mes, dia };
};

/** El período inmediatamente anterior. */
export function periodoAnterior(frecuencia: Frecuencia, periodo: Periodo): Periodo {
    return periodoDe(frecuencia, sumarDias(desdeISO(periodo.inicio), -1));
}

/** El último período que ya terminó a la fecha dada (para un mensual, el 22/12 es noviembre). */
export function ultimoPeriodoCerrado(frecuencia: Frecuencia, hoy: FechaCalendario): Periodo {
    return periodoAnterior(frecuencia, periodoDe(frecuencia, hoy));
}

/** La fecha de calendario de un registro (ver el encabezado). */
export function fechaDeRegistro(instante: Date, zona: string): FechaCalendario {
    const medianocheUTC = instante.getUTCHours() === 0 && instante.getUTCMinutes() === 0 && instante.getUTCSeconds() === 0 && instante.getUTCMilliseconds() === 0;
    if (medianocheUTC) return { anio: instante.getUTCFullYear(), mes: instante.getUTCMonth() + 1, dia: instante.getUTCDate() };
    const p = partesLocales(instante, zona);
    return { anio: p.anio, mes: p.mes, dia: p.dia };
}

/**
 * El período cerrado que le falta registrar a un indicador, o null si está al día.
 * - `ultimoRegistro`: fecha del registro más reciente (null si nunca se registró).
 * - `desde`: desde cuándo se mide (alta del indicador, o inicio de la vigencia del objetivo si es posterior): un
 *   período que terminó antes no se le pide.
 * Un registro con fecha dentro o después del último período cerrado lo da por registrado: lo habitual es cargar el
 * valor de noviembre a principios de diciembre.
 */
export function registroPendiente(opciones: {
    frecuencia: string | null | undefined;
    ultimoRegistro: Date | null;
    desde: Date | null;
    hoy: Date;
    zona: string;
}): Periodo | null {
    const f = frecuenciaValida(opciones.frecuencia);
    if (!f) return null;
    const hoy = partesLocales(opciones.hoy, opciones.zona);
    const periodo = ultimoPeriodoCerrado(f, { anio: hoy.anio, mes: hoy.mes, dia: hoy.dia });
    if (opciones.desde && formatoISO(fechaDeRegistro(opciones.desde, opciones.zona)) > periodo.fin) return null;
    if (opciones.ultimoRegistro && formatoISO(fechaDeRegistro(opciones.ultimoRegistro, opciones.zona)) >= periodo.inicio) return null;
    return periodo;
}
