'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, TrendingUp } from 'lucide-react';
import { BarraAvance, Button, Dialog, EstadoCumplimiento, Field, Input, Textarea } from '@/components/ui';
import { cn } from '@/lib/cn';
import { PERIODOS_EFICACIA } from '@/lib/okr/planes';
import type { PlanFila } from '@/lib/okr/tipos';
import { formatearValor } from '@/lib/okr/indicadores';
import { hoyLocal } from './formatoPlan';

/** POST a una acción del plan; devuelve la fila nueva o el mensaje de error. */
async function enviar(url: string, cuerpo: unknown): Promise<{ plan?: PlanFila; error?: string }> {
    try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
        const json = await r.json().catch(() => null);
        if (!r.ok) return { error: json?.error || 'No se pudo guardar' };
        return { plan: json as PlanFila };
    } catch {
        return { error: 'No se pudo conectar con el servidor. Probá de nuevo.' };
    }
}

function Encabezado({ plan }: { plan: PlanFila }) {
    return (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
            <div className="text-xs text-muted-foreground"><span className="font-mono">{plan.kpi.codigoKpi}</span> · {plan.kpi.nombre}</div>
            <div className="mt-0.5 text-foreground">{plan.accion}</div>
        </div>
    );
}

const PASOS_AVANCE = [25, 50, 75, 90];

/** Registrar avance: el porcentaje y qué se hizo. Queda en la historia del plan (también en Mis tareas). */
export function AvanceDialog({ plan, onCerrar, onHecho }: { plan: PlanFila | null; onCerrar: () => void; onHecho: (p: PlanFila) => void }) {
    const [porcentaje, setPorcentaje] = useState(0);
    const [comentario, setComentario] = useState('');
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        if (!plan) return;
        setPorcentaje(plan.avance);
        setComentario('');
        setErrores({});
        setErrorGeneral(null);
    }, [plan]);

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (!Number.isInteger(porcentaje) || porcentaje < 0 || porcentaje > 100) errs.porcentaje = 'El avance va de 0 a 100';
        if (comentario.trim().length < 3) errs.comentario = 'Contá qué se hizo (al menos 3 caracteres)';
        setErrores(errs);
        if (Object.keys(errs).length > 0 || !plan) return;
        setGuardando(true);
        setErrorGeneral(null);
        const r = await enviar(`/api/okr-kpi/planes-accion/${plan.id}/avance`, { porcentaje, comentario: comentario.trim() });
        setGuardando(false);
        if (r.error) return setErrorGeneral(r.error);
        onHecho(r.plan!);
    };

    return (
        <Dialog
            open={!!plan}
            onClose={onCerrar}
            dismissible={!guardando}
            icon={<TrendingUp className="w-[18px] h-[18px]" />}
            title="Registrar avance"
            footer={
                <>
                    <Button variant="secondary" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="avance-plan" isLoading={guardando}>Guardar avance</Button>
                </>
            }
        >
            {plan && (
                <form id="avance-plan" onSubmit={guardar} noValidate className="space-y-3">
                    <Encabezado plan={plan} />
                    <Field label="Avance" required htmlFor="avance-porcentaje" error={errores.porcentaje} hint={`Antes: ${plan.avance} %`}>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="input flex w-28 items-center gap-1.5 p-0 pr-3 focus-within:ring-2 focus-within:ring-ring">
                                <input
                                    id="avance-porcentaje"
                                    type="number"
                                    min={0}
                                    max={100}
                                    step={5}
                                    inputMode="numeric"
                                    className="min-w-0 flex-1 bg-transparent px-3 py-2 text-right tabular-nums outline-none"
                                    value={Number.isFinite(porcentaje) ? porcentaje : ''}
                                    onChange={e => {
                                        setPorcentaje(e.target.value === '' ? NaN : Math.round(Number(e.target.value)));
                                        setErrores(p => ({ ...p, porcentaje: '' }));
                                    }}
                                />
                                <span className="text-sm text-muted-foreground">%</span>
                            </div>
                            {PASOS_AVANCE.map(n => (
                                <button key={n} type="button" onClick={() => setPorcentaje(n)}
                                    className={cn('btn btn-sm', porcentaje === n ? 'btn-tonal' : 'btn-ghost')} aria-pressed={porcentaje === n}>
                                    {n} %
                                </button>
                            ))}
                        </div>
                    </Field>
                    <BarraAvance porcentaje={Number.isFinite(porcentaje) ? Math.max(0, Math.min(100, porcentaje)) : 0} tono="info" etiqueta="Avance nuevo" />
                    <Textarea
                        label="Qué se hizo"
                        required
                        rows={3}
                        value={comentario}
                        onChange={e => {
                            setComentario(e.target.value);
                            setErrores(p => ({ ...p, comentario: '' }));
                        }}
                        error={errores.comentario}
                        placeholder="Lo que se avanzó desde la última actualización"
                        maxLength={2000}
                    />
                    <p className="text-xs text-muted-foreground">Al terminar, usá "Cerrar plan" para registrar el resultado.</p>
                    {errorGeneral && <p className="field-error" role="alert">{errorGeneral}</p>}
                </form>
            )}
        </Dialog>
    );
}

/** Cerrar el plan: el resultado y la fecha. La eficacia se verifica después, con los próximos períodos. */
export function CierreDialog({ plan, onCerrar, onHecho }: { plan: PlanFila | null; onCerrar: () => void; onHecho: (p: PlanFila) => void }) {
    const hoy = hoyLocal();
    const [resultado, setResultado] = useState('');
    const [fecha, setFecha] = useState(hoy);
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        if (!plan) return;
        setResultado('');
        setFecha(hoyLocal());
        setErrores({});
        setErrorGeneral(null);
    }, [plan]);

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (resultado.trim().length < 5) errs.resultado = 'Contá el resultado (al menos 5 caracteres)';
        if (!fecha) errs.fecha = 'Indicá la fecha de cierre';
        else if (fecha > hoy) errs.fecha = 'La fecha de cierre no puede ser posterior a hoy';
        setErrores(errs);
        if (Object.keys(errs).length > 0 || !plan) return;
        setGuardando(true);
        setErrorGeneral(null);
        const r = await enviar(`/api/okr-kpi/planes-accion/${plan.id}/cerrar`, { resultado: resultado.trim(), fechaCierre: fecha });
        setGuardando(false);
        if (r.error) return setErrorGeneral(r.error);
        onHecho(r.plan!);
    };

    return (
        <Dialog
            open={!!plan}
            onClose={onCerrar}
            dismissible={!guardando}
            icon={<CheckCircle2 className="w-[18px] h-[18px]" />}
            title="Cerrar plan de acción"
            footer={
                <>
                    <Button variant="secondary" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="cierre-plan" isLoading={guardando}>Cerrar plan</Button>
                </>
            }
        >
            {plan && (
                <form id="cierre-plan" onSubmit={guardar} noValidate className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-3">
                    <div className="sm:col-span-3"><Encabezado plan={plan} /></div>
                    <div className="sm:col-span-3">
                        <Textarea
                            label="Resultado"
                            required
                            rows={3}
                            value={resultado}
                            onChange={e => {
                                setResultado(e.target.value);
                                setErrores(p => ({ ...p, resultado: '' }));
                            }}
                            error={errores.resultado}
                            placeholder="Qué se hizo y qué se logró"
                            maxLength={4000}
                        />
                    </div>
                    <Input
                        label="Fecha de cierre"
                        required
                        type="date"
                        value={fecha}
                        max={hoy}
                        onChange={e => {
                            setFecha(e.target.value);
                            setErrores(p => ({ ...p, fecha: '' }));
                        }}
                        error={errores.fecha}
                    />
                    <p className="sm:col-span-2 self-end pb-2 text-xs text-muted-foreground">
                        Después se verifica la eficacia: el sistema la sugiere con los {PERIODOS_EFICACIA} períodos siguientes del indicador.
                    </p>
                    {errorGeneral && <p className="sm:col-span-3 field-error" role="alert">{errorGeneral}</p>}
                </form>
            )}
        </Dialog>
    );
}

/** Verificar la eficacia de un plan cerrado, con la sugerencia que dan los períodos siguientes. */
export function EficaciaDialog({ plan, onCerrar, onHecho }: { plan: PlanFila | null; onCerrar: () => void; onHecho: (p: PlanFila) => void }) {
    const [eficaz, setEficaz] = useState<boolean | null>(null);
    const [resultado, setResultado] = useState('');
    const [observaciones, setObservaciones] = useState('');
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        if (!plan) return;
        const s = plan.sugerencia;
        setEficaz(s?.sugerencia === 'Eficaz' ? true : s?.sugerencia === 'Ineficaz' ? false : null);
        setResultado(s?.sugerencia ? s.texto : '');
        setObservaciones('');
        setErrores({});
        setErrorGeneral(null);
    }, [plan]);

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (eficaz === null) errs.eficaz = 'Indicá si fue eficaz';
        if (resultado.trim().length < 5) errs.resultado = 'Contá en qué te basás (al menos 5 caracteres)';
        setErrores(errs);
        if (Object.keys(errs).length > 0 || !plan) return;
        setGuardando(true);
        setErrorGeneral(null);
        const r = await enviar(`/api/okr-kpi/planes-accion/${plan.id}/eficacia`, { eficaz, resultado: resultado.trim(), observaciones: observaciones.trim() || null });
        setGuardando(false);
        if (r.error) return setErrorGeneral(r.error);
        onHecho(r.plan!);
    };

    const s = plan?.sugerencia ?? null;
    return (
        <Dialog
            open={!!plan}
            onClose={onCerrar}
            dismissible={!guardando}
            size="lg"
            icon={<ClipboardCheck className="w-[18px] h-[18px]" />}
            title="Verificar eficacia"
            description="¿La acción eliminó la causa? Se mira si el indicador volvió a cumplir y se sostuvo."
            footer={
                <>
                    <Button variant="secondary" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="eficacia-plan" isLoading={guardando}>Registrar verificación</Button>
                </>
            }
        >
            {plan && (
                <form id="eficacia-plan" onSubmit={guardar} noValidate className="space-y-3">
                    <Encabezado plan={plan} />
                    {s && (
                        <div className="rounded-lg border border-border px-3 py-2 text-sm">
                            <div className="font-medium text-foreground">
                                {s.sugerencia ? `Sugerencia: ${s.sugerencia === 'Eficaz' ? 'eficaz' : 'no eficaz'}` : 'Todavía sin sugerencia'}
                            </div>
                            <p className="text-xs text-muted-foreground">{s.texto}</p>
                            {s.periodos.length > 0 && (
                                <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                                    {s.periodos.map(p => (
                                        <li key={p.clave} className="flex items-center gap-1.5">
                                            <span className="text-muted-foreground">{p.etiqueta}</span>
                                            <span className="tabular-nums text-foreground">{formatearValor(p.valor, plan.kpi)}</span>
                                            <EstadoCumplimiento estado={p.estado} variante="punto" />
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                    <fieldset>
                        <legend className="field-label">¿Fue eficaz?<span className="text-danger-600 ml-0.5" aria-hidden="true">*</span></legend>
                        <div className="mt-1 flex flex-col gap-1.5 sm:flex-row sm:gap-6">
                            {[
                                { valor: true, texto: 'Eficaz: el desvío no se repitió' },
                                { valor: false, texto: 'No eficaz: el desvío siguió o volvió' },
                            ].map(o => (
                                <label key={String(o.valor)} className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                                    <input type="radio" name="eficaz" checked={eficaz === o.valor} onChange={() => { setEficaz(o.valor); setErrores(p => ({ ...p, eficaz: '' })); }} className="accent-[rgb(var(--primary))]" />
                                    {o.texto}
                                </label>
                            ))}
                        </div>
                        {errores.eficaz && <p className="field-error mt-1" role="alert">{errores.eficaz}</p>}
                    </fieldset>
                    <Textarea
                        label="En qué te basás"
                        required
                        rows={2}
                        value={resultado}
                        onChange={e => {
                            setResultado(e.target.value);
                            setErrores(p => ({ ...p, resultado: '' }));
                        }}
                        error={errores.resultado}
                        maxLength={4000}
                    />
                    <Textarea label="Observaciones" rows={2} value={observaciones} onChange={e => setObservaciones(e.target.value)} maxLength={2000} />
                    {eficaz === false && (
                        <p className="text-xs text-muted-foreground">Después podés abrir otro plan o registrar una no conformidad desde el detalle del plan.</p>
                    )}
                    {errorGeneral && <p className="field-error" role="alert">{errorGeneral}</p>}
                </form>
            )}
        </Dialog>
    );
}
