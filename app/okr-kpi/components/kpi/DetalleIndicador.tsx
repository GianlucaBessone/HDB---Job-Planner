'use client';

import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { Pencil, PenLine, RefreshCw } from 'lucide-react';
import { Badge, BarraAvance, Button, Drawer, EmptyState, ErrorState, EstadoCumplimiento, LoadingState, Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { COLOR_ESTADO, formatoEje } from '@/lib/graficos/tema';
import { ETIQUETA_AGREGACION } from '@/lib/okr/esquemas';
import { ETIQUETA_SENTIDO, ETIQUETA_TIPO_VALOR, calcularCumplimiento, formatearValor, limitesRango, textoObjetivo, umbralRiesgo } from '@/lib/okr/indicadores';
import { etiquetaCorta, periodoDeClave } from '@/lib/okr/periodos';
import type { DetalleKpi, KpiFila, RegistroFila } from '@/lib/okr/tipos';
import { fechaCorta, fechaHora } from '../okr/formato';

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
}: {
    kpiId: string | null;
    /** Cambia después de registrar o editar: vuelve a pedir el detalle. */
    version: number;
    puedeGestionar: boolean;
    onCerrar: () => void;
    onRegistrar: (k: KpiFila) => void;
    onActualizar: (k: KpiFila) => void;
    onEditar: (k: KpiFila) => void;
    onIrAPlanes?: () => void;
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
    const hoy = new Date().toISOString().slice(0, 10);

    const acciones = k && puedeGestionar ? (
        <div className="flex items-center gap-2">
            {k.automatico ? (
                <Button size="sm" icon={<RefreshCw />} onClick={() => onActualizar(k)} disabled={k.estado !== 'Activo'}>Actualizar ahora</Button>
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

                        <PanelGrafico
                            titulo="Evolución"
                            subtitulo={`Últimos ${vigentes.length} ${vigentes.length === 1 ? 'período registrado' : 'períodos registrados'}`}
                            ayuda="Valor vigente de cada período. El color de cada punto es su cumplimiento; las líneas, el objetivo y el umbral de riesgo (o el rango aceptable)."
                            alto="M"
                            opcion={opcion}
                            vacio={vigentes.length === 0}
                            mensajeVacio="Todavía no hay registros."
                        />

                        <section aria-labelledby="ficha-kpi">
                            <h3 id="ficha-kpi" className="mb-2 text-sm font-semibold text-foreground">Ficha</h3>
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                                <Dato termino="Objetivo vinculado">{k.okr ? `${k.okr.codigoOkr} · ${k.okr.nombre}` : 'Sin objetivo'}</Dato>
                                <Dato termino="Responsable de carga">{k.responsableCarga?.nombreCompleto ?? 'Sin asignar'}</Dato>
                                <Dato termino="Frecuencia">{k.frecuencia}</Dato>
                                <Dato termino="Tipo de valor">{ETIQUETA_TIPO_VALOR[k.tipoValor]}{k.unidadMedida && k.tipoValor !== 'porcentaje' ? ` (${k.unidadMedida})` : ''}</Dato>
                                <Dato termino="Origen">
                                    {k.automatico ? (
                                        <>
                                            Dataset {k.dataset ? `${k.dataset.codigoDataset} · ${k.dataset.nombre}` : '(sin dataset)'}
                                            <span className="block text-xs text-muted-foreground">
                                                {k.funcionAgregacion ? ETIQUETA_AGREGACION[k.funcionAgregacion.toUpperCase() as keyof typeof ETIQUETA_AGREGACION] ?? k.funcionAgregacion : 'Primer valor'}
                                                {k.campoValor ? ` de ${k.campoValor}` : ''}
                                                {k.permiteCargaManual ? ' · admite carga manual' : ''}
                                            </span>
                                        </>
                                    ) : 'Carga manual'}
                                </Dato>
                                {k.esSgi && <Dato termino="SGI">Objetivo de calidad</Dato>}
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
                                {onIrAPlanes && detalle.planes.length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={onIrAPlanes}>Ver en Planes de acción</button>}
                            </div>
                            {detalle.planes.length === 0 ? (
                                <p className="text-sm text-muted-foreground">Sin planes de acción. Se abre uno al registrar un valor que no cumple.</p>
                            ) : (
                                <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                                    {detalle.planes.map(p => {
                                        const vencido = p.estado !== 'Cerrado' && !!p.fechaCompromiso && p.fechaCompromiso.slice(0, 10) < hoy;
                                        return (
                                            <li key={p.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-foreground">{p.descripcion}</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {p.responsable?.nombreCompleto ?? 'Sin responsable'}
                                                        {p.fechaCompromiso && <> · compromiso <span className={cn('tabular-nums', vencido && 'font-medium text-danger-700 dark:text-danger-400')}>{fechaCorta(p.fechaCompromiso)}{vencido ? ' (vencido)' : ''}</span></>}
                                                    </p>
                                                </div>
                                                <Badge tone={p.estado === 'Cerrado' ? 'neutral' : p.estado === 'En Curso' ? 'info' : 'warning'}>{p.estado}</Badge>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </section>
                    </>
                )}
            </div>
        </Drawer>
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
