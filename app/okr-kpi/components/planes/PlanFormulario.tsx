'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { Button, Dialog, Input, PersonaSelect, Select, Textarea, type PersonaOpcion } from '@/components/ui';
import { PRIORIDADES_PLAN, type PrioridadPlan } from '@/lib/okr/planes';
import type { KpiFila, PlanFila } from '@/lib/okr/tipos';
import { ETIQUETA_PRIORIDAD, hoyLocal, responsablePropuesto, sumarDias, textoDesvioKpi, textoRegistro } from './formatoPlan';

interface Valores {
    kpiId: string;
    descripcion: string;
    causa: string;
    responsableId: string;
    fechaCompromiso: string;
    prioridad: PrioridadPlan;
}

/**
 * Alta o edición de un plan de acción. El alta nace de un indicador (fijo, o elegido entre los activos) y, si tiene un
 * desvío, queda vinculada al registro que no cumplió. Responsable y fecha de compromiso son obligatorios.
 */
export default function PlanFormulario({
    abierto,
    plan,
    kpi,
    kpis,
    personas,
    onCerrar,
    onGuardado,
}: {
    abierto: boolean;
    /** Edición. */
    plan?: PlanFila | null;
    /** Alta desde un indicador. Sin él, se elige de `kpis`. */
    kpi?: KpiFila | null;
    kpis?: KpiFila[];
    personas: PersonaOpcion[];
    onCerrar: () => void;
    onGuardado: (plan: PlanFila, nuevo: boolean) => void;
}) {
    const edicion = !!plan;
    const hoy = hoyLocal();
    const [v, setV] = useState<Valores>({ kpiId: '', descripcion: '', causa: '', responsableId: '', fechaCompromiso: '', prioridad: 'media' });
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    // Indicadores para elegir: los activos, primero los que tienen un desvío sin tratar.
    const opciones = useMemo(
        () => (kpis ?? [])
            .filter(k => k.estado === 'Activo')
            .sort((a, b) => Number(b.desvioSinTratar) - Number(a.desvioSinTratar) || a.codigoKpi.localeCompare(b.codigoKpi)),
        [kpis]
    );
    const elegido = kpi ?? opciones.find(k => k.id === v.kpiId) ?? null;

    useEffect(() => {
        if (!abierto) return;
        setErrores({});
        setErrorGeneral(null);
        if (plan) {
            setV({
                kpiId: plan.kpi.id,
                descripcion: plan.accion,
                causa: plan.causa ?? '',
                responsableId: plan.responsable?.id ?? '',
                fechaCompromiso: plan.fechaCompromiso ?? '',
                prioridad: plan.prioridad,
            });
        } else {
            setV({
                kpiId: kpi?.id ?? '',
                descripcion: '',
                causa: '',
                responsableId: kpi ? responsablePropuesto(kpi) : '',
                fechaCompromiso: sumarDias(hoy, 30),
                prioridad: kpi?.desvio?.estado === 'No Cumple' ? 'alta' : 'media',
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [abierto, plan?.id, kpi?.id]);

    const poner = (campo: keyof Valores, valor: string) => {
        setV(prev => ({ ...prev, [campo]: valor }));
        setErrores(prev => ({ ...prev, [campo]: '' }));
    };

    const elegirKpi = (id: string) => {
        const k = opciones.find(x => x.id === id);
        setV(prev => ({
            ...prev,
            kpiId: id,
            responsableId: prev.responsableId || (k ? responsablePropuesto(k) : ''),
            prioridad: k?.desvio?.estado === 'No Cumple' ? 'alta' : prev.prioridad,
        }));
        setErrores(prev => ({ ...prev, kpiId: '' }));
    };

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (!edicion && !v.kpiId) errs.kpiId = 'Elegí el indicador';
        if (v.descripcion.trim().length < 5) errs.descripcion = 'Describí la acción (al menos 5 caracteres)';
        if (!v.responsableId) errs.responsableId = 'Elegí el responsable';
        if (!v.fechaCompromiso) errs.fechaCompromiso = 'Indicá la fecha de compromiso';
        else if (v.fechaCompromiso < hoy && v.fechaCompromiso !== plan?.fechaCompromiso) errs.fechaCompromiso = 'La fecha de compromiso no puede ser anterior a hoy';
        setErrores(errs);
        if (Object.keys(errs).length > 0) return;

        setGuardando(true);
        setErrorGeneral(null);
        try {
            const cuerpo = {
                descripcion: v.descripcion.trim(),
                causa: v.causa.trim() || null,
                responsableId: v.responsableId,
                fechaCompromiso: v.fechaCompromiso,
                prioridad: v.prioridad,
                ...(edicion ? {} : { kpiId: v.kpiId, kpiRegistroId: elegido?.desvio?.registroId ?? null }),
            };
            const r = await fetch(edicion ? `/api/okr-kpi/planes-accion/${plan!.id}` : '/api/okr-kpi/planes-accion', {
                method: edicion ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cuerpo),
            });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                setErrorGeneral(json?.error || 'No se pudo guardar el plan');
                return;
            }
            onGuardado(json as PlanFila, !edicion);
        } catch {
            setErrorGeneral('No se pudo conectar con el servidor. Probá de nuevo.');
        } finally {
            setGuardando(false);
        }
    };

    const desvio = edicion ? null : elegido?.desvio ?? null;

    return (
        <Dialog
            open={abierto}
            onClose={onCerrar}
            dismissible={!guardando}
            size="lg"
            icon={<ClipboardCheck className="w-[18px] h-[18px]" />}
            title={edicion ? 'Editar plan de acción' : 'Nuevo plan de acción'}
            description={edicion ? `${plan!.kpi.codigoKpi} · ${plan!.kpi.nombre}` : 'Qué se va a hacer para corregir el desvío, quién responde y para cuándo.'}
            footer={
                <>
                    <Button variant="secondary" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="plan-formulario" isLoading={guardando}>{edicion ? 'Guardar' : 'Crear plan'}</Button>
                </>
            }
        >
            <form id="plan-formulario" onSubmit={guardar} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                {!edicion && (
                    <div className="sm:col-span-2">
                        {kpi ? (
                            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                                <div className="font-medium text-foreground"><span className="font-mono text-xs text-muted-foreground">{kpi.codigoKpi}</span> {kpi.nombre}</div>
                            </div>
                        ) : (
                            <Select label="Indicador" required value={v.kpiId} onChange={e => elegirKpi(e.target.value)} error={errores.kpiId}>
                                <option value="">Elegí un indicador…</option>
                                {opciones.map(k => (
                                    <option key={k.id} value={k.id}>{k.codigoKpi} · {k.nombre}{k.desvioSinTratar ? ' · desvío sin tratar' : ''}</option>
                                ))}
                            </Select>
                        )}
                        {elegido && (
                            <p className="mt-1.5 text-xs text-muted-foreground">
                                {desvio
                                    ? <>Desvío: <span className="font-medium text-danger-700 dark:text-danger-400">{textoDesvioKpi(desvio, elegido)}</span>. El plan queda vinculado a ese registro.</>
                                    : elegido.ultimoPeriodo
                                        ? <>Sin desvío en el último período ({elegido.ultimoValor !== null ? textoRegistro({ etiqueta: elegido.ultimoPeriodo.etiqueta, valor: elegido.ultimoValor }, elegido) : elegido.ultimoPeriodo.etiqueta}): queda como plan de mejora.</>
                                        : 'El indicador todavía no tiene registros: queda como plan de mejora.'}
                            </p>
                        )}
                    </div>
                )}

                <div className="sm:col-span-2">
                    <Textarea
                        label="Acción"
                        required
                        rows={3}
                        value={v.descripcion}
                        onChange={e => poner('descripcion', e.target.value)}
                        error={errores.descripcion}
                        placeholder="Qué se va a hacer para corregirlo"
                        maxLength={2000}
                    />
                </div>
                <div className="sm:col-span-2">
                    <Textarea
                        label="Causa"
                        rows={2}
                        value={v.causa}
                        onChange={e => poner('causa', e.target.value)}
                        hint="Por qué se produjo el desvío. Ayuda a que la acción ataque la causa y no el síntoma."
                        maxLength={2000}
                    />
                </div>
                <PersonaSelect
                    label="Responsable"
                    required
                    personas={personas}
                    value={v.responsableId}
                    onChange={(id: string) => poner('responsableId', id)}
                    error={errores.responsableId}
                    allowClear={false}
                    hint="Recibe el aviso y lo ve en Mis tareas."
                />
                <Input
                    label="Fecha de compromiso"
                    required
                    type="date"
                    value={v.fechaCompromiso}
                    min={hoy}
                    onChange={e => poner('fechaCompromiso', e.target.value)}
                    error={errores.fechaCompromiso}
                />
                <Select label="Prioridad" value={v.prioridad} onChange={e => poner('prioridad', e.target.value)}>
                    {PRIORIDADES_PLAN.map(p => <option key={p} value={p}>{ETIQUETA_PRIORIDAD[p]}</option>)}
                </Select>

                {errorGeneral && <p className="sm:col-span-2 field-error" role="alert">{errorGeneral}</p>}
            </form>
        </Dialog>
    );
}
