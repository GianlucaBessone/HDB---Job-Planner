'use client';

import React from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Info } from 'lucide-react';
import { Badge, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { variacion, type Tono } from '@/lib/informesOperativos/tipos';

/** Tono del informe → tono de Badge (gris = sin información). */
export const badgeTono = (t: Tono) => (t === 'neutral' ? 'neutral' : t) as 'success' | 'warning' | 'danger' | 'neutral';

/** Rótulo de sección: distingue datos del sistema, consolidados, estimaciones y conclusiones. */
export function Rotulo({ children, tipo }: { children: React.ReactNode; tipo?: 'datos' | 'consolidado' | 'estimacion' | 'conclusiones' | 'alertas' }) {
    const tag = {
        datos: { label: 'Datos del sistema', tone: 'neutral' as const },
        consolidado: { label: 'Consolidado', tone: 'brand' as const },
        estimacion: { label: 'Estimación', tone: 'warning' as const },
        conclusiones: { label: 'Observaciones y conclusiones', tone: 'info' as const },
        alertas: { label: 'Alertas', tone: 'danger' as const },
    };
    return (
        <div className="flex flex-wrap items-center gap-2 mb-2">
            <h3 className="eyebrow text-slate-500 dark:text-slate-400">{children}</h3>
            {tipo && <Badge tone={tag[tipo].tone}>{tag[tipo].label}</Badge>}
        </div>
    );
}

/** Indicador con comparación contra el período anterior. `null` = información insuficiente (gris). */
export function Kpi({
    label,
    valor,
    texto,
    anterior,
    mejorSiSube = null,
    tono,
    pie,
    fuente,
    onClick,
}: {
    label: string;
    valor: number | null;
    texto?: string;
    anterior?: number | null;
    mejorSiSube?: boolean | null;
    tono?: Tono;
    pie?: React.ReactNode;
    fuente?: string;
    onClick?: () => void;
}) {
    const sinDato = valor === null;
    const tonoTexto = sinDato
        ? 'text-slate-400 dark:text-slate-500'
        : {
              success: 'text-success-700 dark:text-success-300',
              warning: 'text-warning-700 dark:text-warning-300',
              danger: 'text-danger-700 dark:text-danger-300',
              neutral: 'text-slate-900 dark:text-slate-50',
          }[tono ?? 'neutral'];
    const Comp = onClick ? 'button' : 'div';
    return (
        <Comp
            type={onClick ? 'button' : undefined}
            onClick={onClick}
            className={cn('surface px-4 py-3.5 text-left w-full', onClick && 'hover:border-brand-300 dark:hover:border-brand-700 transition-colors cursor-pointer')}
        >
            <div className="flex items-center justify-between gap-2">
                <span className="text-caption font-medium text-slate-500 dark:text-slate-400 truncate">{label}</span>
                {fuente && (
                    <Tooltip content={`Fuente: ${fuente}`}>
                        <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label={`Fuente: ${fuente}`} />
                    </Tooltip>
                )}
            </div>
            <div className={cn('mt-1 text-[1.5rem] leading-8 font-semibold tabular-nums tracking-tight', tonoTexto)}>{sinDato ? 'Sin datos' : texto ?? valor.toLocaleString('es-AR')}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {sinDato ? <span>Información insuficiente</span> : anterior !== undefined && <Delta actual={valor} anterior={anterior} mejorSiSube={mejorSiSube} />}
                {pie}
            </div>
            {onClick && <span className="sr-only">Ver detalle</span>}
        </Comp>
    );
}

/** Variación contra el anterior: verde si mejora, rojo si empeora, gris si es neutral o no hay base. */
export function Delta({ actual, anterior, mejorSiSube = null, sufijo = 'vs. anterior' }: { actual: number | null; anterior: number | null | undefined; mejorSiSube?: boolean | null; sufijo?: string }) {
    const v = variacion(actual, anterior);
    if (v === null) {
        if (anterior === 0 && actual && actual > 0) return <span className="text-slate-500">Sin base anterior (0)</span>;
        return <span className="text-slate-400">Sin comparación</span>;
    }
    const sube = v > 0.005;
    const baja = v < -0.005;
    const bueno = mejorSiSube === null ? null : mejorSiSube ? sube : baja;
    const malo = mejorSiSube === null ? null : mejorSiSube ? baja : sube;
    const Icono = sube ? ArrowUpRight : baja ? ArrowDownRight : ArrowRight;
    return (
        <span className={cn('inline-flex items-center gap-0.5 tabular-nums', bueno ? 'text-success-700 dark:text-success-300' : malo ? 'text-danger-700 dark:text-danger-300' : 'text-slate-500')}>
            <Icono className="w-3.5 h-3.5" aria-hidden="true" />
            {sube ? '+' : ''}
            {Math.round(v * 100)} % {sufijo}
        </span>
    );
}

/** Valor con semáforo; null → "Sin datos" en gris. */
export function Semaforo({ tono, children, titulo }: { tono: Tono; children: React.ReactNode; titulo?: string }) {
    const b = <Badge tone={badgeTono(tono)} dot>{children}</Badge>;
    return titulo ? <Tooltip content={titulo}>{b}</Tooltip> : b;
}

export function SinDatos({ texto = 'Información insuficiente' }: { texto?: string }) {
    return <span className="text-slate-400 dark:text-slate-500 text-xs">{texto}</span>;
}

export function Fuente({ children }: { children: React.ReactNode }) {
    return <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">Fuente: {children}</p>;
}

/** Tabla con el estilo del sistema (filas de 36 px, encabezados en `eyebrow`). */
export function Tabla({ children, className }: { children: React.ReactNode; className?: string }) {
    return (
        <div className={cn('overflow-x-auto -mx-4 px-4', className)}>
            <table className="w-full text-sm">{children}</table>
        </div>
    );
}

export const th = 'text-left px-2 py-2 border-b border-border eyebrow text-slate-500 dark:text-slate-400 whitespace-nowrap';
export const thNum = cn(th, 'text-right');
export const td = 'px-2 py-2 border-b border-border/60 align-top';
export const tdNum = cn(td, 'text-right tabular-nums whitespace-nowrap');
