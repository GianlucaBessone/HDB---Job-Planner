'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { AlertTriangle, CalendarClock, Pencil, PenLine, Plus, RefreshCw } from 'lucide-react';
import { Badge, BarraAvance, Button, Drawer, EmptyState, ErrorState, EstadoCumplimiento, LoadingState, Select, Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { COLOR_ESTADO, formatoEje } from '@/lib/graficos/tema';
import { ETIQUETA_AGREGACION, ETIQUETA_PERIODO_CALCULO, agregacionDe } from '@/lib/okr/automaticos';
import { ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import { useAcceso } from '@/lib/store/useAccessStore';
import { ETIQUETA_SENTIDO, ETIQUETA_TIPO_VALOR, calcularCumplimiento, formatearValor, limitesRango, textoObjetivo, umbralRiesgo } from '@/lib/okr/indicadores';
import { etiquetaCorta, periodoDeClave, periodosParaRegistrar } from '@/lib/okr/periodos';
import type { DetalleKpi, KpiFila, RegistroFila } from '@/lib/okr/tipos';
import { fechaCorta, fechaHora } from '../okr/formato';
import { textoFaltantes, textoVigencia } from '@/lib/okr/calidad';
import { CLASE_VENCIMIENTO, TONO_ESTADO_PLAN, eficaciaDe, textoDesvioKpi } from '../planes/formatoPlan';

// ECharts se carga recién al abrir un detalle.
const PanelGrafico = dynamic(() => import('@/components/ui/PanelGrafico').then(m => m.PanelGrafico), {
    ssr: false,
    loading: () => <Skeleton className="h-[290px] w-full rounded-lg" />,
});

const COLOR: Record<string, string> = { Cumple: COLOR_ESTADO.cumple, 'En Riesgo': COLOR_ESTADO.riesgo, 'No Cumple': COLOR_ESTADO.no_cumple };

/**
 * Detalle de un indicador: valor y cumplimiento, evolución con la meta, ficha, registros (con las correcciones) y
 * planes de acción.
 */
export default function DetalleIndicador({
    kpiId,
    version,
    puedeGestionar,
    onCerrar,
    onRegistrar,
    onActualizar,
    onEditar,
    onIrAPlanes,
    onAbrirPlan,
    actualizando = false,
}: {
    kpiId: string | null;
    /** Cambia después de registrar o editar: vuelve a pedir el detalle. */
    version: number;
    puedeGestionar: boolean;
    onCerrar: () => void;
    onRegistrar: (k: KpiFila) => void;
    /** Sin período: "Actualizar ahora"; con período: recalcular ese período. */
    onActualizar: (k: KpiFila, periodo?: string) => void;
    onEditar: (k: KpiFila) => void;
    /** Abre la pestaña Planes de acción (con un plan, su detalle). */
    onIrAPlanes?: (planId?: string) => void;
    /** Nuevo plan de acción para este indicador (desde su desvío). */
    onAbrirPlan?: (k: KpiFila) => void;
    actualizando?: boolean;
}) {
    const [detalle, setDetalle] = useState<DetalleKpi | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [verCorrecciones, setVerCorrecciones] = useState(false);

    const cargar = async (id: string) => {
        setError(null);
        try {
            const r = await fetch(`/api/okr-kpi/kpi/${id}`);
            const json = await r.json().catch(() => null);
            if (!r.ok) throw new Error(json?.error || 'No se pudo leer el indicador');
            setDetalle(json);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo leer el indicador');
        }
    };

    useEffect(() => {
        if (!kpiId) return;
        if (detalle?.kpi.id !== kpiId) {
            setDetalle(null);
            setVerCorrecciones(false);
        }
        cargar(kpiId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kpiId, version]);

    const k = detalle?.kpi ?? null;

    const vigentes = useMemo(
        () => (detalle?.registros ?? []).filter(r => r.estado === 'vigente').slice(0, 24).reverse(),
        [detalle]
    );

    const opcion = useMemo(() => {
        if (!k || vigentes.length === 0) return undefined;
        const etiquetas = vigentes.map(r => {
            const p = periodoDeClave(k.frecuencia, r.periodo);
            return p ? etiquetaCorta(k.frecuencia, p) : r.periodo;
        });
        const lineas: Record<string, unknown>[] = [];
        const rango = k.sentido === 'rango' ? limitesRango(k) : null;
        const referencias: number[] = [];
        if (rango) {
            referencias.push(rango.minimo, rango.maximo);
        } else {
            lineas.push({ yAxis: k.valorObjetivo, name: 'Objetivo', lineStyle: { type: 'solid', color: COLOR_ESTADO.cumple, width: 1.5 }, label: { formatter: 'Objetivo', position: 'insideEndTop' } });
            referencias.push(k.valorObjetivo);
            const u = umbralRiesgo(k);
            if (u !== null && u !== k.valorObjetivo) {
                lineas.push({ yAxis: u, name: 'Riesgo', lineStyle: { type: 'dashed', color: COLOR_ESTADO.riesgo, width: 1 }, label: { formatter: 'Riesgo', position: 'insideEndTop' } });
                referencias.push(u);
            }
        }
        // El eje incluye la meta y el umbral: si no, sus líneas quedan fuera del gráfico.
        const todos = vigentes.map(r => r.valor).concat(referencias);
        const menor = Math.min(...todos);
        const mayor = Math.max(...todos);
        const margen = (mayor - menor || Math.abs(mayor) || 1) * 0.1;
        // Extremos redondeados a un paso "lindo" (0,05 · 0,1 · 0,5 · 1 · 5 · 10…) para que el eje no marque 1,71.
        const paso = Math.pow(10, Math.floor(Math.log10(mayor - menor + 2 * margen))) / 2;
        const piso = Math.floor((menor - margen) / paso) * paso;
        const techo = Math.ceil((mayor + margen) / paso) * paso;
        const minimoEje = menor >= 0 && piso < 0 ? 0 : piso;
        return {
            grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
            tooltip: {
                trigger: 'axis',
                formatter: (ps: { dataIndex: number }[]) => {
                    const r = vigentes[ps[0]?.dataIndex ?? 0];
                    return r ? `${etiquetas[ps[0].dataIndex]}<br/><b>${formatearValor(r.valor, k)}</b> · ${r.estadoCumplimiento}` : '';
                },
            },
            xAxis: { type: 'category', data: etiquetas, boundaryGap: true },
            yAxis: { type: 'value', min: minimoEje, max: techo, axisLabel: { formatter: (v: number) => formatoEje(v) } },
            series: [
                {
                    type: 'line',
                    name: k.nombre,
                    data: vigentes.map(r => ({ value: r.valor, itemStyle: { color: COLOR[calcularCumplimiento(r.valor, k).estado] } })),
                    symbol: 'circle',
                    symbolSize: 7,
                    showSymbol: true,
                    lineStyle: { width: 2 },
                    markLine: lineas.length > 0 ? { symbol: 'none', silent: true, data: lineas } : undefined,
                    markArea: rango
                        ? { silent: true, itemStyle: { color: 'rgba(16,185,129,0.08)' }, data: [[{ yAxis: rango.minimo }, { yAxis: rango.maximo }]] }
                        : undefined,
                },
            ],
        };
    }, [k, vigentes]);

    const correcciones = (detalle?.registros ?? []).filter(r => r.estado === 'reemplazado').length;
    const registros = (detalle?.registros ?? []).filter(r => verCorrecciones || r.estado === 'vigente');

    const acciones = k && puedeGestionar ? (
        <div className="flex items-center gap-2">
            {k.automatico ? (
                <Button size="sm" icon={<RefreshCw />} onClick={() => onActualizar(k)} isLoading={actualizando} disabled={k.estado !== 'Activo' || actualizando}>Actualizar ahora</Button>
            ) : (
                <Button size="sm" icon={<PenLine />} onClick={() => onRegistrar(k)} disabled={k.estado !== 'Activo'}>Registrar</Button>
            )}
            {k.automatico && k.permiteCargaManual && (
                <Button size="sm" variant="secondary" icon={<PenLine />} onClick={() => onRegistrar(k)} disabled={k.estado !== 'Activo'}>Cargar a mano</Button>
            )}
            <Button size="sm" variant="secondary" icon={<Pencil />} onClick={() => onEditar(k)}>Editar</Button>
        </div>
    ) : undefined;

    return (
        <Drawer
            isOpen={!!kpiId}
            onClose={onCerrar}
            size="lg"
            title={k ? k.nombre : 'Indicador'}
            subtitle={k ? [k.codigoKpi, k.area?.nombre, k.sector?.nombre, k.categoria?.nombre].filter(Boolean).join(' · ') : undefined}
            actions={acciones}
        >
            <div className="space-y-4 p-5">
                {error ? (
                    <ErrorState description={error} onRetry={() => kpiId && cargar(kpiId)} />
                ) : !k || !detalle ? (
                    <LoadingState label="Cargando indicador…" />
                ) : (
                    <>
                        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3 rounded-lg border border-border bg-card px-4 py-3">
                            <div>
                                <dt className="text-xs text-muted-foreground">Último valor</dt>
                                <dd className="text-xl font-semibold tabular-nums text-foreground">{formatearValor(k.ultimoValor, k)}</dd>
                                <dd className="text-xs text-muted-foreground">{k.ultimoPeriodo?.etiqueta ?? 'Sin registros'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Objetivo</dt>
                                <dd className="text-xl font-semibold tabular-nums text-foreground">{textoObjetivo(k, k)}</dd>
                                <dd className="text-xs text-muted-foreground">{ETIQUETA_SENTIDO[k.sentido]}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Cumplimiento</dt>
                                <dd className="pt-1.5">
                                    {k.porcentaje !== null ? (
                                        <BarraAvance porcentaje={Math.min(k.porcentaje, 100)} estado={k.estadoCumplimiento} etiqueta={`Cumplimiento de ${k.codigoKpi}`} />
                                    ) : (
                                        <span className="text-sm text-muted-foreground">Sin datos</span>
                                    )}
                                </dd>
                                <dd className="mt-0.5"><EstadoCumplimiento estado={k.estadoCumplimiento} variante="punto" className="text-xs" /></dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Carga</dt>
                                <dd className="text-sm">
                                    {k.estado !== 'Activo' ? (
                                        <span className="text-muted-foreground">Inactivo</span>
                                    ) : k.pendiente ? (
                                        <span className="font-medium text-info-700 dark:text-info-300">Falta {k.pendiente.etiqueta}</span>
                                    ) : k.desactualizado ? (
                                        <span className="font-medium text-warning-700 dark:text-warning-300">Sin actualizar {k.desactualizado.etiqueta}</span>
                                    ) : (
                                        <span className="text-success-700 dark:text-success-400">Al día</span>
                                    )}
                                </dd>
                                {k.ultimoRegistro && (
                                    <dd className="text-xs text-muted-foreground">
                                        {k.ultimoRegistro.origen === 'automatico' ? 'Actualizado' : 'Cargado'} {fechaCorta(k.ultimoRegistro.fecha)}{k.ultimoRegistro.por ? ` por ${k.ultimoRegistro.por}` : ''}
                                    </dd>
                                )}
                            </div>
                        </dl>

                        {k.automatico && k.actualizacion && (
                            <ActualizacionAutomatica k={k} puedeGestionar={puedeGestionar} actualizando={actualizando} onRecalcular={p => onActualizar(k, p)} />
                        )}

                        <PanelGrafico
                            titulo="Evolución"
                            subtitulo={vigentes.length === 0 ? 'Sin períodos registrados' : `${vigentes.length === 1 ? 'Último período registrado' : `Últimos ${vigentes.length} períodos registrados`}`}
                            ayuda="Valor vigente de cada período. El color de cada punto es su cumplimiento; las líneas, el objetivo y el umbral de riesgo (o el rango aceptable)."
                            alto="M"
                            opcion={opcion}
                            vacio={vigentes.length === 0}
                            mensajeVacio="Todavía no hay registros."
                        />

                        {k.esSgi && <PlanificacionIso k={k} puedeGestionar={puedeGestionar} onEditar={() => onEditar(k)} />}

                        <section aria-labelledby="ficha-kpi">
                            <h3 id="ficha-kpi" className="mb-2 text-sm font-semibold text-foreground">Ficha</h3>
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                                <Dato termino="Objetivo vinculado">{k.okr ? `${k.okr.codigoOkr} · ${k.okr.nombre}` : 'Sin objetivo'}</Dato>
                                <Dato termino="Responsable de carga">{k.responsableCarga?.nombreCompleto ?? 'Sin asignar'}</Dato>
                                <Dato termino="Frecuencia">{k.frecuencia}</Dato>
                                <Dato termino="Tipo de valor">{ETIQUETA_TIPO_VALOR[k.tipoValor]}{k.unidadMedida && k.tipoValor !== 'porcentaje' ? ` (${k.unidadMedida})` : ''}</Dato>
                                <Dato termino="Origen">{k.automatico ? 'Automático, desde un dataset' : 'Carga manual'}</Dato>
                                {k.formulaCalculo && <Dato termino="Fórmula">{k.formulaCalculo}</Dato>}
                                {k.fuenteDatos && <Dato termino="Fuente del dato">{k.fuenteDatos}</Dato>}
                                {k.descripcion && <div className="sm:col-span-2"><Dato termino="Descripción">{k.descripcion}</Dato></div>}
                            </dl>
                        </section>

                        <section aria-labelledby="registros-kpi">
                            <div className="mb-2 flex items-center gap-2">
                                <h3 id="registros-kpi" className="mr-auto text-sm font-semibold text-foreground">Registros</h3>
                                {correcciones > 0 && (
                                    <button type="button" className={cn('btn btn-sm', verCorrecciones ? 'btn-tonal' : 'btn-ghost')} aria-pressed={verCorrecciones} onClick={() => setVerCorrecciones(v => !v)}>
                                        {verCorrecciones ? 'Ocultar correcciones' : `Ver correcciones (${correcciones})`}
                                    </button>
                                )}
                            </div>
                            {registros.length === 0 ? (
                                <EmptyState compact title="Sin registros" description={k.automatico ? 'Se carga al actualizar desde el dataset.' : 'El primer valor se carga con Registrar.'} />
                            ) : (
                                <div className="overflow-x-auto rounded-lg border border-border bg-card">
                                    <table className="w-full text-[13px]">
                                        <thead className="bg-surface-sunken text-xs text-muted-foreground">
                                            <tr>
                                                <th scope="col" className="px-3 py-1.5 text-left font-medium">Período</th>
                                                <th scope="col" className="px-3 py-1.5 text-right font-medium">Valor</th>
                                                <th scope="col" className="px-3 py-1.5 text-left font-medium">Cumplimiento</th>
                                                <th scope="col" className="px-3 py-1.5 text-left font-medium">Observaciones</th>
                                                <th scope="col" className="px-3 py-1.5 text-left font-medium">Cargado</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {registros.map(r => <FilaRegistro key={r.id} r={r} kpi={k} />)}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>

                        <section aria-labelledby="planes-kpi">
                            <div className="mb-2 flex items-center gap-2">
                                <h3 id="planes-kpi" className="mr-auto text-sm font-semibold text-foreground">Planes de acción</h3>
                                {onIrAPlanes && detalle.planes.length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => onIrAPlanes()}>Ver en Planes de acción</button>}
                                {puedeGestionar && onAbrirPlan && k.estado === 'Activo' && !k.desvioSinTratar && (
                                    <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => onAbrirPlan(k)}>Nuevo plan</Button>
                                )}
                            </div>
                            {k.desvioSinTratar && k.desvio && (
                                <div role="status" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-800 dark:border-danger-900 dark:bg-danger-950/40 dark:text-danger-300">
                                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span className="mr-auto">Desvío sin tratar: {textoDesvioKpi(k.desvio, k)}.</span>
                                    {puedeGestionar && onAbrirPlan && <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => onAbrirPlan(k)}>Abrir plan de acción</Button>}
                                </div>
                            )}
                            {detalle.planes.length === 0 ? (
                                !k.desvioSinTratar && <p className="text-sm text-muted-foreground">Sin planes de acción. Se abre uno cuando el indicador no cumple: desde acá o al registrar el valor.</p>
                            ) : (
                                <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                                    {detalle.planes.map(p => (
                                        <li key={p.id}>
                                            <button type="button" className="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
                                                onClick={() => onIrAPlanes?.(p.id)} disabled={!onIrAPlanes}>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-foreground">{p.accion}</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {p.desvio ? `${p.desvio.etiqueta} · ` : ''}
                                                        {p.responsable?.nombreCompleto ?? 'Sin responsable'}
                                                        {p.estado !== 'Cerrado' && <> · avance {p.avance} %</>}
                                                        {(p.fechaCompromiso || p.estado === 'Cerrado') && <> · <span className={cn('tabular-nums', CLASE_VENCIMIENTO[p.vencimiento.estado])}>{p.vencimiento.texto}</span></>}
                                                    </p>
                                                </div>
                                                <span className="flex shrink-0 flex-col items-end gap-1">
                                                    <Badge tone={TONO_ESTADO_PLAN[p.estado]}>{p.estado}</Badge>
                                                    {eficaciaDe(p) && <Badge tone={eficaciaDe(p)!.tono}>{eficaciaDe(p)!.texto}</Badge>}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    </>
                )}
            </div>
        </Drawer>
    );
}

/**
 * Cómo se actualiza un automático: de qué dataset y columna sale, cuándo se ejecuta, qué período calcula, cómo salió
 * la última vez (con el error y la ejecución que falló) y, si la consulta filtra por período, recalcular uno pasado.
 */
function ActualizacionAutomatica({ k, puedeGestionar, actualizando, onRecalcular }: {
    k: KpiFila;
    puedeGestionar: boolean;
    actualizando: boolean;
    onRecalcular: (periodo: string) => void;
}) {
    const { puedeVer } = useAcceso();
    const a = k.actualizacion!;
    const verDatasets = puedeVer('/datasets');
    const periodos = useMemo(() => periodosParaRegistrar(k.frecuencia, new Date(), ZONA_HORARIA_PREDETERMINADA, 12), [k.frecuencia]);
    const [periodo, setPeriodo] = useState(a.periodo.clave);
    const agregacion = agregacionDe(k.funcionAgregacion);
    const calculo = `${agregacion ? ETIQUETA_AGREGACION[agregacion] : k.funcionAgregacion ?? 'Primer valor'}${k.campoValor ? ` de ${k.campoValor}` : ' de filas'}`;
    const enlaceDataset = k.dataset && verDatasets ? `/datasets?dataset=${encodeURIComponent(k.dataset.id)}` : null;

    return (
        <section aria-labelledby="actualizacion-kpi" className="rounded-lg border border-border bg-card px-4 py-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
                <h3 id="actualizacion-kpi" className="mr-auto text-sm font-semibold text-foreground">Actualización automática</h3>
                {a.estado === 'error' ? <Badge tone="danger">Falló</Badge> : a.estado === 'ok' ? <Badge tone="success">Al día</Badge> : <Badge tone="neutral">Sin actualizar</Badge>}
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <Dato termino="Dataset">
                    {k.dataset ? (enlaceDataset ? <Link href={enlaceDataset} className="text-primary hover:underline">{k.dataset.codigoDataset} · {k.dataset.nombre}</Link> : `${k.dataset.codigoDataset} · ${k.dataset.nombre}`) : 'Sin dataset'}
                </Dato>
                <Dato termino="Cálculo">{calculo}{k.permiteCargaManual ? ' · admite carga manual' : ''}</Dato>
                <Dato termino="Se ejecuta">
                    {a.programado ? (
                        <>{a.programacion}{a.proxima && <span className="block text-xs text-muted-foreground">Próxima: {fechaHora(a.proxima)}</span>}</>
                    ) : (
                        <span className="inline-flex items-start gap-1 text-warning-700 dark:text-warning-300">
                            <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{a.programacion}: se actualiza solo con «Actualizar ahora».{enlaceDataset && <> <Link href={enlaceDataset} className="text-primary hover:underline">Programar</Link></>}</span>
                        </span>
                    )}
                </Dato>
                <Dato termino="Período que calcula">
                    {ETIQUETA_PERIODO_CALCULO[k.periodoCalculo]}
                    <span className="block text-xs text-muted-foreground">Hoy: {a.periodo.etiqueta}</span>
                </Dato>
                <Dato termino="Última actualización">{a.ultima ? fechaHora(a.ultima) : 'Nunca'}</Dato>
                {a.intento && a.intento !== a.ultima && <Dato termino="Último intento">{fechaHora(a.intento)}</Dato>}
            </dl>

            {a.estado === 'error' && a.error && (
                <div role="alert" className="mt-3 flex items-start gap-2 rounded-md border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-800 dark:border-danger-900 dark:bg-danger-950/40 dark:text-danger-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                        <p className="break-words">{a.error}</p>
                        {a.ejecucionId && k.dataset && verDatasets && (
                            <Link href={`/datasets?dataset=${encodeURIComponent(k.dataset.id)}&ejecucion=${encodeURIComponent(a.ejecucionId)}`} className="text-xs font-medium underline">
                                Ver la ejecución que falló
                            </Link>
                        )}
                    </div>
                </div>
            )}

            {puedeGestionar && k.estado === 'Activo' && (
                a.usaPeriodo ? (
                    <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
                        <div className="w-52">
                            <Select label="Recalcular un período" value={periodo} onChange={e => setPeriodo(e.target.value)} disabled={actualizando}>
                                {periodos.map(p => <option key={p.clave} value={p.clave}>{p.etiqueta}</option>)}
                            </Select>
                        </div>
                        <Button size="sm" variant="secondary" icon={<RefreshCw />} onClick={() => onRecalcular(periodo)} isLoading={actualizando} disabled={actualizando} className="mb-0.5">
                            Recalcular
                        </Button>
                        <p className="basis-full text-xs text-muted-foreground">Ejecuta el dataset con las fechas de ese período y reemplaza su valor si cambió.</p>
                    </div>
                ) : (
                    <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
                        Para recalcular un período pasado, la consulta del dataset tiene que filtrar las fechas con {'{{INICIO_PERIODO}}'} y {'{{FIN_PERIODO}}'}.
                    </p>
                )
            )}
        </section>
    );
}

/** Objetivo de calidad: lo que planifica ISO 9001 §6.2.2 (qué, con qué, quién, cuándo y cómo se evalúa). */
function PlanificacionIso({ k, puedeGestionar, onEditar }: { k: KpiFila; puedeGestionar: boolean; onEditar: () => void }) {
    const v = k.vigencia;
    const tonoVigencia = v.estado === 'vencido' ? 'danger' : v.estado === 'por_vencer' ? 'warning' : v.estado === 'por_empezar' ? 'info' : 'neutral';
    return (
        <section aria-labelledby="iso-kpi" className="rounded-lg border border-border bg-card px-4 py-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
                <h3 id="iso-kpi" className="mr-auto text-sm font-semibold text-foreground">Objetivo de calidad <span className="font-normal text-muted-foreground">· ISO 9001, 6.2.2</span></h3>
                {v.hasta && k.estado === 'Activo' && <Badge tone={tonoVigencia}>{textoVigencia(v)}</Badge>}
            </div>
            {k.faltantesIso.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-800 dark:border-warning-900 dark:bg-warning-950/40 dark:text-warning-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="mr-auto">Planificación incompleta. {textoFaltantes(k.faltantesIso)}</span>
                    {puedeGestionar && <Button size="sm" variant="secondary" icon={<Pencil />} onClick={onEditar}>Completar</Button>}
                </div>
            )}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <Dato termino="Responsable">{k.responsable?.nombreCompleto ?? <span className="text-muted-foreground">Sin asignar</span>}</Dato>
                <Dato termino="Vigencia">
                    {v.desde || v.hasta ? <span className="tabular-nums">{v.desde ? fechaCorta(v.desde) : '…'} al {v.hasta ? fechaCorta(v.hasta) : 'sin fin'}</span> : <span className="text-muted-foreground">Sin plazo</span>}
                </Dato>
                <Dato termino="Cómo se evalúa">{`${ETIQUETA_SENTIDO[k.sentido]}: ${textoObjetivo(k, k)}, ${k.frecuencia.toLowerCase()}`}{k.automatico ? ', desde un dataset' : ''}</Dato>
                <Dato termino="Planes de acción">
                    {k.planesAbiertos === 0 ? 'Sin planes abiertos' : (
                        <>
                            {k.planesAbiertos} abierto{k.planesAbiertos === 1 ? '' : 's'}
                            {k.planesVencidos > 0 && <span className="font-medium text-danger-700 dark:text-danger-400"> · {k.planesVencidos} vencido{k.planesVencidos === 1 ? '' : 's'}</span>}
                        </>
                    )}
                </Dato>
                <div className="sm:col-span-2">
                    <Dato termino="Qué se va a hacer">{k.accionesPrevistas ? <span className="whitespace-pre-line">{k.accionesPrevistas}</span> : <span className="text-muted-foreground">Sin cargar</span>}</Dato>
                </div>
                <div className="sm:col-span-2">
                    <Dato termino="Recursos">{k.recursos ? <span className="whitespace-pre-line">{k.recursos}</span> : <span className="text-muted-foreground">Sin cargar</span>}</Dato>
                </div>
            </dl>
        </section>
    );
}

function Dato({ termino, children }: { termino: string; children: React.ReactNode }) {
    return (
        <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">{termino}</dt>
            <dd className="text-foreground break-words">{children}</dd>
        </div>
    );
}

function FilaRegistro({ r, kpi }: { r: RegistroFila; kpi: KpiFila }) {
    const reemplazado = r.estado === 'reemplazado';
    return (
        <tr className={cn('border-t border-border/70 align-top', reemplazado && 'text-muted-foreground')}>
            <td className="px-3 py-1.5 whitespace-nowrap">{r.etiquetaPeriodo}</td>
            <td className={cn('px-3 py-1.5 text-right tabular-nums whitespace-nowrap', reemplazado ? 'line-through' : 'font-medium text-foreground')}>{formatearValor(r.valor, kpi)}</td>
            <td className="px-3 py-1.5">{reemplazado ? <span className="text-xs">Corregido</span> : <EstadoCumplimiento estado={r.estadoCumplimiento} variante="punto" className="text-xs" />}</td>
            <td className="px-3 py-1.5 min-w-[10rem]">
                {r.comentario ?? <span className="text-muted-foreground">—</span>}
                {reemplazado && r.reemplazadoPor && (
                    <span className="block text-xs">Reemplazado por {formatearValor(r.reemplazadoPor.valor, kpi)}{r.reemplazadoPor.usuario ? ` (${r.reemplazadoPor.usuario}, ${fechaHora(r.reemplazadoPor.fecha)})` : ''}</span>
                )}
            </td>
            <td className="px-3 py-1.5 whitespace-nowrap text-xs">
                <span className="tabular-nums">{fechaHora(r.fecha)}</span>
                <span className="block text-muted-foreground">
                    {r.origen === 'automatico' ? 'Dataset' : r.usuario ?? '—'}
                    {r.origen === 'manual' && kpi.automatico ? ' · a mano' : ''}
                </span>
            </td>
        </tr>
    );
}
