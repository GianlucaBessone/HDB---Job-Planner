/**
 * A qué horas tiene que llamar cron-job.org al cron de datasets.
 *
 * Cada llamado enciende la base, que recién se suspende tras 5 minutos sin uso, y el plan de Neon tiene un cupo
 * mensual de cómputo. Por eso se llama solo a las horas en que hay algo programado (todos los días, a esas horas) y
 * no a intervalos fijos. Funciones puras; quien las aplica es `disparador.ts`.
 */
import { horasLocales, programacionDeDataset } from './programacion';
import { instanteLocal, partesLocales, zonaValida } from './zonaHoraria';

/** Apenas pasada la hora en punto, cuando vencen casi todas las programaciones. */
export const MINUTO_LLAMADO = 2;

/**
 * Sin nada programado queda un llamado por día (07:02 en Argentina): si no se pudo actualizar el horario al guardar
 * un dataset, ese llamado lo corrige.
 */
export const HORA_UTC_SIN_PROGRAMACIONES = 10;

export interface DatasetProgramado {
    programacion: unknown;
    zonaHoraria: string | null;
}

/**
 * Horas UTC (ordenadas) en que hay que llamar. Una programación con minutos (09:30) se toma en el llamado de la hora
 * siguiente. Con horario de verano se incluyen las dos horas UTC que le corresponden en el año.
 */
export function horasUtcDeLlamado(datasets: DatasetProgramado[], ahora: Date = new Date()): number[] {
    const horas = new Set<number>();
    for (const ds of datasets) {
        const p = programacionDeDataset(ds);
        if (!p) continue;
        const zona = zonaValida(ds.zonaHoraria);
        const { anio, mes } = partesLocales(ahora, zona);
        for (const hora of horasLocales(p)) {
            for (let i = 0; i < 12; i++) {
                const m = mes - 1 + i;
                const t = instanteLocal({ anio: anio + Math.floor(m / 12), mes: (m % 12) + 1, dia: 15 }, hora, zona);
                horas.add((t.getUTCHours() + (t.getUTCMinutes() > MINUTO_LLAMADO ? 1 : 0)) % 24);
            }
        }
    }
    if (horas.size === 0) horas.add(HORA_UTC_SIN_PROGRAMACIONES);
    return Array.from(horas).sort((a, b) => a - b);
}

/** Agrega la hora siguiente, para retomar pronto lo que no entró en el tiempo de un llamado. */
export function conHoraSiguiente(horas: number[], ahora: Date = new Date()): number[] {
    const siguiente = (ahora.getUTCHours() + 1) % 24;
    return horas.includes(siguiente) ? horas : [...horas, siguiente].sort((a, b) => a - b);
}
