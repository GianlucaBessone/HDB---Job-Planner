/**
 * Próxima ejecución de un dataset programado.
 *
 * Frecuencias actuales del modelo `Dataset.frecuencia`:
 * - "Cada hora": al comienzo de la hora siguiente.
 * - "Diario": todos los días a `horaEjecucion`.
 * - "Semanal": los domingos a `horaEjecucion`.
 * - "Mensual": el día 1 de cada mes a `horaEjecucion`.
 *
 * La hora se interpreta en la zona horaria del dataset y el resultado es
 * siempre posterior a `desde`, para que el cron no vuelva a ejecutar el
 * mismo dataset en la llamada siguiente.
 */
import {
    type FechaCalendario,
    horaValida,
    instanteLocal,
    partesLocales,
    sumarDias,
    zonaValida,
} from './zonaHoraria';

export const FRECUENCIAS = ['Cada hora', 'Diario', 'Semanal', 'Mensual'] as const;

const UNA_HORA = 60 * 60 * 1000;

export function calcularProximaEjecucion(
    frecuencia: string | null | undefined,
    horaEjecucion?: string | null,
    zonaHoraria?: string | null,
    desde: Date = new Date()
): Date {
    const zona = zonaValida(zonaHoraria);
    const local = partesLocales(desde, zona);
    const hoy: FechaCalendario = { anio: local.anio, mes: local.mes, dia: local.dia };
    // Sin hora configurada se conserva el comportamiento anterior: la hora actual.
    const hora = horaValida(horaEjecucion)
        ? horaEjecucion!.trim()
        : `${String(local.hora).padStart(2, '0')}:${String(local.minuto).padStart(2, '0')}`;

    if (frecuencia === 'Cada hora') {
        const siguiente = Math.floor(desde.getTime() / UNA_HORA) * UNA_HORA + UNA_HORA;
        return new Date(siguiente);
    }

    if (frecuencia === 'Semanal') {
        // Domingo (0) de esta semana o de la siguiente.
        const diasHastaDomingo = (7 - local.diaSemana) % 7;
        let candidato = instanteLocal(sumarDias(hoy, diasHastaDomingo), hora, zona);
        if (candidato <= desde) candidato = instanteLocal(sumarDias(hoy, diasHastaDomingo + 7), hora, zona);
        return candidato;
    }

    if (frecuencia === 'Mensual') {
        let candidato = instanteLocal({ anio: hoy.anio, mes: hoy.mes, dia: 1 }, hora, zona);
        if (candidato <= desde) {
            const anio = hoy.mes === 12 ? hoy.anio + 1 : hoy.anio;
            const mes = hoy.mes === 12 ? 1 : hoy.mes + 1;
            candidato = instanteLocal({ anio, mes, dia: 1 }, hora, zona);
        }
        return candidato;
    }

    // "Diario" y cualquier valor desconocido.
    let candidato = instanteLocal(hoy, hora, zona);
    if (candidato <= desde) candidato = instanteLocal(sumarDias(hoy, 1), hora, zona);
    return candidato;
}

/** Programación en palabras, para el listado: "Todos los días 09:00", "Domingos 06:00", "Manual". */
export function describirProgramacion(ds: {
    tipoEjecucion?: string | null;
    frecuencia?: string | null;
    horaEjecucion?: string | null;
}): string {
    if (ds.tipoEjecucion !== 'Programada' || !ds.frecuencia) return 'Manual';
    const hora = horaValida(ds.horaEjecucion) ? ` ${ds.horaEjecucion!.trim()}` : '';
    switch (ds.frecuencia) {
        case 'Cada hora': return 'Cada hora';
        case 'Semanal': return `Domingos${hora}`;
        case 'Mensual': return `Día 1 de cada mes${hora}`;
        case 'Diario': return `Todos los días${hora}`;
        default: return `${ds.frecuencia}${hora}`;
    }
}
