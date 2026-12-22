'use client';

import React from 'react';
import { FolderKanban } from 'lucide-react';
import { EmptyState } from '@/components/ui';
import { agruparPorCliente, horasPorProyecto, round2, sumarHorasProyecto, type ControlHorarioRow } from '@/lib/controlHorario';
import { Horas } from './comun';

/**
 * Horas por cliente y proyecto: las registradas tal cual y las controladas repartidas según lo que cada
 * proyecto tuvo en el registro (o en la fichada) de ese día. Normales y extra por separado.
 */
export default function HorasPorProyectoTabla({ rows, compacta = false, buscar = '' }: { rows: ControlHorarioRow[]; compacta?: boolean; buscar?: string }) {
    const q = buscar.trim().toLowerCase();
    const items = horasPorProyecto(rows).filter(h => !q || `${h.cliente} ${h.proyecto} ${h.codigo ?? ''}`.toLowerCase().includes(q));
    if (items.length === 0) {
        return <EmptyState icon={<FolderKanban />} title="Sin horas por proyecto" description={q ? 'Ningún cliente o proyecto coincide con la búsqueda.' : 'No hay horas registradas ni controladas en el período.'} />;
    }
    const clientes = agruparPorCliente(items);
    const total = sumarHorasProyecto(items);

    return (
        <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
                <thead>
                    <tr className="border-b border-border">
                        <th rowSpan={2} className="px-4 py-2 align-bottom">Cliente / proyecto</th>
                        {!compacta && <th rowSpan={2} className="px-3 py-2 align-bottom">Operadores</th>}
                        <th colSpan={2} className="px-3 pt-2 pb-0.5 text-center border-l border-border">Registradas</th>
                        <th colSpan={3} className="px-3 pt-2 pb-0.5 text-center border-l border-border bg-brand-50/60 dark:bg-brand-950/30 text-brand-800 dark:text-brand-200">Controladas</th>
                    </tr>
                    <tr className="border-b border-border">
                        <th className="px-3 py-1.5 text-right border-l border-border">Normales</th>
                        <th className="px-3 py-1.5 text-right">Extra</th>
                        <th className="px-3 py-1.5 text-right border-l border-border bg-brand-50/60 dark:bg-brand-950/30">Normales</th>
                        <th className="px-3 py-1.5 text-right bg-brand-50/60 dark:bg-brand-950/30">Extra</th>
                        <th className="px-3 pr-4 py-1.5 text-right bg-brand-50/60 dark:bg-brand-950/30">Total</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {clientes.map(c => (
                        <React.Fragment key={c.cliente}>
                            <tr className="bg-surface-sunken">
                                <td className="px-4 py-1.5 font-semibold text-slate-900 dark:text-slate-50">{c.cliente}</td>
                                {!compacta && <td className="px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400">{c.total.operadores.length} {c.total.operadores.length === 1 ? 'persona' : 'personas'}</td>}
                                <td className="px-3 py-1.5 text-right border-l border-border"><Horas valor={c.total.registroNormales} fuerte /></td>
                                <td className="px-3 py-1.5 text-right"><Horas valor={c.total.registroExtra} fuerte /></td>
                                <td className="px-3 py-1.5 text-right border-l border-border"><Horas valor={c.total.controladasNormales} fuerte /></td>
                                <td className="px-3 py-1.5 text-right"><Horas valor={c.total.controladasExtra} fuerte /></td>
                                <td className="px-3 pr-4 py-1.5 text-right"><Horas valor={round2(c.total.controladasNormales + c.total.controladasExtra)} fuerte /></td>
                            </tr>
                            {c.proyectos.map(p => (
                                <tr key={p.clave}>
                                    <td className="pl-8 pr-4 py-1.5">
                                        <span className="text-slate-800 dark:text-slate-100">{p.proyecto}</span>
                                        {p.codigo && <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">{p.codigo}</span>}
                                    </td>
                                    {!compacta && (
                                        <td className="px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-[260px] truncate" title={p.operadores.join(', ')}>
                                            {p.operadores.join(', ')}
                                        </td>
                                    )}
                                    <td className="px-3 py-1.5 text-right border-l border-border"><Horas valor={p.registroNormales} /></td>
                                    <td className="px-3 py-1.5 text-right"><Horas valor={p.registroExtra} /></td>
                                    <td className="px-3 py-1.5 text-right border-l border-border"><Horas valor={p.controladasNormales} /></td>
                                    <td className="px-3 py-1.5 text-right"><Horas valor={p.controladasExtra} /></td>
                                    <td className="px-3 pr-4 py-1.5 text-right"><Horas valor={round2(p.controladasNormales + p.controladasExtra)} /></td>
                                </tr>
                            ))}
                        </React.Fragment>
                    ))}
                </tbody>
                <tfoot>
                    <tr className="border-t-2 border-border font-semibold">
                        <td className="px-4 py-2">Total</td>
                        {!compacta && <td className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">{total.operadores.length} {total.operadores.length === 1 ? 'persona' : 'personas'}</td>}
                        <td className="px-3 py-2 text-right border-l border-border"><Horas valor={total.registroNormales} fuerte /></td>
                        <td className="px-3 py-2 text-right"><Horas valor={total.registroExtra} fuerte /></td>
                        <td className="px-3 py-2 text-right border-l border-border"><Horas valor={total.controladasNormales} fuerte /></td>
                        <td className="px-3 py-2 text-right"><Horas valor={total.controladasExtra} fuerte /></td>
                        <td className="px-3 pr-4 py-2 text-right"><Horas valor={round2(total.controladasNormales + total.controladasExtra)} fuerte /></td>
                    </tr>
                </tfoot>
            </table>
            <p className="px-4 py-2 text-caption text-slate-500 dark:text-slate-400">
                Las horas controladas de cada día se reparten entre los proyectos según lo que cada uno tuvo en el registro (o, si no hay registro, en la fichada GPS). Los días sin controlar toman las horas del registro.
                Las novedades (carpeta médica, vacaciones, licencias) no se asignan a proyectos.
            </p>
        </div>
    );
}
