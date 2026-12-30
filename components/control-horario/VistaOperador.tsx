'use client';

import React, { useMemo, useState } from 'react';
import { useFeriados } from '@/lib/store/useFeriadosStore';
import { esFinDeSemana, feriadoEn, seTrabaja } from '@/lib/feriados';
import { CheckCheck, PenLine, Search, UserRound } from 'lucide-react';
import { Badge, Button, EmptyState, Stat } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/formatDate';
import {
    calcularLiquidacion,
    controlAutomatico,
    controlDia,
    diasHabilesSinDatos,
    diaSemana,
    evaluarFila,
    fechasDelPeriodo,
    filaVacia,
    formatDiferencia,
    formatHoras,
    NOVEDAD_INFO,
    NOVEDAD_TIPOS,
    registroTrabajo,
    tramosAjuste,
    ESTADO_LABEL,
    type ControlHorarioRow,
} from '@/lib/controlHorario';
import { BadgeNovedad, Horas, hoyAR, LineaTramo } from './comun';
import HorasPorProyectoTabla from './HorasPorProyectoTabla';
import ListaNovedades from './ListaNovedades';

export default function VistaOperador({
    rows,
    operadores,
    operatorId,
    from,
    to,
    controlando,
    guardadoDisponible,
    onElegir,
    onAbrir,
    onControlarBloque,
}: {
    /** Filas de todos los operadores en el período. */
    rows: ControlHorarioRow[];
    operadores: { id: string; nombre: string }[];
    operatorId: string;
    from: string;
    to: string;
    /** Clave del día que se está controlando (para resaltarlo). */
    controlando: string | null;
    guardadoDisponible: boolean;
    onElegir: (operatorId: string) => void;
    onAbrir: (row: ControlHorarioRow) => void;
    onControlarBloque: (rows: ControlHorarioRow[]) => void;
}) {
    const [buscar, setBuscar] = useState('');

    const porOperador = useMemo(() => {
        const m = new Map<string, ControlHorarioRow[]>();
        for (const r of rows) m.set(r.operatorId, [...(m.get(r.operatorId) ?? []), r]);
        return m;
    }, [rows]);

    // Personas activas más las que tengan datos en el período (por ejemplo, alguien dado de baja en la quincena)
    const lista = useMemo(() => {
        const m = new Map(operadores.map(o => [o.id, o.nombre]));
        rows.forEach(r => { if (!m.has(r.operatorId)) m.set(r.operatorId, r.operatorName); });
        return Array.from(m.entries())
            .map(([id, nombre]) => ({ id, nombre, liq: calcularLiquidacion(porOperador.get(id) ?? []) }))
            .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    }, [operadores, rows, porOperador]);

    const filtrada = buscar.trim() ? lista.filter(o => o.nombre.toLowerCase().includes(buscar.trim().toLowerCase())) : lista;
    const actual = lista.find(o => o.id === operatorId) || null;

    return (
        <div className="lg:flex-1 lg:min-h-0 grid grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)] gap-3">
            {/* Lista de personas (escritorio) */}
            <aside className="hidden lg:flex flex-col min-h-0 surface overflow-hidden" aria-label="Personas">
                <div className="p-2 border-b border-border">
                    <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
                        <input
                            type="search"
                            aria-label="Buscar persona"
                            placeholder="Buscar persona…"
                            className="input h-9 pl-8"
                            value={buscar}
                            onChange={e => setBuscar(e.target.value)}
                        />
                    </div>
                </div>
                <ul className="flex-1 min-h-0 overflow-y-auto p-1">
                    {filtrada.map(o => (
                        <li key={o.id}>
                            <button
                                type="button"
                                aria-current={o.id === operatorId ? 'true' : undefined}
                                onClick={() => onElegir(o.id)}
                                className={cn(
                                    'w-full text-left px-2.5 py-2 rounded-lg text-[13px] transition-colors',
                                    o.id === operatorId ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-900 dark:text-brand-100' : 'hover:bg-surface-sunken'
                                )}
                            >
                                <span className="flex items-center justify-between gap-2">
                                    <span className="font-medium truncate">{o.nombre}</span>
                                    {o.liq.sinControlar > 0 && (
                                        <span className="w-2 h-2 rounded-full bg-warning-500 shrink-0" title={`${o.liq.sinControlar} días sin controlar`} />
                                    )}
                                </span>
                                <span className="block text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                    {o.liq.dias === 0 ? 'Sin datos' : `${formatHoras(o.liq.pagables)} h a pagar${o.liq.sinControlar ? ` · ${o.liq.sinControlar} sin controlar` : ''}`}
                                </span>
                            </button>
                        </li>
                    ))}
                    {filtrada.length === 0 && <li className="p-3 text-[13px] text-slate-500 dark:text-slate-400">Nadie coincide con la búsqueda.</li>}
                </ul>
            </aside>

            <div className="flex flex-col min-w-0 lg:min-h-0 gap-3 lg:overflow-y-auto">
                {/* Selector (pantallas chicas) */}
                <div className="lg:hidden">
                    <SearchableSelect
                        options={lista.map(o => ({ id: o.id, nombre: o.nombre, extra: o.liq.sinControlar ? `${o.liq.sinControlar} sin controlar` : null }))}
                        value={operatorId}
                        onChange={onElegir}
                        placeholder="Elegí una persona"
                        searchPlaceholder="Buscar persona…"
                    />
                </div>

                {!actual ? (
                    <div className="surface flex-1">
                        <EmptyState icon={<UserRound />} title="Elegí una persona" description="Se muestra el historial de cada día del período: lo registrado, lo fichado y lo controlado." />
                    </div>
                ) : (
                    <HistorialOperador
                        key={actual.id}
                        nombre={actual.nombre}
                        operatorId={actual.id}
                        rows={porOperador.get(actual.id) ?? []}
                        from={from}
                        to={to}
                        controlando={controlando}
                        guardadoDisponible={guardadoDisponible}
                        onAbrir={onAbrir}
                        onControlarBloque={onControlarBloque}
                    />
                )}
            </div>
        </div>
    );
}

function HistorialOperador({
    nombre,
    operatorId,
    rows,
    from,
    to,
    controlando,
    guardadoDisponible,
    onAbrir,
    onControlarBloque,
}: {
    nombre: string;
    operatorId: string;
    rows: ControlHorarioRow[];
    from: string;
    to: string;
    controlando: string | null;
    guardadoDisponible: boolean;
    onAbrir: (row: ControlHorarioRow) => void;
    onControlarBloque: (rows: ControlHorarioRow[]) => void;
}) {
    useFeriados();
    const liq = calcularLiquidacion(rows);
    const porFecha = new Map(rows.map(r => [r.fecha, r]));
    const dias = fechasDelPeriodo(from, to).map(f => porFecha.get(f) ?? filaVacia(operatorId, nombre, f));
    const habilesSinDatos = diasHabilesSinDatos(rows, from, to, hoyAR());
    const enBloque = rows.filter(r => controlAutomatico(r) !== null);

    return (
        <>
            <div className="surface p-4 space-y-3 shrink-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h2 className="text-heading text-slate-900 dark:text-slate-50">{nombre}</h2>
                        <p className="text-[13px] text-slate-500 dark:text-slate-400">
                            {formatDate(from)} al {formatDate(to)} · {liq.diasTrabajados} días trabajados · {liq.diasControlados} controlados
                        </p>
                    </div>
                    {enBloque.length > 0 && (
                        <Button variant="secondary" icon={<CheckCheck />} disabled={!guardadoDisponible} onClick={() => onControlarBloque(enBloque)}>
                            Controlar {enBloque.length} {enBloque.length === 1 ? 'día sin diferencias' : 'días sin diferencias'}
                        </Button>
                    )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
                    <Stat label="Registradas" value={formatHoras(liq.registroTotal)} hint={`${formatHoras(liq.registroNormales)} norm. · ${formatHoras(liq.registroExtra)} extra`} />
                    <Stat label="Fichadas GPS" value={formatHoras(liq.gps)} hint={`${formatDiferencia(liq.diferenciaNeta)} vs. registro`} tone={liq.conDiferencia ? 'warning' : 'neutral'} />
                    <Stat label="Controladas" value={formatHoras(liq.trabajadas)} hint={`${formatHoras(liq.normales)} norm. · ${formatHoras(liq.extra)} extra`} />
                    <Stat label="Novedades pagables" value={formatHoras(liq.horasNovedades)} hint={NOVEDAD_TIPOS.filter(t => liq.novedades[t].dias > 0).map(t => `${liq.novedades[t].dias} ${NOVEDAD_INFO[t].label.toLowerCase()}`).join(' · ') || 'Sin novedades'} />
                    <Stat label="Llegadas tarde" value={liq.llegadasTarde} hint={liq.llegadasTarde ? `${liq.minutosTarde} min en total` : liq.llegadasTardeSinRevisar ? `${liq.llegadasTardeSinRevisar} por revisar` : 'Ninguna'} tone={liq.llegadasTarde ? 'danger' : 'neutral'} />
                    <Stat label="Total a pagar" value={formatHoras(liq.pagables)} hint={liq.sinControlar ? `${liq.sinControlar} ${liq.sinControlar === 1 ? 'día' : 'días'} sin controlar` : 'Todo controlado'} tone={liq.sinControlar ? 'warning' : 'success'} />
                </div>
                {habilesSinDatos.length > 0 && (
                    <p className="text-[13px] text-warning-800 dark:text-warning-200">
                        {habilesSinDatos.length} {habilesSinDatos.length === 1 ? 'día hábil no tiene' : 'días hábiles no tienen'} registro, fichada ni novedad: {habilesSinDatos.map(f => formatDate(f).slice(0, 5)).join(', ')}. Si faltó, marcá la falta en ese día.
                    </p>
                )}
            </div>

            <div className="surface overflow-hidden shrink-0">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                        <thead className="sticky top-0 bg-card z-10">
                            <tr className="border-b border-border">
                                <th rowSpan={2} className="px-4 py-2 align-bottom">Día</th>
                                <th colSpan={3} className="px-3 pt-2 pb-0.5 text-center border-l border-border">Registro del operario</th>
                                <th colSpan={2} className="px-3 pt-2 pb-0.5 text-center border-l border-border">Fichada GPS</th>
                                <th colSpan={4} className="px-3 pt-2 pb-0.5 text-center border-l border-border bg-brand-50/60 dark:bg-brand-950/30 text-brand-800 dark:text-brand-200">Controlado</th>
                                <th rowSpan={2} className="px-3 pr-4 py-2 align-bottom">Estado</th>
                            </tr>
                            <tr className="border-b border-border">
                                <th className="px-3 py-1.5 border-l border-border">Horario y proyecto</th>
                                <th className="px-3 py-1.5 text-right">Normales</th>
                                <th className="px-3 py-1.5 text-right">Extra</th>
                                <th className="px-3 py-1.5 border-l border-border">Horario</th>
                                <th className="px-3 py-1.5 text-right">Horas</th>
                                <th className="px-3 py-1.5 border-l border-border bg-brand-50/60 dark:bg-brand-950/30">Horario / novedad</th>
                                <th className="px-3 py-1.5 text-right bg-brand-50/60 dark:bg-brand-950/30">Normales</th>
                                <th className="px-3 py-1.5 text-right bg-brand-50/60 dark:bg-brand-950/30">Extra</th>
                                <th className="px-3 py-1.5 text-right bg-brand-50/60 dark:bg-brand-950/30">A pagar</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {dias.map(r => <FilaDia key={r.key} row={r} abierto={controlando === r.key} onAbrir={() => onAbrir(r)} />)}
                        </tbody>
                        <tfoot>
                            <tr className="border-t-2 border-border font-semibold">
                                <td className="px-4 py-2">Total</td>
                                <td className="px-3 py-2 border-l border-border" />
                                <td className="px-3 py-2 text-right"><Horas valor={liq.registroNormales} fuerte /></td>
                                <td className="px-3 py-2 text-right"><Horas valor={liq.registroExtra} fuerte /></td>
                                <td className="px-3 py-2 border-l border-border" />
                                <td className="px-3 py-2 text-right"><Horas valor={liq.gps} fuerte /></td>
                                <td className="px-3 py-2 border-l border-border text-xs font-normal text-slate-500 dark:text-slate-400">{liq.horasNovedades > 0 ? `Novedades: ${formatHoras(liq.horasNovedades)} h` : ''}</td>
                                <td className="px-3 py-2 text-right"><Horas valor={liq.normales} fuerte /></td>
                                <td className="px-3 py-2 text-right"><Horas valor={liq.extra} fuerte /></td>
                                <td className="px-3 py-2 text-right"><Horas valor={liq.pagables} fuerte className="text-brand-800 dark:text-brand-200" /></td>
                                <td className="px-3 pr-4 py-2" />
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 shrink-0">
                <section className="surface overflow-hidden">
                    <h3 className="px-4 py-3 text-[13px] font-semibold text-slate-900 dark:text-slate-50 border-b border-border">Faltas, permisos, carpetas y llegadas tarde</h3>
                    <ListaNovedades rows={rows} onAbrir={onAbrir} />
                </section>
                <section className="surface overflow-hidden">
                    <h3 className="px-4 py-3 text-[13px] font-semibold text-slate-900 dark:text-slate-50 border-b border-border">Horas por proyecto y cliente</h3>
                    <HorasPorProyectoTabla rows={rows} compacta />
                </section>
            </div>
        </>
    );
}

function FilaDia({ row, abierto, onAbrir }: { row: ControlHorarioRow; abierto: boolean; onAbrir: () => void }) {
    const c = controlDia(row);
    const ev = evaluarFila(row);
    const reg = registroTrabajo(row);
    const finde = esFinDeSemana(row.fecha);
    const feriado = feriadoEn(row.fecha);
    const celdaCtrl = 'bg-brand-50/30 dark:bg-brand-950/15';

    return (
        <tr
            className={cn('cursor-pointer hover:bg-surface-sunken', abierto && 'bg-brand-50 dark:bg-brand-950/40', !c.conDatos && 'text-slate-400 dark:text-slate-500')}
            onClick={onAbrir}
        >
            <td className="px-4 py-2 align-top whitespace-nowrap">
                <span className={cn('tabular-nums font-medium', c.conDatos && 'text-slate-900 dark:text-slate-100')}>{formatDate(row.fecha).slice(0, 5)}</span>
                <span className={cn('ml-1.5 text-xs', finde ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400')}>{diaSemana(row.fecha)}</span>
                {feriado && <span className="block max-w-[140px] truncate text-xs text-info-700 dark:text-info-300" title={feriado.nombre}>{seTrabaja(feriado) ? 'No laborable' : 'Feriado'}</span>}
            </td>

            {/* Registro */}
            <td className="px-3 py-2 align-top border-l border-border">
                {reg?.tramos.map((t, i) => <LineaTramo key={i} tramo={t} mostrarHoras={reg.tramos.length > 1} mostrarProyecto />)}
                {row.registro?.novedades?.map((n, i) => (
                    <span key={`n${i}`} className="block text-xs">
                        <span className="font-medium">{n.causa}</span>{n.horas > 0 ? ` · ${formatHoras(n.horas)} h` : ''}
                    </span>
                ))}
                {!row.registro && <span className="text-slate-400">—</span>}
            </td>
            <td className="px-3 py-2 align-top text-right"><Horas valor={reg ? reg.horas - reg.horasExtra : null} /></td>
            <td className="px-3 py-2 align-top text-right">{reg && reg.horasExtra > 0 ? <span className="font-semibold text-brand-700 dark:text-brand-300 tabular-nums">{formatHoras(reg.horasExtra)}</span> : <span className="text-slate-400">—</span>}</td>

            {/* GPS */}
            <td className="px-3 py-2 align-top border-l border-border">
                {row.gps ? row.gps.tramos.map((t, i) => (
                    <LineaTramo key={i} tramo={t} marcaIngreso={!!t.ingreso && ev.gpsMarcado.ingresos.includes(t.ingreso)} marcaEgreso={!!t.egreso && ev.gpsMarcado.egresos.includes(t.egreso)} />
                )) : <span className="text-slate-400">—</span>}
            </td>
            <td className="px-3 py-2 align-top text-right">
                <Horas valor={row.gps?.horas ?? null} />
                {ev.diferencia !== null && Math.abs(ev.diferencia) >= 0.01 && (
                    <span className={cn('block text-xs tabular-nums', ev.estado === 'diferencia' ? 'font-semibold text-warning-800 dark:text-warning-200' : 'text-slate-500 dark:text-slate-400')}>{formatDiferencia(ev.diferencia)}</span>
                )}
            </td>

            {/* Controlado */}
            <td className={cn('px-3 py-2 align-top border-l border-border', celdaCtrl)}>
                {c.controlado ? (
                    row.ajuste ? tramosAjuste(row.ajuste).map((t, i) => <LineaTramo key={i} tramo={t} />) : !c.novedad && <span className="text-slate-400">—</span>
                ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">{c.conDatos ? 'Según registro' : ''}</span>
                )}
                {c.novedad && <BadgeNovedad tipo={c.novedad.tipo} horas={c.novedad.horas} propuesta={!c.controlado} className="mt-0.5" />}
            </td>
            <td className={cn('px-3 py-2 align-top text-right', celdaCtrl)}><Horas valor={c.conDatos ? c.normales : null} fuerte={c.controlado} /></td>
            <td className={cn('px-3 py-2 align-top text-right', celdaCtrl)}><Horas valor={c.conDatos ? c.extra : null} fuerte={c.controlado} className={c.controlado && c.extra > 0 ? 'text-brand-700 dark:text-brand-300' : undefined} /></td>
            <td className={cn('px-3 py-2 align-top text-right', celdaCtrl)}><Horas valor={c.conDatos ? c.pagables : null} fuerte /></td>

            {/* Estado */}
            <td className="px-3 pr-4 py-2 align-top">
                <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap gap-1">
                        {!c.conDatos ? (
                            !finde && <span className="text-xs">Sin datos</span>
                        ) : c.controlado ? (
                            <Badge tone="success" dot>Controlado</Badge>
                        ) : (
                            <Badge tone="warning">Sin controlar</Badge>
                        )}
                        {ev.conDiferencia && <Badge tone={ev.estado === 'sin_gps' ? 'danger' : 'warning'}>{ESTADO_LABEL[ev.estado]}</Badge>}
                        {ev.corteDifiere && <Badge tone="warning">Corte difiere</Badge>}
                        {row.llegadaTarde ? (
                            <Badge tone="danger" dot>Llegada tarde +{row.llegadaTarde.minutos} min</Badge>
                        ) : ev.llegadaTardePosible ? (
                            <Badge tone="warning">¿Llegada tarde? +{ev.minutosTarde} min</Badge>
                        ) : null}
                    </div>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${c.controlado ? 'Editar control' : 'Controlar'} del ${formatDate(row.fecha)}`}
                        title={c.controlado ? 'Editar control' : c.conDatos ? 'Controlar jornada' : 'Marcar falta u otra novedad'}
                        onClick={e => { e.stopPropagation(); onAbrir(); }}
                    >
                        <PenLine />
                    </Button>
                </div>
                {c.observacion && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 max-w-[220px] truncate" title={c.observacion}>{c.observacion}</p>}
            </td>
        </tr>
    );
}
