'use client';

import React from 'react';
import { ChevronRight, Users } from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui';
import { agruparPorOperador, calcularLiquidacion, type ControlHorarioRow, type Liquidacion } from '@/lib/controlHorario';
import { Horas } from './comun';

/** Liquidación del período por operador: lo que sirve para pagar la quincena. */
export default function ResumenEquipo({ rows, onElegir }: { rows: ControlHorarioRow[]; onElegir: (operatorId: string) => void }) {
    const grupos = agruparPorOperador(rows);
    if (grupos.length === 0) return <EmptyState icon={<Users />} title="Sin jornadas en el período" description="No hay registros, fichadas ni novedades con estos filtros." />;
    const total = calcularLiquidacion(rows);

    return (
        <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
                <thead>
                    <tr className="border-b border-border">
                        <th rowSpan={2} className="px-4 py-2 align-bottom">Operador</th>
                        <th colSpan={2} className="px-3 pt-2 pb-0.5 text-center border-l border-border">Registro</th>
                        <th rowSpan={2} className="px-3 py-2 align-bottom text-right border-l border-border">GPS</th>
                        <th colSpan={2} className="px-3 pt-2 pb-0.5 text-center border-l border-border bg-brand-50/60 dark:bg-brand-950/30 text-brand-800 dark:text-brand-200">Controladas</th>
                        <th colSpan={4} className="px-3 pt-2 pb-0.5 text-center border-l border-border">Novedades</th>
                        <th rowSpan={2} className="px-3 py-2 align-bottom text-right border-l border-border">Llegadas tarde</th>
                        <th rowSpan={2} className="px-3 py-2 align-bottom text-right border-l border-border bg-brand-50/60 dark:bg-brand-950/30 text-brand-800 dark:text-brand-200">Total a pagar</th>
                        <th rowSpan={2} className="px-3 pr-4 py-2 align-bottom">Estado</th>
                    </tr>
                    <tr className="border-b border-border">
                        <th className="px-3 py-1.5 text-right border-l border-border">Normales</th>
                        <th className="px-3 py-1.5 text-right">Extra</th>
                        <th className="px-3 py-1.5 text-right border-l border-border bg-brand-50/60 dark:bg-brand-950/30">Normales</th>
                        <th className="px-3 py-1.5 text-right bg-brand-50/60 dark:bg-brand-950/30">Extra</th>
                        <th className="px-3 py-1.5 text-right border-l border-border" title="Carpeta médica, vacaciones y licencia paga">H. pagables</th>
                        <th className="px-3 py-1.5 text-right">Carpetas</th>
                        <th className="px-3 py-1.5 text-right">Faltas</th>
                        <th className="px-3 py-1.5 text-right">Permisos</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {grupos.map(g => {
                        const t = calcularLiquidacion(g.rows);
                        return (
                            <tr key={g.operatorId} className="hover:bg-surface-sunken cursor-pointer" onClick={() => onElegir(g.operatorId)}>
                                <td className="px-4 py-2">
                                    <button type="button" className="font-medium text-slate-900 dark:text-slate-100 hover:underline text-left" onClick={e => { e.stopPropagation(); onElegir(g.operatorId); }}>
                                        {g.nombre}
                                    </button>
                                    <span className="block text-xs text-slate-500 dark:text-slate-400">{t.diasTrabajados} días trabajados</span>
                                </td>
                                <FilaNumeros t={t} />
                                <td className="px-3 pr-4 py-2">
                                    <div className="flex items-center gap-2">
                                        <Estado t={t} />
                                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
                <tfoot>
                    <tr className="border-t-2 border-border font-semibold">
                        <td className="px-4 py-2">Total ({total.operadores} {total.operadores === 1 ? 'persona' : 'personas'})</td>
                        <FilaNumeros t={total} fuerte />
                        <td className="px-3 pr-4 py-2"><Estado t={total} /></td>
                    </tr>
                </tfoot>
            </table>
        </div>
    );
}

function FilaNumeros({ t, fuerte = false }: { t: Liquidacion; fuerte?: boolean }) {
    return (
        <>
            <td className="px-3 py-2 text-right border-l border-border"><Horas valor={t.registroNormales} fuerte={fuerte} /></td>
            <td className="px-3 py-2 text-right"><Horas valor={t.registroExtra} fuerte={fuerte} /></td>
            <td className="px-3 py-2 text-right border-l border-border"><Horas valor={t.gps} fuerte={fuerte} /></td>
            <td className="px-3 py-2 text-right border-l border-border"><Horas valor={t.normales} fuerte /></td>
            <td className="px-3 py-2 text-right"><Horas valor={t.extra} fuerte /></td>
            <td className="px-3 py-2 text-right border-l border-border"><Horas valor={t.horasNovedades} fuerte={fuerte} /></td>
            <td className="px-3 py-2 text-right tabular-nums">{t.novedades.carpeta_medica.dias || '—'}</td>
            <td className="px-3 py-2 text-right tabular-nums">{t.novedades.falta.dias ? <span className="font-semibold text-danger-700 dark:text-danger-300">{t.novedades.falta.dias}</span> : '—'}</td>
            <td className="px-3 py-2 text-right tabular-nums">{t.novedades.permiso.dias || '—'}</td>
            <td className="px-3 py-2 text-right tabular-nums border-l border-border">
                {t.llegadasTarde ? <span className="font-semibold text-danger-700 dark:text-danger-300">{t.llegadasTarde}</span> : '—'}
                {t.llegadasTardeSinRevisar > 0 && <span className="block text-xs font-normal text-warning-700 dark:text-warning-300">{t.llegadasTardeSinRevisar} por revisar</span>}
            </td>
            <td className="px-3 py-2 text-right border-l border-border bg-brand-50/40 dark:bg-brand-950/20"><Horas valor={t.pagables} fuerte className="text-brand-800 dark:text-brand-200" /></td>
        </>
    );
}

function Estado({ t }: { t: Liquidacion }) {
    if (t.dias === 0) return <Badge tone="neutral">Sin datos</Badge>;
    if (t.sinControlar === 0) return <Badge tone="success" dot>Controlado</Badge>;
    return <Badge tone="warning" dot>{t.sinControlar} {t.sinControlar === 1 ? 'día' : 'días'} sin controlar</Badge>;
}
