'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardList, Clock, MapPin, Plus, Trash2, X } from 'lucide-react';
import { Button, Field, Textarea, useConfirmar } from '@/components/ui';
import { Drawer } from '@/components/ui/Drawer';
import { showToast } from '@/components/Toast';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/formatDate';
import {
    bloques,
    bloquesBase,
    bloquesCerrados,
    controlDia,
    diaSemana,
    evaluarFila,
    formatHoras,
    horasEntre,
    horasNovedadPorDefecto,
    horasTramos,
    JORNADA_HORAS,
    minutosEntre,
    NOVEDAD_INFO,
    NOVEDAD_TIPOS,
    novedadPropuesta,
    registroTrabajo,
    round2,
    tramosAjuste,
    validarTramos,
    type ControlHorarioRow,
    type NovedadTipo,
    type TramoHorario,
} from '@/lib/controlHorario';
import { BadgeNovedad, guardarDia, LineaTramo, quitarDia, type DiaGuardado } from './comun';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const TRAMO_VACIO: TramoHorario = { ingreso: '', egreso: '' };
const tramoCompleto = (t: TramoHorario) => HORA.test(t.ingreso) && HORA.test(t.egreso);

/** Sin la columna de tramos el ajuste es uno solo: del primer ingreso al último egreso. */
function unirSiHaceFalta(tramos: TramoHorario[], tramosDisponibles: boolean): TramoHorario[] {
    if (tramosDisponibles || tramos.length <= 1) return tramos.map(t => ({ ...t }));
    return [{ ingreso: tramos[0].ingreso, egreso: tramos[tramos.length - 1].egreso }];
}

interface SugerenciaTarde {
    esperada: string;
    llegada: string;
    minutos: number;
    fuente: string;
}

/**
 * Llegadas tarde posibles: al inicio de la jornada y, en una jornada cortada, a la vuelta de cada corte
 * (cuando la fichada GPS o el control tienen los mismos tramos que el registro).
 */
export function sugerenciasTarde(row: ControlHorarioRow): SugerenciaTarde[] {
    const reg = bloquesCerrados(registroTrabajo(row)?.tramos);
    const fuentes: { fuente: string; tramos: { ingreso: string }[] }[] = [];
    if (row.ajuste) fuentes.push({ fuente: 'control', tramos: tramosAjuste(row.ajuste) });
    if (row.gps) fuentes.push({ fuente: 'GPS', tramos: bloques(row.gps.tramos) });
    const out: SugerenciaTarde[] = [];
    for (const { fuente, tramos } of fuentes) {
        reg.forEach((r, i) => {
            if (i > 0 && tramos.length !== reg.length) return;
            const llegada = tramos[i]?.ingreso;
            const minutos = llegada ? minutosEntre(r.ingreso, llegada) : null;
            if (!llegada || minutos === null || minutos <= 0) return;
            if (out.some(s => s.esperada === r.ingreso && s.llegada === llegada)) return;
            out.push({ esperada: r.ingreso, llegada, minutos, fuente: reg.length > 1 ? `${fuente}, ${i === 0 ? 'ingreso' : `vuelta del corte ${i}`}` : fuente });
        });
    }
    return out;
}

const numero = (v: string) => {
    const n = Number(v.replace(',', '.'));
    return v.trim() === '' || !isFinite(n) ? null : n;
};

export default function ControlDiaPanel({
    row,
    tramosDisponibles,
    guardadoDisponible,
    onClose,
    onSaved,
    onNavegar,
    puedeAnterior,
    puedeSiguiente,
}: {
    row: ControlHorarioRow | null;
    tramosDisponibles: boolean;
    /** Las tablas de control están en la base (si no, se puede ver pero no guardar). */
    guardadoDisponible: boolean;
    onClose: () => void;
    onSaved: (dia: DiaGuardado | null) => void;
    onNavegar: (delta: number) => void;
    puedeAnterior: boolean;
    puedeSiguiente: boolean;
}) {
    const [noTrabajo, setNoTrabajo] = useState(false);
    const [tramos, setTramos] = useState<TramoHorario[]>([{ ...TRAMO_VACIO }]);
    const [extra, setExtra] = useState('0');
    const [novedad, setNovedad] = useState<NovedadTipo | ''>('');
    const [horasNovedad, setHorasNovedad] = useState('0');
    const [tarde, setTarde] = useState(false);
    const [esperada, setEsperada] = useState('');
    const [llegada, setLlegada] = useState('');
    const [observacion, setObservacion] = useState('');
    const [saving, setSaving] = useState(false);
    const [confirmar, dialogoConfirmar] = useConfirmar();

    // Estado inicial del formulario: lo controlado o, si no hay, lo que dicen el registro y la fichada
    useEffect(() => {
        if (!row) return;
        const c = controlDia(row);
        const base = bloquesBase(row);
        const reg = registroTrabajo(row);
        const propuesta = row.novedad ? null : novedadPropuesta(row);

        if (row.ajuste) {
            setTramos(unirSiHaceFalta(tramosAjuste(row.ajuste), tramosDisponibles));
            setNoTrabajo(false);
        } else {
            setTramos(base.length ? unirSiHaceFalta(base, tramosDisponibles) : [{ ...TRAMO_VACIO }]);
            // Una falta, un permiso o una carpeta sin horas trabajadas: no trabajó
            setNoTrabajo(!!row.novedad || (!reg && !!propuesta && !row.gps));
        }
        setExtra(String(row.ajuste ? c.extra : reg?.horasExtra ?? 0));

        const nov = row.novedad ? { tipo: row.novedad.tipo, horas: row.novedad.horasPagables } : propuesta;
        setNovedad(nov?.tipo ?? '');
        setHorasNovedad(String(nov?.horas ?? 0));

        const sug = sugerenciasTarde(row)[0];
        setTarde(!!row.llegadaTarde);
        setEsperada(row.llegadaTarde?.horaEsperada || sug?.esperada || reg?.ingreso || '');
        setLlegada(row.llegadaTarde?.horaLlegada || sug?.llegada || '');
        setObservacion(c.observacion || '');
    }, [row, tramosDisponibles]);

    const ev = useMemo(() => (row ? evaluarFila(row) : null), [row]);

    if (!row || !ev) return null;

    const reg = registroTrabajo(row);
    const control = controlDia(row);
    const tramosOk = tramos.every(tramoCompleto) && !validarTramos(tramos);
    const trabajadas = noTrabajo ? 0 : tramosOk ? horasTramos(tramos) : null;
    const extraNum = noTrabajo ? 0 : numero(extra);
    const normales = trabajadas !== null && extraNum !== null ? round2(trabajadas - extraNum) : null;
    const pagableNovedad = novedad ? NOVEDAD_INFO[novedad].pagable : false;
    const horasNovedadNum = novedad ? (pagableNovedad ? numero(horasNovedad) : 0) : 0;
    const minutosTarde = tarde && HORA.test(esperada) && HORA.test(llegada) ? minutosEntre(esperada, llegada) : null;
    const pagables = trabajadas !== null && horasNovedadNum !== null ? round2(trabajadas + horasNovedadNum) : null;

    const error = (() => {
        if (noTrabajo && !novedad) return 'Si no trabajó, marcá la novedad del día (falta, permiso, carpeta médica…).';
        if (!noTrabajo) {
            if (!tramos.every(tramoCompleto)) return 'Completá ingreso y egreso de cada tramo.';
            const e = validarTramos(tramos);
            if (e) return e;
        }
        if (extraNum === null || extraNum < 0) return 'Indicá cuántas horas extra (0 si no hubo).';
        if (trabajadas !== null && extraNum > trabajadas + 0.001) return 'Las horas extra no pueden ser más que las trabajadas.';
        if (pagableNovedad && (horasNovedadNum === null || horasNovedadNum < 0 || horasNovedadNum > 24)) return 'Indicá las horas pagables de la novedad (entre 0 y 24).';
        if (tarde && (minutosTarde === null || minutosTarde <= 0)) return 'La llegada tarde tiene que ser después de la hora en que tenía que entrar.';
        return null;
    })();

    const usar = (b: TramoHorario[]) => {
        setNoTrabajo(false);
        setTramos(unirSiHaceFalta(b, tramosDisponibles));
    };
    const setTramo = (i: number, campo: keyof TramoHorario, valor: string) =>
        setTramos(prev => prev.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));

    const elegirNovedad = (tipo: NovedadTipo | '') => {
        setNovedad(tipo);
        if (!tipo) return;
        const completar = Math.max(0, horasNovedadPorDefecto(tipo, row.fecha) - (reg && tipo !== 'falta' ? reg.horas : 0));
        setHorasNovedad(String(round2(completar)));
        // Una falta es de jornada completa; las demás, si no hay horas registradas (un permiso puede ser de unas horas)
        if (tipo === 'falta' || (!reg && !row.ajuste)) setNoTrabajo(true);
    };

    const guardar = async (siguiente: boolean) => {
        if (error || !guardadoDisponible) return;
        setSaving(true);
        try {
            const dia = await guardarDia(row, {
                tramos: noTrabajo ? [] : tramos,
                horasExtra: noTrabajo ? 0 : extraNum ?? 0,
                novedad: novedad ? { tipo: novedad, horasPagables: horasNovedadNum ?? 0 } : null,
                llegadaTarde: tarde ? { horaEsperada: esperada, horaLlegada: llegada } : null,
                observacion: observacion.trim() || null,
            });
            onSaved(dia);
            showToast('Jornada controlada', 'success');
            if (siguiente && puedeSiguiente) onNavegar(1);
            else if (siguiente) onClose();
        } catch (err: any) {
            showToast(err?.message || 'No se pudo guardar el control', 'error');
        } finally {
            setSaving(false);
        }
    };

    const quitar = async () => {
        const ok = await confirmar({
            title: 'Quitar el control de la jornada',
            message: 'Se borran el horario controlado, la novedad y la llegada tarde de este día. Vuelven a valer las horas del registro del operario.',
            confirmLabel: 'Quitar control',
        });
        if (!ok) return;
        setSaving(true);
        try {
            await quitarDia(row);
            onSaved(null);
            showToast('Control quitado', 'success');
        } catch (err: any) {
            showToast(err?.message || 'No se pudo quitar el control', 'error');
        } finally {
            setSaving(false);
        }
    };

    const bloquesReg = bloquesCerrados(reg?.tramos);
    const bloquesGps = row.gps?.abierta ? [] : bloquesCerrados(row.gps?.tramos);
    const sugerencias = sugerenciasTarde(row);
    const regExtra = reg?.horasExtra ?? 0;
    // Las horas cargadas no salen del horario cargado (registros superpuestos, sin egreso…)
    const registroNoCierra = !!reg && Math.abs(horasTramos(bloquesReg) - reg.horas) > 0.02;

    return (
        <>
            <Drawer
                isOpen={!!row}
                onClose={saving ? () => {} : onClose}
                size="lg"
                title={`${row.operatorName}`}
                subtitle={`Control de la jornada · ${diaSemana(row.fecha)} ${formatDate(row.fecha)}`}
                actions={
                    <>
                        <Button variant="ghost" size="icon-sm" aria-label="Día anterior" title="Día anterior" disabled={!puedeAnterior || saving} onClick={() => onNavegar(-1)}>
                            <ChevronLeft />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label="Día siguiente" title="Día siguiente" disabled={!puedeSiguiente || saving} onClick={() => onNavegar(1)}>
                            <ChevronRight />
                        </Button>
                    </>
                }
            >
                <div className="p-4 sm:p-5 space-y-4">
                    {/* Las tres fuentes */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]">
                        <Fuente titulo="Registro" ayuda="Lo que cargó el operario">
                            {reg ? (
                                <>
                                    {reg.tramos.map((t, i) => <LineaTramo key={i} tramo={t} mostrarHoras mostrarProyecto />)}
                                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                                        {formatHoras(reg.horas - regExtra)} normales · {formatHoras(regExtra)} extra
                                    </p>
                                </>
                            ) : (
                                <p className="text-slate-500 dark:text-slate-400">Sin horas registradas</p>
                            )}
                            {registroNoCierra && (
                                <p className="mt-1 text-xs font-normal text-warning-800 dark:text-warning-200">
                                    Cargó {formatHoras(reg!.horas)} h, pero sus horarios suman {formatHoras(horasTramos(bloquesReg))} h. Revisalo antes de guardar.
                                </p>
                            )}
                            {row.registro?.novedades?.map((n, i) => (
                                <p key={i} className="mt-1"><BadgeNovedad tipo={n.tipo} horas={n.horas || null} /> <span className="text-xs text-slate-500 dark:text-slate-400">({n.causa})</span></p>
                            ))}
                            {row.vacaciones && <p className="mt-1"><BadgeNovedad tipo="vacaciones" /></p>}
                            <Button variant="ghost" size="sm" icon={<ClipboardList />} className="mt-1 -ml-2" disabled={bloquesReg.length === 0} onClick={() => usar(bloquesReg)}>
                                Usar este horario
                            </Button>
                        </Fuente>
                        <Fuente titulo="Fichada GPS" ayuda="Lo que marcó el teléfono">
                            {row.gps ? (
                                <>
                                    {row.gps.tramos.map((t, i) => <LineaTramo key={i} tramo={t} mostrarHoras mostrarProyecto marcaIngreso={!!t.ingreso && ev.gpsMarcado.ingresos.includes(t.ingreso)} marcaEgreso={!!t.egreso && ev.gpsMarcado.egresos.includes(t.egreso)} />)}
                                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">{formatHoras(row.gps.horas)} h fichadas{row.gps.abierta ? ' · una sin cierre' : ''}</p>
                                </>
                            ) : (
                                <p className="text-slate-500 dark:text-slate-400">Sin fichada</p>
                            )}
                            <Button variant="ghost" size="sm" icon={<MapPin />} className="mt-1 -ml-2" disabled={bloquesGps.length === 0} onClick={() => usar(bloquesGps)}>
                                Usar este horario
                            </Button>
                        </Fuente>
                        <Fuente titulo="Controlado" ayuda={control.controlado ? `Guardado${control.controladoPor ? ` por ${control.controladoPor}` : ''}` : 'Todavía sin controlar'} destacado>
                            {control.controlado ? (
                                <>
                                    {row.ajuste ? tramosAjuste(row.ajuste).map((t, i) => <LineaTramo key={i} tramo={t} />) : <p>No trabajó</p>}
                                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">{formatHoras(control.normales)} normales · {formatHoras(control.extra)} extra</p>
                                    {control.novedad && <p className="mt-1"><BadgeNovedad tipo={control.novedad.tipo} horas={control.novedad.horas} /></p>}
                                </>
                            ) : (
                                <p className="text-slate-500 dark:text-slate-400">Si no se controla, para pagar valen las horas del registro.</p>
                            )}
                        </Fuente>
                    </div>

                    {/* Horario trabajado */}
                    <Seccion titulo="Horas trabajadas">
                        <label className="flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-200">
                            <input type="checkbox" className="w-4 h-4 accent-primary" checked={noTrabajo} onChange={e => setNoTrabajo(e.target.checked)} />
                            No trabajó este día
                        </label>
                        {!noTrabajo && (
                            <div className="space-y-2">
                                {tramos.map((t, i) => (
                                    <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-3 items-start">
                                        <Field label={tramos.length > 1 ? `Ingreso tramo ${i + 1}` : 'Ingreso'} htmlFor={`ctrl-ingreso-${i}`} required>
                                            <input id={`ctrl-ingreso-${i}`} type="time" className="input tabular-nums" value={t.ingreso} onChange={e => setTramo(i, 'ingreso', e.target.value)} />
                                        </Field>
                                        <Field
                                            label={tramos.length > 1 ? `Egreso tramo ${i + 1}` : 'Egreso'}
                                            htmlFor={`ctrl-egreso-${i}`}
                                            required
                                            hint={tramoCompleto(t) && t.ingreso !== t.egreso ? `${formatHoras(horasEntre(t.ingreso, t.egreso))} h` : undefined}
                                        >
                                            <input id={`ctrl-egreso-${i}`} type="time" className="input tabular-nums" value={t.egreso} onChange={e => setTramo(i, 'egreso', e.target.value)} />
                                        </Field>
                                        {tramos.length > 1 ? (
                                            <Button variant="ghost" size="icon" aria-label={`Quitar tramo ${i + 1}`} title="Quitar tramo" className="mt-6" onClick={() => setTramos(prev => prev.filter((_, j) => j !== i))}>
                                                <X />
                                            </Button>
                                        ) : (
                                            <span className="w-9" aria-hidden="true" />
                                        )}
                                    </div>
                                ))}
                                {tramosDisponibles && (
                                    <Button variant="ghost" size="sm" icon={<Plus />} className="-ml-2" disabled={tramos.length >= 6} onClick={() => setTramos(prev => [...prev, { ...TRAMO_VACIO }])}>
                                        Agregar tramo (jornada cortada)
                                    </Button>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3 items-start pt-1">
                                    <Field label="De esas, horas extra" htmlFor="ctrl-extra" required hint={normales !== null ? `${formatHoras(Math.max(0, normales))} h normales` : undefined}>
                                        <input id="ctrl-extra" type="number" inputMode="decimal" step="0.25" min="0" className="input tabular-nums" value={extra} onChange={e => setExtra(e.target.value)} />
                                    </Field>
                                    <div className="flex flex-wrap gap-1.5 sm:pt-6">
                                        <Button variant={extraNum === regExtra ? 'secondary' : 'ghost'} size="sm" onClick={() => setExtra(String(regExtra))}>
                                            Las del registro ({formatHoras(regExtra)} h)
                                        </Button>
                                        {trabajadas !== null && trabajadas > JORNADA_HORAS && (
                                            <Button variant="ghost" size="sm" onClick={() => setExtra(String(round2(trabajadas - JORNADA_HORAS)))}>
                                                Lo que pasa de {JORNADA_HORAS} h ({formatHoras(trabajadas - JORNADA_HORAS)} h)
                                            </Button>
                                        )}
                                        <Button variant="ghost" size="sm" onClick={() => setExtra('0')}>Sin extras</Button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </Seccion>

                    {/* Novedad */}
                    <Seccion titulo="Novedad del día">
                        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Novedad del día">
                            {(['', ...NOVEDAD_TIPOS] as (NovedadTipo | '')[]).map(t => (
                                <button
                                    key={t || 'ninguna'}
                                    type="button"
                                    role="radio"
                                    aria-checked={novedad === t}
                                    onClick={() => elegirNovedad(t)}
                                    className={cn(
                                        'btn btn-sm',
                                        novedad === t ? 'btn-secondary ring-2 ring-ring' : 'btn-ghost border border-border'
                                    )}
                                >
                                    {t ? NOVEDAD_INFO[t].label : 'Ninguna'}
                                </button>
                            ))}
                        </div>
                        {novedad && (
                            <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3 items-start">
                                {pagableNovedad ? (
                                    <Field label="Horas pagables" htmlFor="ctrl-horas-novedad" required hint={`Jornada: ${JORNADA_HORAS} h`}>
                                        <input id="ctrl-horas-novedad" type="number" inputMode="decimal" step="0.25" min="0" max="24" className="input tabular-nums" value={horasNovedad} onChange={e => setHorasNovedad(e.target.value)} />
                                    </Field>
                                ) : (
                                    <p className="text-[13px] text-slate-600 dark:text-slate-300 sm:col-span-2">{NOVEDAD_INFO[novedad].label}: 0 horas pagables.</p>
                                )}
                            </div>
                        )}
                    </Seccion>

                    {/* Llegada tarde */}
                    <Seccion titulo="Llegada tarde">
                        <label className="flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-200">
                            <input type="checkbox" className="w-4 h-4 accent-primary" checked={tarde} onChange={e => setTarde(e.target.checked)} />
                            Llegó tarde
                            {!tarde && ev.llegadaTardePosible && (
                                <span className="text-xs text-warning-700 dark:text-warning-300">· la fichada GPS entró {ev.minutosTarde} min después del registro</span>
                            )}
                        </label>
                        {tarde && (
                            <>
                                {sugerencias.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-caption text-slate-500 dark:text-slate-400">Usar:</span>
                                        {sugerencias.map(s => (
                                            <Button key={`${s.esperada}-${s.llegada}`} variant={s.esperada === esperada && s.llegada === llegada ? 'secondary' : 'ghost'} size="sm" onClick={() => { setEsperada(s.esperada); setLlegada(s.llegada); }}>
                                                <span className="tabular-nums">{s.esperada} → {s.llegada}</span>
                                                <span className="text-slate-500 dark:text-slate-400">+{s.minutos} min ({s.fuente})</span>
                                            </Button>
                                        ))}
                                    </div>
                                )}
                                <div className="grid grid-cols-2 gap-3">
                                    <Field label="Tenía que entrar" htmlFor="ctrl-esperada" required>
                                        <input id="ctrl-esperada" type="time" className="input tabular-nums" value={esperada} onChange={e => setEsperada(e.target.value)} />
                                    </Field>
                                    <Field label="Llegó" htmlFor="ctrl-llegada" required hint={minutosTarde !== null && minutosTarde > 0 ? `${minutosTarde} min tarde` : undefined}>
                                        <input id="ctrl-llegada" type="time" className="input tabular-nums" value={llegada} onChange={e => setLlegada(e.target.value)} />
                                    </Field>
                                </div>
                            </>
                        )}
                    </Seccion>

                    <Textarea
                        label="Observación"
                        hint="Opcional. Sale en el informe y en el Excel."
                        value={observacion}
                        maxLength={500}
                        onChange={e => setObservacion(e.target.value)}
                        placeholder="Ej.: olvidó fichar la salida; confirmado con el supervisor de obra"
                    />

                    {/* Resumen y acciones */}
                    <div className="surface p-3 space-y-3 sticky bottom-0">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[13px]">
                            <Resumen label="Normales" valor={noTrabajo ? 0 : normales} />
                            <Resumen label="Extra" valor={noTrabajo ? 0 : extraNum} />
                            <Resumen label={novedad ? NOVEDAD_INFO[novedad].label : 'Novedad'} valor={novedad ? horasNovedadNum : null} />
                            <Resumen label="Total a pagar" valor={pagables} fuerte />
                        </div>
                        {error && <p className="text-[13px] text-danger-700 dark:text-danger-300" role="alert">{error}</p>}
                        {!guardadoDisponible && (
                            <p className="text-[13px] text-warning-800 dark:text-warning-200">Para guardar controles falta aplicar la migración del control horario en la base.</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                            {control.controlado && (
                                <Button variant="danger-ghost" icon={<Trash2 />} onClick={quitar} disabled={saving} className="mr-auto">
                                    Quitar control
                                </Button>
                            )}
                            <Button variant="secondary" onClick={onClose} disabled={saving} className={cn(!control.controlado && 'mr-auto')}>Cancelar</Button>
                            <Button variant="secondary" onClick={() => guardar(false)} disabled={!!error || saving || !guardadoDisponible}>Guardar</Button>
                            <Button icon={<Clock />} onClick={() => guardar(true)} isLoading={saving} disabled={!!error || !guardadoDisponible}>
                                {puedeSiguiente ? 'Guardar y siguiente día' : 'Guardar y cerrar'}
                            </Button>
                        </div>
                    </div>
                </div>
            </Drawer>
            {dialogoConfirmar}
        </>
    );
}

function Fuente({ titulo, ayuda, destacado = false, children }: { titulo: string; ayuda: string; destacado?: boolean; children: React.ReactNode }) {
    return (
        <div className={cn('rounded-xl border p-3 bg-card', destacado ? 'border-brand-300 dark:border-brand-700' : 'border-border')}>
            <p className={cn('text-xs font-semibold uppercase tracking-wide', destacado ? 'text-brand-700 dark:text-brand-300' : 'text-slate-600 dark:text-slate-300')}>{titulo}</p>
            <p className="text-caption text-slate-500 dark:text-slate-400 mb-1.5">{ayuda}</p>
            <div className="font-medium text-slate-900 dark:text-slate-100">{children}</div>
        </div>
    );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
    return (
        <section className="surface p-4 space-y-3">
            <h3 className="text-[13px] font-semibold text-slate-900 dark:text-slate-50">{titulo}</h3>
            {children}
        </section>
    );
}

function Resumen({ label, valor, fuerte = false }: { label: string; valor: number | null; fuerte?: boolean }) {
    return (
        <div className={cn('rounded-lg px-3 py-2', fuerte ? 'bg-brand-50 dark:bg-brand-950/40' : 'bg-surface-sunken')}>
            <p className="text-caption text-slate-500 dark:text-slate-400 truncate">{label}</p>
            <p className={cn('tabular-nums font-semibold', fuerte ? 'text-brand-800 dark:text-brand-200 text-base' : 'text-slate-900 dark:text-slate-50')}>
                {valor === null ? '—' : `${formatHoras(valor)} h`}
            </p>
        </div>
    );
}
