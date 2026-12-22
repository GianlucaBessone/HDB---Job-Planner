'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ClipboardCheck, ExternalLink, Pencil, Plus, RotateCcw, TrendingUp } from 'lucide-react';
import { Badge, BarraAvance, Button, Drawer, EstadoCumplimiento, ErrorState, LoadingState } from '@/components/ui';
import { cn } from '@/lib/cn';
import { useAcceso } from '@/lib/store/useAccessStore';
import { textoObjetivo } from '@/lib/okr/indicadores';
import type { DetallePlan as Detalle, PlanFila } from '@/lib/okr/tipos';
import { fechaCorta, fechaHora } from '../okr/formato';
import { CLASE_VENCIMIENTO, ETIQUETA_PRIORIDAD, TONO_ESTADO_PLAN, TONO_PRIORIDAD, eficaciaDe, textoRegistro } from './formatoPlan';

/**
 * Detalle de un plan de acción: el desvío que lo originó, el seguimiento (avance y compromiso), el cierre con su
 * resultado, la verificación de eficacia y la historia (avances y comentarios, también los de Mis tareas).
 */
export default function DetallePlan({
    planId,
    version,
    puedeGestionar,
    onCerrar,
    onAvance,
    onCerrarPlan,
    onEficacia,
    onEditar,
    onReabrir,
    onOtroPlan,
    onVerIndicador,
}: {
    planId: string | null;
    /** Cambia cuando el plan se modificó afuera (para volver a leerlo). */
    version: number;
    puedeGestionar: boolean;
    onCerrar: () => void;
    onAvance: (p: PlanFila) => void;
    onCerrarPlan: (p: PlanFila) => void;
    onEficacia: (p: PlanFila) => void;
    onEditar: (p: PlanFila) => void;
    onReabrir: (p: PlanFila) => void;
    onOtroPlan: (p: PlanFila) => void;
    onVerIndicador?: (kpiId: string) => void;
}) {
    const { puedeVer } = useAcceso();
    const [detalle, setDetalle] = useState<Detalle | null>(null);
    const [error, setError] = useState<string | null>(null);

    const cargar = async (id: string) => {
        setError(null);
        try {
            const r = await fetch(`/api/okr-kpi/planes-accion/${id}`);
            const json = await r.json().catch(() => null);
            if (!r.ok) throw new Error(json?.error || 'No se pudo leer el plan de acción');
            setDetalle(json);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo leer el plan de acción');
        }
    };

    useEffect(() => {
        if (!planId) return;
        if (detalle?.plan.id !== planId) setDetalle(null);
        cargar(planId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planId, version]);

    const p = detalle?.plan ?? null;
    const cerrado = p?.estado === 'Cerrado';
    const efic = p ? eficaciaDe(p) : null;

    const acciones = p ? (
        <div className="flex flex-wrap items-center gap-2">
            {!cerrado && detalle!.puedeAvanzar && (
                <>
                    <Button size="sm" icon={<TrendingUp />} onClick={() => onAvance(p)}>Registrar avance</Button>
                    <Button size="sm" variant="secondary" icon={<CheckCircle2 />} onClick={() => onCerrarPlan(p)}>Cerrar plan</Button>
                </>
            )}
            {cerrado && puedeGestionar && p.eficacia === 'Pendiente' && (
                <Button size="sm" icon={<ClipboardCheck />} onClick={() => onEficacia(p)}>Verificar eficacia</Button>
            )}
            {puedeGestionar && !cerrado && <Button size="sm" variant="secondary" icon={<Pencil />} onClick={() => onEditar(p)}>Editar</Button>}
            {puedeGestionar && cerrado && <Button size="sm" variant="secondary" icon={<RotateCcw />} onClick={() => onReabrir(p)}>Reabrir</Button>}
        </div>
    ) : undefined;

    return (
        <Drawer
            isOpen={!!planId}
            onClose={onCerrar}
            size="lg"
            title={p ? p.accion : 'Plan de acción'}
            subtitle={p ? `${p.kpi.codigoKpi} · ${p.kpi.nombre}` : undefined}
            actions={acciones}
        >
            <div className="space-y-4 p-5">
                {error ? (
                    <ErrorState description={error} onRetry={() => planId && cargar(planId)} />
                ) : !p || !detalle ? (
                    <LoadingState label="Cargando plan…" />
                ) : (
                    <>
                        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3 rounded-lg border border-border bg-card px-4 py-3">
                            <div>
                                <dt className="text-xs text-muted-foreground">Estado</dt>
                                <dd className="pt-0.5 flex flex-wrap gap-1">
                                    <Badge tone={TONO_ESTADO_PLAN[p.estado]}>{p.estado}</Badge>
                                    {p.prioridad !== 'media' && <Badge tone={TONO_PRIORIDAD[p.prioridad]}>{ETIQUETA_PRIORIDAD[p.prioridad]}</Badge>}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Responsable</dt>
                                <dd className="text-sm text-foreground">{p.responsable?.nombreCompleto ?? <span className="text-warning-700 dark:text-warning-300">Sin responsable</span>}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">{cerrado ? 'Cierre' : 'Compromiso'}</dt>
                                <dd className="text-sm tabular-nums text-foreground">{fechaCorta(cerrado ? p.fechaCierre : p.fechaCompromiso)}</dd>
                                <dd className={cn('text-xs', CLASE_VENCIMIENTO[p.vencimiento.estado])}>{cerrado && p.fechaCompromiso ? `${p.vencimiento.texto} (compromiso ${fechaCorta(p.fechaCompromiso)})` : p.vencimiento.texto}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Avance</dt>
                                <dd className="pt-1.5"><BarraAvance porcentaje={p.avance} tono={cerrado ? 'success' : p.vencimiento.estado === 'vencido' ? 'danger' : 'info'} etiqueta="Avance del plan" /></dd>
                            </div>
                        </dl>

                        <section aria-labelledby="plan-desvio">
                            <div className="mb-1.5 flex items-center gap-2">
                                <h3 id="plan-desvio" className="mr-auto text-sm font-semibold text-foreground">Desvío</h3>
                                {onVerIndicador && <button type="button" className="btn btn-sm btn-ghost" onClick={() => onVerIndicador(p.kpi.id)}>Ver indicador</button>}
                            </div>
                            <div className="rounded-lg border border-border px-3 py-2 text-sm">
                                {p.desvio ? (
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                        <span className="text-foreground tabular-nums">{textoRegistro(p.desvio, p.kpi)}</span>
                                        <span className="text-muted-foreground">objetivo {textoObjetivo(p.kpi, p.kpi)}</span>
                                        <EstadoCumplimiento estado={p.desvio.estado} variante="punto" className="text-xs" />
                                        {p.desvio.reemplazado && <span className="text-xs text-muted-foreground">(el valor se corrigió después)</span>}
                                    </div>
                                ) : (
                                    <span className="text-muted-foreground">Sin registro vinculado: plan de mejora o creado antes de esta versión.</span>
                                )}
                                <div className="mt-1 text-xs text-muted-foreground">
                                    Hoy: <EstadoCumplimiento estado={p.kpi.estadoCumplimiento} variante="punto" className="inline-flex text-xs" />
                                    {!p.kpi.estadoCumplimiento && 'sin datos'}
                                </div>
                            </div>
                        </section>

                        <dl className="space-y-2 text-sm">
                            {p.causa && (
                                <div>
                                    <dt className="text-xs text-muted-foreground">Causa</dt>
                                    <dd className="whitespace-pre-line text-foreground">{p.causa}</dd>
                                </div>
                            )}
                            <div>
                                <dt className="text-xs text-muted-foreground">Acción</dt>
                                <dd className="whitespace-pre-line text-foreground">{p.accion}</dd>
                            </div>
                            {p.accionCorrectiva && p.accionCorrectiva !== p.accion && (
                                <div>
                                    <dt className="text-xs text-muted-foreground">Acción correctiva</dt>
                                    <dd className="whitespace-pre-line text-foreground">{p.accionCorrectiva}</dd>
                                </div>
                            )}
                            {cerrado && p.resultado && (
                                <div>
                                    <dt className="text-xs text-muted-foreground">Resultado</dt>
                                    <dd className="whitespace-pre-line text-foreground">{p.resultado}</dd>
                                </div>
                            )}
                            <div className="text-xs text-muted-foreground">Creado por {p.creadoPor} el {fechaCorta(p.createdAt)}</div>
                        </dl>

                        {cerrado && efic && (
                            <section aria-labelledby="plan-eficacia">
                                <h3 id="plan-eficacia" className="mb-1.5 text-sm font-semibold text-foreground">Eficacia</h3>
                                <div className="rounded-lg border border-border px-3 py-2 text-sm space-y-1.5">
                                    <div className="flex items-center gap-2"><Badge tone={efic.tono}>{efic.texto}</Badge></div>
                                    {p.eficacia === 'Pendiente' && p.sugerencia && (
                                        <p className="text-xs text-muted-foreground">
                                            {p.sugerencia.sugerencia ? <span className="font-medium text-foreground">Sugerencia: {p.sugerencia.sugerencia === 'Eficaz' ? 'eficaz' : 'no eficaz'}. </span> : null}
                                            {p.sugerencia.texto}
                                        </p>
                                    )}
                                    {detalle.verificaciones.map(v => (
                                        <div key={v.id} className="text-xs text-muted-foreground">
                                            <span className="text-foreground">{v.eficaz ? 'Eficaz' : 'No eficaz'}</span> · {v.resultado}
                                            {v.observaciones && <> · {v.observaciones}</>}
                                            <span> — {v.responsable ?? 'Sin dato'}, {fechaHora(v.fecha)}</span>
                                        </div>
                                    ))}
                                    {p.eficacia === 'Ineficaz' && (
                                        <div className="flex flex-wrap items-center gap-2 rounded-md border border-danger-200 bg-danger-50 px-3 py-2 text-danger-800 dark:border-danger-900 dark:bg-danger-950/40 dark:text-danger-300">
                                            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                            <span className="mr-auto">La acción no eliminó el desvío.</span>
                                            {puedeGestionar && <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => onOtroPlan(p)}>Abrir otro plan</Button>}
                                            {puedeVer('/calidad/mejora') && (
                                                <Link href="/calidad/mejora?tab=nc" className="btn btn-sm btn-ghost">
                                                    Registrar no conformidad <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                                </Link>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </section>
                        )}

                        <section aria-labelledby="plan-historia">
                            <h3 id="plan-historia" className="mb-1.5 text-sm font-semibold text-foreground">Historia</h3>
                            {detalle.historia.length === 0 ? (
                                <p className="text-sm text-muted-foreground">Sin novedades todavía. Cada avance y cada comentario de Mis tareas queda acá.</p>
                            ) : (
                                <ol className="divide-y divide-border rounded-lg border border-border bg-card">
                                    {detalle.historia.map(h => (
                                        <li key={h.id} className="px-3 py-2 text-sm">
                                            <p className="whitespace-pre-line text-foreground">{h.mensaje}</p>
                                            <p className="text-xs text-muted-foreground">{h.autor} · {fechaHora(h.fecha)}</p>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </section>
                    </>
                )}
            </div>
        </Drawer>
    );
}
