/**
 * Fechas de calendario en la zona horaria de un dataset.
 *
 * El servidor corre en UTC: "hoy", "inicio de mes" o "las 06:00" tienen que
 * calcularse en la zona del dataset y después convertirse a un instante.
 */
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export const ZONA_HORARIA_PREDETERMINADA = 'America/Argentina/Buenos_Aires';

export interface FechaCalendario {
    anio: number;
    mes: number; // 1-12
    dia: number; // 1-31
}

export function zonaValida(zona: string | null | undefined): string {
    if (!zona) return ZONA_HORARIA_PREDETERMINADA;
    try {
        new Intl.DateTimeFormat('es-AR', { timeZone: zona });
        return zona;
    } catch {
        return ZONA_HORARIA_PREDETERMINADA;
    }
}

/** Día, hora y día de la semana (0 = domingo) de un instante en la zona dada. */
export function partesLocales(instante: Date, zona: string): FechaCalendario & { hora: number; minuto: number; diaSemana: number } {
    const [anio, mes, dia, hora, minuto, iso] = formatInTimeZone(instante, zona, 'yyyy MM dd HH mm i').split(' ').map(Number);
    return { anio, mes, dia, hora, minuto, diaSemana: iso % 7 };
}

export function sumarDias(fecha: FechaCalendario, dias: number): FechaCalendario {
    const d = new Date(Date.UTC(fecha.anio, fecha.mes - 1, fecha.dia + dias));
    return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
}

export function ultimoDiaDelMes(anio: number, mes: number): number {
    return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

export function formatoISO(fecha: FechaCalendario): string {
    return `${fecha.anio}-${String(fecha.mes).padStart(2, '0')}-${String(fecha.dia).padStart(2, '0')}`;
}

/** Instante en que un reloj de la zona marca esa fecha y hora ("HH:mm"). */
export function instanteLocal(fecha: FechaCalendario, hora: string, zona: string): Date {
    const [h, m] = parsearHora(hora);
    return fromZonedTime(`${formatoISO(fecha)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`, zona);
}

export function parsearHora(hora: string | null | undefined): [number, number] {
    const m = /^(\d{1,2}):(\d{2})$/.exec((hora ?? '').trim());
    if (!m) return [0, 0];
    const h = Math.min(23, Number(m[1]));
    const min = Math.min(59, Number(m[2]));
    return [h, min];
}

export function horaValida(hora: string | null | undefined): boolean {
    return /^([01]?\d|2[0-3]):[0-5]\d$/.test((hora ?? '').trim());
}
