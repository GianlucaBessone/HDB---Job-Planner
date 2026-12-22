/**
 * Ayudantes de servidor del control horario: columnas que se leen de cada tabla (con o sin las migraciones
 * nuevas aplicadas), conversión a los tipos de la vista y detección de tablas o columnas que faltan.
 * Los usan /api/control-horario y /api/control-horario/dia.
 */
import {
    esNovedadTipo,
    type AjusteDia,
    type LlegadaTardeDia,
    type NovedadDia,
    type TramoHorario,
} from '@/lib/controlHorario';

/** Falta una tabla (código desplegado antes que la migración). */
export function faltaTabla(err: any): boolean {
    return err?.code === 'P2021' || /relation .* does not exist|table .* does not exist/i.test(err?.message || '');
}

/** Falta una columna (código desplegado antes que la migración). */
export function faltaColumna(err: any): boolean {
    return err?.code === 'P2022' || /column .* does not exist/i.test(err?.message || '');
}

export const SIN_MIGRACION =
    'Falta aplicar la migración del control horario en la base (prisma/sql/20261222_control_horario_novedades): ' +
    'hasta entonces se puede consultar e imprimir, pero no guardar controles.';

/**
 * Columnas del ajuste. `completo`: con tramos y horas extra. `base`: sin las columnas que agregan las migraciones
 * 20261217_ajuste_tramos y 20261222_control_horario_novedades.
 */
export const ajusteSelect = (completo: boolean) => ({
    id: true, operatorId: true, fecha: true, horaIngreso: true, horaEgreso: true, horas: true,
    observacion: true, ajustadoPorId: true, ajustadoPorNombre: true, createdAt: true, updatedAt: true,
    ...(completo ? { tramos: true, horasExtra: true } : {}),
});

/** Lee los tramos guardados (JSON) y descarta lo que no tenga forma de tramo. */
export function leerTramos(v: unknown): TramoHorario[] | null {
    if (!Array.isArray(v)) return null;
    const t = v.filter((x): x is TramoHorario => !!x && typeof x.ingreso === 'string' && typeof x.egreso === 'string');
    return t.length > 1 ? t.map(x => ({ ingreso: x.ingreso, egreso: x.egreso })) : null;
}

export function comoAjuste(a: {
    horaIngreso: string;
    horaEgreso: string;
    horas: number;
    tramos?: unknown;
    horasExtra?: number | null;
    observacion: string | null;
    ajustadoPorNombre: string | null;
    updatedAt: Date;
}): AjusteDia {
    return {
        horaIngreso: a.horaIngreso,
        horaEgreso: a.horaEgreso,
        horas: a.horas,
        tramos: leerTramos(a.tramos),
        horasExtra: typeof a.horasExtra === 'number' ? a.horasExtra : null,
        observacion: a.observacion,
        ajustadoPorNombre: a.ajustadoPorNombre,
        updatedAt: a.updatedAt.toISOString(),
    };
}

export function comoNovedad(n: { tipo: string; horasPagables: number; observacion: string | null; marcadoPorNombre: string | null; updatedAt: Date }): NovedadDia | null {
    if (!esNovedadTipo(n.tipo)) return null;
    return {
        tipo: n.tipo,
        horasPagables: n.horasPagables,
        observacion: n.observacion,
        marcadoPorNombre: n.marcadoPorNombre,
        updatedAt: n.updatedAt.toISOString(),
    };
}

export function comoLlegadaTarde(l: { horaEsperada: string; horaLlegada: string; minutos: number; observacion: string | null; marcadoPorNombre: string | null; updatedAt: Date }): LlegadaTardeDia {
    return {
        horaEsperada: l.horaEsperada,
        horaLlegada: l.horaLlegada,
        minutos: l.minutos,
        observacion: l.observacion,
        marcadoPorNombre: l.marcadoPorNombre,
        updatedAt: l.updatedAt.toISOString(),
    };
}
