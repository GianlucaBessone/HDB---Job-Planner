'use client';

import React from 'react';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/cn';
import { estadoDataset, type DatasetParaEstado } from '@/lib/datos/listadoDatasets';
import { ETIQUETA_ESTADO, ETIQUETA_ORIGEN, type EstadoEjecucion } from '@/lib/datos/filtrosEjecuciones';

const PUNTO: Record<string, string> = {
    success: 'bg-success-500',
    danger: 'bg-danger-500',
    info: 'bg-info-500',
    neutral: 'bg-slate-300 dark:bg-slate-600',
    warning: 'bg-warning-500',
};

/** Estado del dataset para una celda: punto de color y texto. */
export function EstadoDatasetCelda({ dataset }: { dataset: DatasetParaEstado }) {
    const e = estadoDataset(dataset);
    return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className={cn('w-2 h-2 rounded-full shrink-0', PUNTO[e.tono], e.clave === 'en_curso' && 'animate-pulse')} aria-hidden="true" />
            <span className={cn(e.clave === 'error' ? 'text-danger-700 dark:text-danger-400' : 'text-muted-foreground')}>{e.etiqueta}</span>
        </span>
    );
}

const TONO_EJECUCION: Record<string, 'success' | 'danger' | 'info' | 'warning' | 'neutral'> = {
    Exitosa: 'success',
    Error: 'danger',
    Timeout: 'danger',
    Interrumpida: 'warning',
    EnCurso: 'info',
    Cancelada: 'neutral',
};

export function EstadoEjecucionBadge({ estado }: { estado: string }) {
    return (
        <Badge tone={TONO_EJECUCION[estado] ?? 'neutral'} dot>
            {ETIQUETA_ESTADO[estado as EstadoEjecucion] ?? estado}
        </Badge>
    );
}

export function origenLegible(origen: string | null | undefined): string {
    return (origen && ETIQUETA_ORIGEN[origen]) || 'Manual';
}

/** "Ana Pérez" o "Proceso programado" / "Actualización de KPI" cuando no la inició una persona. */
export function iniciadoPor(e: { usuarioNombre: string | null; origen: string }): string {
    if (e.usuarioNombre) return e.usuarioNombre;
    if (e.origen === 'programada') return 'Proceso programado';
    if (e.origen === 'kpi') return 'Actualización de KPI';
    return '—';
}
