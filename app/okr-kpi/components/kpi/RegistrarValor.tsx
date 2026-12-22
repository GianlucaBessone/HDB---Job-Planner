'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { Button, Dialog, EstadoCumplimiento, ErrorState, Field, Input, LoadingState, PersonaSelect, Select, Textarea, type PersonaOpcion } from '@/components/ui';
import { cn } from '@/lib/cn';
import { ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import {
    adornoValor,
    calcularCumplimiento,
    errorDeValor,
    explicarCumplimiento,
    formatearValor,
    parsearNumero,
    redondearValor,
    textoObjetivo,
    umbralRiesgo,
} from '@/lib/okr/indicadores';
import { periodosParaRegistrar } from '@/lib/okr/periodos';
import type { DetalleKpi, KpiFila, RegistroFila } from '@/lib/okr/tipos';
import { fechaCorta, fechaHora } from '../okr/formato';
import { hoyLocal, responsablePropuesto, sumarDias } from '../planes/formatoPlan';

interface Anterior {
    id: string;
    valor: number;
    usuario: string | null;
    fecha: string;
}

/**
 * Registrar el valor de un indicador en un período. Muestra el último valor y el objetivo, sugiere el período
 * pendiente, adelanta si cumple y, si el período ya tiene un valor, avisa que lo reemplaza (el anterior queda en el
 * historial). Un valor que no cumple pide observaciones y permite abrir un plan de acción en el mismo paso.
 */
export default function RegistrarValor({
    kpi,
    usuario,
    personas,
    onCerrar,
    onRegistrado,
}: {
    kpi: KpiFila | null;
    usuario: string | null;
    personas: PersonaOpcion[];
    onCerrar: () => void;
    onRegistrado: (fila: KpiFila, mensaje: string) => void;
}) {
    const abierto = !!kpi;
    const [registros, setRegistros] = useState<RegistroFila[] | null>(null);
    const [errorCarga, setErrorCarga] = useState<string | null>(null);
    const [periodo, setPeriodo] = useState('');
    const [valor, setValor] = useState('');
    const [observaciones, setObservaciones] = useState('');
    const [conPlan, setConPlan] = useState(false);
    const [plan, setPlan] = useState({ descripcion: '', responsableId: '', fechaCompromiso: '', prioridad: 'alta' });
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
    const [conflictos, setConflictos] = useState<Record<string, Anterior>>({});
    const [guardando, setGuardando] = useState(false);

    const cargar = async (k: KpiFila) => {
        setErrorCarga(null);
        setRegistros(null);
        try {
            const r = await fetch(`/api/okr-kpi/kpi/${k.id}`);
            const json = await r.json().catch(() => null);
            if (!r.ok) throw new Error(json?.error || 'No se pudo leer el indicador');
            setRegistros((json as DetalleKpi).registros);
        } catch (e) {
            setErrorCarga(e instanceof Error ? e.message : 'No se pudo leer el indicador');
        }
    };

    const periodos = useMemo(() => (kpi ? periodosParaRegistrar(kpi.frecuencia, new Date(), ZONA_HORARIA_PREDETERMINADA, 12) : []), [kpi]);

    useEffect(() => {
        if (!kpi) return;
        setValor('');
        setObservaciones('');
        setConPlan(false);
        setPlan({ descripcion: '', responsableId: responsablePropuesto(kpi), fechaCompromiso: sumarDias(hoyLocal(), 30), prioridad: 'alta' });
        setErrores({});
        setErrorGeneral(null);
        setConflictos({});
        setPeriodo(kpi.pendiente?.clave ?? periodos[0]?.clave ?? '');
        cargar(kpi);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kpi]);

    // El valor vigente de cada período (o el que otra persona acaba de cargar).
    const vigentes = useMemo(() => {
        const m = new Map<string, Anterior>();
        (registros ?? []).filter(r => r.estado === 'vigente').forEach(r => m.set(r.periodo, { id: r.id, valor: r.valor, usuario: r.usuario, fecha: r.fecha }));
        Object.entries(conflictos).forEach(([p, a]) => m.set(p, a));
        return m;
    }, [registros, conflictos]);

    if (!kpi) return <Dialog open={false} onClose={onCerrar} title="" />;

    const formato = kpi;
    const adorno = adornoValor(formato);
    const numero = parsearNumero(valor);
    const errorNumero = valor.trim() === '' ? null : numero === null ? 'Escribí un número' : errorDeValor(numero, kpi.tipoValor);
    const cumplimiento = numero !== null && !errorNumero ? calcularCumplimiento(redondearValor(numero), kpi) : null;
    const noCumple = cumplimiento?.estado === 'No Cumple';
    const cargaManualDeAutomatico = kpi.automatico;
    const pideObservacion = noCumple || cargaManualDeAutomatico;
    const anterior = vigentes.get(periodo) ?? null;
    const elegido = periodos.find(p => p.clave === periodo);
    const umbral = kpi.sentido === 'rango' ? null : umbralRiesgo(kpi);

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (!periodo) errs.periodo = 'Elegí el período';
        if (valor.trim() === '') errs.valor = 'Escribí el valor';
        else if (errorNumero) errs.valor = errorNumero;
        if (pideObservacion && observaciones.trim().length < 5) {
            errs.observaciones = cargaManualDeAutomatico ? 'Contá por qué se carga a mano (al menos 5 caracteres)' : 'El valor no cumple: contá brevemente por qué (al menos 5 caracteres)';
        }
        if (conPlan && noCumple) {
            if (plan.descripcion.trim().length < 5) errs.plan = 'Describí la acción (al menos 5 caracteres)';
            if (!plan.responsableId) errs.planResponsable = 'Elegí el responsable';
            if (!plan.fechaCompromiso) errs.planFecha = 'Indicá la fecha de compromiso';
            else if (plan.fechaCompromiso < hoyLocal()) errs.planFecha = 'La fecha de compromiso no puede ser anterior a hoy';
        }
        setErrores(errs);
        if (Object.keys(errs).length > 0 || numero === null) return;

        setGuardando(true);
        setErrorGeneral(null);
        try {
            const r = await fetch(`/api/okr-kpi/kpi/${kpi.id}/medicion`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    periodo,
                    valor: numero,
                    observaciones: observaciones.trim() || null,
                    reemplazaId: anterior?.id ?? null,
                    plan: conPlan && noCumple ? { descripcion: plan.descripcion.trim(), responsableId: plan.responsableId, fechaCompromiso: plan.fechaCompromiso, prioridad: plan.prioridad } : null,
                }),
            });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                if (r.status === 409 && json?.conflicto) {
                    // Otra persona lo cargó mientras tanto: se muestra su valor y el próximo intento lo reemplaza.
                    setConflictos(c => ({ ...c, [periodo]: json.conflicto }));
                }
                if (json?.campo) setErrores(prev => ({ ...prev, [json.campo]: json.error }));
                else setErrorGeneral(json?.error || 'No se pudo registrar el valor');
                return;
            }
            const etiqueta = elegido?.etiqueta ?? periodo;
            onRegistrado(
                json.kpi as KpiFila,
                `${kpi.codigoKpi}: ${etiqueta} ${json.reemplazado ? 'corregido' : 'registrado'}${json.plan ? ' con un plan de acción' : ''}`
            );
        } catch {
            setErrorGeneral('No se pudo conectar con el servidor. Probá de nuevo.');
        } finally {
            setGuardando(false);
        }
    };

    const hoy = new Date().toISOString();

    return (
        <Dialog
            open={abierto}
            onClose={onCerrar}
            dismissible={!guardando}
            size="lg"
            title={`Registrar ${kpi.codigoKpi}`}
            description={kpi.nombre}
            footer={
                <>
                    <p className="mr-auto text-xs text-muted-foreground">
                        Queda registrado a nombre de {usuario ?? 'tu usuario'} el {fechaCorta(hoy)}.
                    </p>
                    <Button variant="ghost" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="registrar-valor" isLoading={guardando} disabled={!registros}>
                        {anterior ? 'Reemplazar valor' : 'Registrar'}
                    </Button>
                </>
            }
        >
            {/* Contexto: lo que hace falta para cargar sin abrir otra pantalla. */}
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 rounded-lg border border-border bg-surface-sunken px-3 py-2.5 mb-4 text-sm">
                <div>
                    <dt className="text-xs text-muted-foreground">Último valor</dt>
                    <dd className="font-medium tabular-nums text-foreground">
                        {kpi.ultimoValor === null ? '—' : formatearValor(kpi.ultimoValor, formato)}
                        {kpi.ultimoPeriodo && <span className="block text-xs font-normal text-muted-foreground">{kpi.ultimoPeriodo.etiqueta}</span>}
                    </dd>
                </div>
                <div>
                    <dt className="text-xs text-muted-foreground">Objetivo</dt>
                    <dd className="font-medium tabular-nums text-foreground">
                        {textoObjetivo(kpi, formato)}
                        {umbral !== null && <span className="block text-xs font-normal text-muted-foreground">Riesgo hasta {formatearValor(umbral, formato)}</span>}
                    </dd>
                </div>
                <div>
                    <dt className="text-xs text-muted-foreground">Frecuencia</dt>
                    <dd className="text-foreground">{kpi.frecuencia}</dd>
                </div>
                <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">Responsable</dt>
                    <dd className="truncate text-foreground" title={kpi.responsableCarga?.nombreCompleto}>{kpi.responsableCarga?.nombreCompleto ?? 'Sin asignar'}</dd>
                </div>
            </dl>

            {cargaManualDeAutomatico && (
                <p className="mb-3 flex items-start gap-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-800 dark:border-warning-800/60 dark:bg-warning-950/40 dark:text-warning-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    Este indicador se actualiza desde {kpi.dataset ? `el dataset ${kpi.dataset.codigoDataset}` : 'un dataset'}. La carga a mano queda marcada y necesita una observación.
                </p>
            )}

            {errorCarga ? (
                <ErrorState description={errorCarga} onRetry={() => cargar(kpi)} />
            ) : !registros ? (
                <LoadingState label="Cargando registros…" />
            ) : (
                <form id="registrar-valor" onSubmit={guardar} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                    <Select
                        label="Período"
                        required
                        value={periodo}
                        onChange={e => {
                            setPeriodo(e.target.value);
                            setErrores(prev => ({ ...prev, periodo: '' }));
                        }}
                        error={errores.periodo}
                    >
                        {periodos.map((p, i) => {
                            const v = vigentes.get(p.clave);
                            const nota = v ? `registrado: ${formatearValor(v.valor, formato)}` : i === 0 ? 'en curso' : kpi.pendiente?.clave === p.clave ? 'pendiente' : 'sin registrar';
                            return <option key={p.clave} value={p.clave}>{p.etiqueta} · {nota}</option>;
                        })}
                    </Select>

                    <Field label="Valor" required htmlFor="registrar-valor-numero" error={errores.valor}>
                        <div className={cn('input flex items-center gap-1.5 p-0 pr-3 focus-within:ring-2 focus-within:ring-ring', errores.valor && 'border-danger-500')}>
                            {adorno.prefijo && <span className="pl-3 text-sm text-muted-foreground" aria-hidden="true">{adorno.prefijo}</span>}
                            <input
                                id="registrar-valor-numero"
                                className="min-w-0 flex-1 bg-transparent px-3 py-2 text-right tabular-nums outline-none"
                                inputMode="decimal"
                                autoComplete="off"
                                value={valor}
                                onChange={e => {
                                    setValor(e.target.value);
                                    setErrores(prev => ({ ...prev, valor: '' }));
                                }}
                                aria-invalid={!!errores.valor}
                                aria-describedby={errores.valor ? 'registrar-valor-numero-error' : undefined}
                                placeholder={kpi.tipoValor === 'entero' ? '0' : '0,00'}
                                data-autofocus
                            />
                            {adorno.sufijo && <span className="text-sm text-muted-foreground" aria-hidden="true">{adorno.sufijo}</span>}
                        </div>
                    </Field>

                    {anterior && (
                        <p className="sm:col-span-2 flex items-start gap-2 rounded-lg border border-info-200 bg-info-50 px-3 py-2 text-sm text-info-800 dark:border-info-800/60 dark:bg-info-950/40 dark:text-info-200" role="status">
                            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                                {elegido?.etiqueta ?? periodo} ya tiene {formatearValor(anterior.valor, formato)}
                                {anterior.usuario ? `, registrado por ${anterior.usuario}` : ''} el {fechaHora(anterior.fecha)}. Al guardar se reemplaza; el valor anterior queda en el historial.
                            </span>
                        </p>
                    )}

                    <div className="sm:col-span-2 min-h-[1.5rem] text-sm" aria-live="polite">
                        {cumplimiento && numero !== null && (
                            <span className="flex flex-wrap items-center gap-2">
                                <EstadoCumplimiento estado={cumplimiento.estado} />
                                <span className="text-muted-foreground">{explicarCumplimiento(redondearValor(numero), kpi, formato)}.</span>
                            </span>
                        )}
                    </div>

                    <div className="sm:col-span-2">
                        <Textarea
                            label="Observaciones"
                            required={pideObservacion}
                            rows={2}
                            value={observaciones}
                            onChange={e => {
                                setObservaciones(e.target.value);
                                setErrores(prev => ({ ...prev, observaciones: '' }));
                            }}
                            error={errores.observaciones}
                            hint={noCumple ? 'Qué pasó en el período: queda con el registro para la revisión.' : 'Opcional: el origen del dato o lo que explique el valor.'}
                            maxLength={2000}
                        />
                    </div>

                    {noCumple && (
                        <div className="sm:col-span-2 rounded-lg border border-border p-3 space-y-3">
                            <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
                                <input type="checkbox" checked={conPlan} onChange={e => setConPlan(e.target.checked)} className="accent-[rgb(var(--primary))]" />
                                Abrir un plan de acción por este desvío
                            </label>
                            {conPlan && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                                    <div className="sm:col-span-2">
                                        <Textarea
                                            label="Acción"
                                            required
                                            rows={2}
                                            value={plan.descripcion}
                                            onChange={e => {
                                                setPlan(p => ({ ...p, descripcion: e.target.value }));
                                                setErrores(prev => ({ ...prev, plan: '' }));
                                            }}
                                            error={errores.plan}
                                            placeholder="Qué se va a hacer para corregirlo"
                                            maxLength={2000}
                                        />
                                    </div>
                                    <PersonaSelect
                                        label="Responsable"
                                        required
                                        personas={personas}
                                        value={plan.responsableId}
                                        onChange={(id: string) => {
                                            setPlan(p => ({ ...p, responsableId: id }));
                                            setErrores(prev => ({ ...prev, planResponsable: '' }));
                                        }}
                                        error={errores.planResponsable}
                                        allowClear={false}
                                    />
                                    <Input
                                        label="Fecha de compromiso"
                                        required
                                        type="date"
                                        value={plan.fechaCompromiso}
                                        min={hoyLocal()}
                                        onChange={e => {
                                            setPlan(p => ({ ...p, fechaCompromiso: e.target.value }));
                                            setErrores(prev => ({ ...prev, planFecha: '' }));
                                        }}
                                        error={errores.planFecha}
                                    />
                                    <p className="sm:col-span-2 text-xs text-muted-foreground">La causa del plan es la observación de arriba. El seguimiento sigue en Planes de acción.</p>
                                </div>
                            )}
                        </div>
                    )}

                    {errorGeneral && <p className="sm:col-span-2 field-error" role="alert">{errorGeneral}</p>}
                </form>
            )}
        </Dialog>
    );
}
