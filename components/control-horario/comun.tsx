'use client';

import React from 'react';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/cn';
import { safeApiRequest } from '@/lib/offline';
import {
    formatHoras,
    NOVEDAD_INFO,
    type AjusteDia,
    type ControlDiaPayload,
    type ControlHorarioRow,
    type LlegadaTardeDia,
    type NovedadDia,
    type NovedadTipo,
    type TramoDia,
    type TramoHorario,
} from '@/lib/controlHorario';

// ── Períodos (quincenas) ─────────────────────────────────────────────

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function hoyAR() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

const ultimoDia = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, '0');

/** Quincena que contiene la fecha: 1 al 15 o 16 a fin de mes. */
export function quincenaDe(fecha: string): { from: string; to: string } {
    const [y, m, d] = fecha.split('-').map(Number);
    return d <= 15
        ? { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-15` }
        : { from: `${y}-${pad(m)}-16`, to: `${y}-${pad(m)}-${pad(ultimoDia(y, m))}` };
}

export function mesDe(fecha: string): { from: string; to: string } {
    const [y, m] = fecha.split('-').map(Number);
    return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(ultimoDia(y, m))}` };
}

/** Quincena anterior (delta −1) o siguiente (+1) a la que empieza en `from`. */
export function moverQuincena(from: string, delta: number): { from: string; to: string } {
    let [y, m, d] = from.split('-').map(Number);
    let mitad = d <= 15 ? 0 : 1;
    mitad += delta;
    while (mitad < 0) { mitad += 2; m--; }
    while (mitad > 1) { mitad -= 2; m++; }
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    return quincenaDe(`${y}-${pad(m)}-${mitad === 0 ? '01' : '16'}`);
}

/** "1.ª quincena de diciembre 2026", "Diciembre 2026" o null si el período no es uno de esos. */
export function nombrePeriodo(from: string, to: string): string | null {
    const [y, m] = from.split('-').map(Number);
    const q = quincenaDe(from);
    if (q.from === from && q.to === to) return `${from.endsWith('-01') ? '1.ª' : '2.ª'} quincena de ${MESES[m - 1]} ${y}`;
    const mes = mesDe(from);
    if (mes.from === from && mes.to === to) return `${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} ${y}`;
    return null;
}

// ── Piezas de la vista ───────────────────────────────────────────────

const MARCA_HORA = 'font-semibold text-warning-800 dark:text-warning-200';

/** Un registro o una fichada del día, en su propio renglón. */
export function LineaTramo({
    tramo,
    marcaIngreso = false,
    marcaEgreso = false,
    mostrarHoras = false,
    mostrarProyecto = false,
}: {
    tramo: TramoDia | TramoHorario;
    marcaIngreso?: boolean;
    marcaEgreso?: boolean;
    mostrarHoras?: boolean;
    mostrarProyecto?: boolean;
}) {
    const t = tramo as TramoDia;
    return (
        <span className="block whitespace-nowrap" title={t.proyecto || undefined}>
            <span className={cn('tabular-nums', marcaIngreso && MARCA_HORA)}>{t.ingreso || '—'}</span>
            {' – '}
            <span className={cn('tabular-nums', marcaEgreso && MARCA_HORA, !t.egreso && 'text-info-700 dark:text-info-300')}>{t.egreso || 'sin cierre'}</span>
            {mostrarHoras && t.egreso && typeof t.horas === 'number' && (
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400 tabular-nums"> · {formatHoras(t.horas)} h</span>
            )}
            {t.extra && <span className="text-xs font-semibold text-brand-700 dark:text-brand-300"> · extra</span>}
            {mostrarProyecto && t.proyecto && (
                <span className="block text-xs font-normal text-slate-500 dark:text-slate-400 truncate max-w-[220px]">{t.proyecto}</span>
            )}
        </span>
    );
}

export function BadgeNovedad({ tipo, horas, propuesta = false, className }: { tipo: NovedadTipo; horas?: number | null; propuesta?: boolean; className?: string }) {
    const info = NOVEDAD_INFO[tipo];
    return (
        <Badge tone={info.tone} dot={!propuesta} className={cn(propuesta && 'border-dashed', className)}>
            {info.label}
            {info.pagable && typeof horas === 'number' ? ` · ${formatHoras(horas)} h` : ''}
            {propuesta ? ' (sin controlar)' : ''}
        </Badge>
    );
}

/** Número de horas en una celda de tabla: guion si es 0 para que se lean mejor las columnas. */
export function Horas({ valor, fuerte = false, className }: { valor: number | null | undefined; fuerte?: boolean; className?: string }) {
    if (valor === null || valor === undefined || Math.abs(valor) < 0.005) return <span className={cn('text-slate-400 dark:text-slate-500', className)}>—</span>;
    return <span className={cn('tabular-nums', fuerte && 'font-semibold text-slate-900 dark:text-slate-50', className)}>{formatHoras(valor)}</span>;
}

// ── API ──────────────────────────────────────────────────────────────

export interface DiaGuardado {
    ajuste: AjusteDia | null;
    novedad: NovedadDia | null;
    llegadaTarde: LlegadaTardeDia | null;
}

export async function guardarDia(row: ControlHorarioRow, payload: ControlDiaPayload): Promise<DiaGuardado> {
    const res = await safeApiRequest('/api/control-horario/dia', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operatorId: row.operatorId, fecha: row.fecha, ...payload }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || 'No se pudo guardar el control de la jornada');
    if (res.headers.get('X-Offline-Response')) throw new Error('Sin conexión: el control no se guardó.');
    return data;
}

export async function quitarDia(row: ControlHorarioRow): Promise<void> {
    const params = new URLSearchParams({ operatorId: row.operatorId, fecha: row.fecha });
    const res = await safeApiRequest(`/api/control-horario/dia?${params.toString()}`, { method: 'DELETE' });
    if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'No se pudo quitar el control');
    }
}
