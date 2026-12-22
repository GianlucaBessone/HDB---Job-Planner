'use client';

import React from 'react';
import { Badge } from '@/components/ui';
import { formatDate } from '@/lib/formatDate';
import { diaSemana, listarNovedades, type ControlHorarioRow } from '@/lib/controlHorario';
import { BadgeNovedad } from './comun';

/** Faltas, permisos, carpetas médicas, vacaciones, licencias y llegadas tarde. Cada una abre el control de ese día. */
export default function ListaNovedades({ rows, mostrarPersona = false, onAbrir }: { rows: ControlHorarioRow[]; mostrarPersona?: boolean; onAbrir: (row: ControlHorarioRow) => void }) {
    const novedades = listarNovedades(rows);
    if (novedades.length === 0) return <p className="px-4 py-3 text-[13px] text-slate-500 dark:text-slate-400">Sin novedades en el período.</p>;
    return (
        <ul className="divide-y divide-border">
            {novedades.map(n => (
                <li key={`${n.row.key}|${n.tipo}`}>
                    <button type="button" className="w-full text-left px-4 py-2 text-[13px] hover:bg-surface-sunken flex flex-wrap items-center gap-x-3 gap-y-1" onClick={() => onAbrir(n.row)}>
                        <span className="tabular-nums text-slate-600 dark:text-slate-300 w-20 shrink-0">{diaSemana(n.row.fecha)} {formatDate(n.row.fecha).slice(0, 5)}</span>
                        {mostrarPersona && <span className="font-medium text-slate-900 dark:text-slate-100 w-44 shrink-0 truncate">{n.row.operatorName}</span>}
                        {n.tipo === 'llegada_tarde' ? <Badge tone="danger" dot>Llegada tarde</Badge> : <BadgeNovedad tipo={n.tipo} horas={n.horas} propuesta={!n.controlado} />}
                        <span className="text-xs text-slate-500 dark:text-slate-400 min-w-0 flex-1 truncate">{n.detalle || n.origen}</span>
                    </button>
                </li>
            ))}
        </ul>
    );
}
