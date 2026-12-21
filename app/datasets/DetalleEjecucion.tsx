'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, Copy, Lightbulb } from 'lucide-react';
import { ErrorState, Skeleton } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { duracionLegible } from '@/lib/datos/listadoDatasets';
import { esFallida } from '@/lib/datos/filtrosEjecuciones';
import { EstadoEjecucionBadge, iniciadoPor, origenLegible } from './Distintivos';
import { errorDeRespuesta, type EjecucionDetalle } from './tipos';

const fechaHora = (f: string | null) =>
    f
        ? new Date(f).toLocaleString('es-AR', {
            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
        })
        : '—';

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
    return (
        <div className="min-w-0">
            <dt className="text-[11px] font-semibold uppercase text-muted-foreground">{etiqueta}</dt>
            <dd className="mt-0.5 text-[13px] text-foreground truncate">{children}</dd>
        </div>
    );
}

/** Detalle de una ejecución: datos, error en lenguaje llano con sugerencia, variables, SQL y detalle técnico. */
export function DetalleEjecucion({ datasetId, ejecucionId }: { datasetId: string; ejecucionId: string }) {
    const [detalle, setDetalle] = useState<EjecucionDetalle | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [copiado, setCopiado] = useState(false);

    const cargar = useCallback(async () => {
        setError(null);
        setDetalle(null);
        try {
            const res = await fetch(`/api/datasets/${datasetId}/ejecuciones/${ejecucionId}`);
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudo cargar la ejecución'));
            setDetalle(await res.json());
        } catch (e: any) {
            setError(e.message);
        }
    }, [datasetId, ejecucionId]);

    useEffect(() => { cargar(); }, [cargar]);

    const copiarSQL = async () => {
        if (!detalle?.consultaEjecutada) return;
        try {
            await navigator.clipboard.writeText(detalle.consultaEjecutada);
            setCopiado(true);
            setTimeout(() => setCopiado(false), 1500);
        } catch {
            showToast('No se pudo copiar', 'error');
        }
    };

    if (error) return <ErrorState title="No se pudo cargar la ejecución" description={error} onRetry={cargar} />;
    if (!detalle) {
        return (
            <div className="space-y-3" aria-busy="true">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-32 w-full" />
            </div>
        );
    }

    const fallida = esFallida(detalle.estado);
    const variables = Object.entries(detalle.variables ?? {});
    const tecnico = detalle.errorDetalle?.tecnico;
    const sugerencia = detalle.errorDetalle?.sugerencia;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <EstadoEjecucionBadge estado={detalle.estado} />
                <span className="text-[13px] text-muted-foreground">{fechaHora(detalle.fechaEjecucion)}</span>
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
                <Dato etiqueta="Inicio">{fechaHora(detalle.fechaEjecucion)}</Dato>
                <Dato etiqueta="Fin">{detalle.estado === 'EnCurso' ? 'En curso' : fechaHora(detalle.fechaFin)}</Dato>
                <Dato etiqueta="Duración">{detalle.estado === 'EnCurso' ? '—' : duracionLegible(detalle.duracionMs)}</Dato>
                <Dato etiqueta="Filas">{detalle.estado === 'Exitosa' ? detalle.cantidadRegistros.toLocaleString('es-AR') : '—'}</Dato>
                <Dato etiqueta="Origen">{origenLegible(detalle.origen)}</Dato>
                <Dato etiqueta="Iniciada por">{iniciadoPor(detalle)}</Dato>
                {detalle.kpi && (
                    <Dato etiqueta="Indicador">
                        <Link href="/okr-kpi" className="text-primary hover:underline">{detalle.kpi.codigoKpi} · {detalle.kpi.nombre}</Link>
                    </Dato>
                )}
            </dl>

            {fallida && detalle.mensajeError && (
                <div className="rounded-lg border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/30 p-3 space-y-2">
                    <p className="flex items-start gap-2 text-[13px] text-danger-800 dark:text-danger-300">
                        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{detalle.mensajeError}</span>
                    </p>
                    {sugerencia && (
                        <p className="flex items-start gap-2 text-[13px] text-foreground">
                            <Lightbulb className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span>{sugerencia}</span>
                        </p>
                    )}
                    {detalle.errorDetalle?.errores && detalle.errorDetalle.errores.length > 1 && (
                        <ul className="list-disc pl-6 text-[13px] text-danger-800 dark:text-danger-300">
                            {detalle.errorDetalle.errores.map((e, i) => <li key={i}>{e}</li>)}
                        </ul>
                    )}
                </div>
            )}

            {variables.length > 0 && (
                <section>
                    <h3 className="text-[11px] font-semibold uppercase text-muted-foreground mb-1">Variables</h3>
                    <table className="w-full text-[13px]">
                        <tbody>
                            {variables.map(([nombre, valor]) => (
                                <tr key={nombre} className="border-b border-border last:border-0">
                                    <td className="py-1 pr-3 font-mono text-muted-foreground whitespace-nowrap">{`{{${nombre}}}`}</td>
                                    <td className="py-1 font-mono">{valor}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            )}

            {detalle.consultaEjecutada && (
                <section>
                    <div className="flex items-center justify-between mb-1">
                        <h3 className="text-[11px] font-semibold uppercase text-muted-foreground">Consulta ejecutada</h3>
                        <button type="button" onClick={copiarSQL} className="btn btn-ghost btn-sm">
                            {copiado ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                            {copiado ? 'Copiado' : 'Copiar'}
                        </button>
                    </div>
                    <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-[12px] leading-relaxed font-mono whitespace-pre-wrap break-words">
                        {detalle.consultaEjecutada}
                    </pre>
                </section>
            )}

            {fallida && (tecnico || detalle.errorCodigo) && (
                <details className="rounded-lg border border-border">
                    <summary className="cursor-pointer select-none px-3 py-2 text-[13px] text-muted-foreground">Detalle técnico</summary>
                    <dl className="px-3 pb-3 space-y-2 text-[12px]">
                        {detalle.errorCodigo && (
                            <div>
                                <dt className="text-muted-foreground">Código</dt>
                                <dd className="font-mono">{detalle.errorCodigo}</dd>
                            </div>
                        )}
                        {tecnico && (
                            <div>
                                <dt className="text-muted-foreground">Mensaje de la base de datos</dt>
                                <dd className="font-mono whitespace-pre-wrap break-words">{tecnico}</dd>
                            </div>
                        )}
                        <div>
                            <dt className="text-muted-foreground">Límites del dataset</dt>
                            <dd>{detalle.dataset.timeoutSegundos} s · {detalle.dataset.limiteRegistros.toLocaleString('es-AR')} filas</dd>
                        </div>
                    </dl>
                </details>
            )}
        </div>
    );
}

export default DetalleEjecucion;
