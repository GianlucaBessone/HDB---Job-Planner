/**
 * Presentación del listado de datasets (lógica pura: estado visible, duraciones, "hace cuánto", resumen).
 */
import { formatDateTimeInline } from '@/lib/formatDate';

export type ClaveEstadoDataset = 'ok' | 'error' | 'en_curso' | 'sin_ejecutar' | 'inactivo';

export interface EstadoVisible {
    clave: ClaveEstadoDataset;
    etiqueta: string;
    tono: 'success' | 'danger' | 'info' | 'neutral';
}

export const ESTADOS_DATASET: Record<ClaveEstadoDataset, EstadoVisible> = {
    ok: { clave: 'ok', etiqueta: 'Funciona', tono: 'success' },
    error: { clave: 'error', etiqueta: 'Con error', tono: 'danger' },
    en_curso: { clave: 'en_curso', etiqueta: 'En ejecución', tono: 'info' },
    sin_ejecutar: { clave: 'sin_ejecutar', etiqueta: 'Sin ejecutar', tono: 'neutral' },
    inactivo: { clave: 'inactivo', etiqueta: 'Inactivo', tono: 'neutral' },
};

export interface DatasetParaEstado {
    estado: string;
    habilitado: boolean;
    ultima?: { estado: string } | null;
}

/** Estado que ve la persona: inactivo manda; después, en ejecución, error, sin ejecutar y funciona. */
export function estadoDataset(ds: DatasetParaEstado): EstadoVisible {
    if (!ds.habilitado || ds.estado === 'Inactivo') return ESTADOS_DATASET.inactivo;
    if (ds.ultima?.estado === 'EnCurso') return ESTADOS_DATASET.en_curso;
    if (ds.estado === 'Error') return ESTADOS_DATASET.error;
    if (!ds.ultima) return ESTADOS_DATASET.sin_ejecutar;
    return ESTADOS_DATASET.ok;
}

const numero1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

/** 850 ms · 1,2 s · 2 min 5 s. */
export function duracionLegible(ms: number | null | undefined): string {
    if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
    if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
    if (ms < 60_000) return `${numero1.format(ms / 1000)} s`;
    const min = Math.floor(ms / 60_000);
    const s = Math.round((ms % 60_000) / 1000);
    return s > 0 ? `${min} min ${s} s` : `${min} min`;
}

/** "hace 5 min", "hace 3 h", "ayer 14:05" o la fecha completa. Para fechas futuras: "en 20 min", "hoy 23:00". */
export function haceCuanto(fecha: string | Date | null | undefined, ahora: Date = new Date()): string {
    if (!fecha) return '—';
    const f = typeof fecha === 'string' ? new Date(fecha) : fecha;
    if (Number.isNaN(f.getTime())) return '—';
    const diff = ahora.getTime() - f.getTime();
    const hora = f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' });
    const dia = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
    const ayer = new Date(ahora.getTime() - 86_400_000);
    const manana = new Date(ahora.getTime() + 86_400_000);

    if (diff >= 0) {
        if (diff < 60_000) return 'recién';
        if (diff < 3_600_000) return `hace ${Math.floor(diff / 60_000)} min`;
        if (diff < 12 * 3_600_000) return `hace ${Math.floor(diff / 3_600_000)} h`;
        if (dia(f) === dia(ahora)) return `hoy ${hora}`;
        if (dia(f) === dia(ayer)) return `ayer ${hora}`;
        return formatDateTimeInline(f);
    }
    const falta = -diff;
    if (falta < 3_600_000) return `en ${Math.max(1, Math.ceil(falta / 60_000))} min`;
    if (dia(f) === dia(ahora)) return `hoy ${hora}`;
    if (dia(f) === dia(manana)) return `mañana ${hora}`;
    return formatDateTimeInline(f);
}

/** "3 KPI · 1 gráfico", vacío si no lo usa nadie. */
export function textoUsos(conteo: { kpisAsociados?: number; graficosAsociados?: number } | null | undefined): string {
    const kpis = conteo?.kpisAsociados ?? 0;
    const graficos = conteo?.graficosAsociados ?? 0;
    const partes: string[] = [];
    if (kpis > 0) partes.push(`${kpis} KPI`);
    if (graficos > 0) partes.push(`${graficos} ${graficos === 1 ? 'gráfico' : 'gráficos'}`);
    return partes.join(' · ');
}

export interface DatasetParaResumen extends DatasetParaEstado {
    tipoEjecucion: string;
    programacionActiva?: boolean;
    proximaEjecucion?: string | Date | null;
}

export type ClaveProgramacion = 'programada' | 'pausada' | 'manual';

export const ETIQUETA_PROGRAMACION: Record<ClaveProgramacion, string> = {
    programada: 'Programados',
    pausada: 'Programación pausada',
    manual: 'Manuales',
};

/** Programado y corriendo, con la programación pausada (o el dataset desactivado), o manual. */
export function claveProgramacion(ds: DatasetParaResumen): ClaveProgramacion {
    if (ds.tipoEjecucion !== 'Programada') return 'manual';
    const corre = ds.programacionActiva !== false && ds.habilitado && ds.estado !== 'Inactivo';
    return corre ? 'programada' : 'pausada';
}

/** Resumen de una línea: total, con error, programados y la próxima ejecución programada. */
export function resumenListado(datasets: DatasetParaResumen[]): { total: number; conError: number; programados: number; proxima: Date | null } {
    let conError = 0;
    let programados = 0;
    let proxima: Date | null = null;
    for (const ds of datasets) {
        if (estadoDataset(ds).clave === 'error') conError++;
        if (claveProgramacion(ds) === 'programada') {
            programados++;
            if (ds.proximaEjecucion) {
                const f = new Date(ds.proximaEjecucion);
                if (!Number.isNaN(f.getTime()) && (!proxima || f < proxima)) proxima = f;
            }
        }
    }
    return { total: datasets.length, conError, programados, proxima };
}
