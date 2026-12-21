'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BellOff, BellRing, UserPlus, X } from 'lucide-react';
import { Button, ErrorState, PersonaSelect, Skeleton } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { errorDeRespuesta, type DatasetFila, type Operador, type Suscripcion } from './tipos';

/**
 * Avisos de falla de un dataset: seguirlo (con sus opciones) y, con gestionar datasets, quiénes los reciben
 * (directo o por la categoría) y agregar o quitar personas.
 */
export function SuscriptoresDataset({
    dataset,
    usuarioId,
    puedeGestionar,
    operadores,
    onCambio,
}: {
    dataset: DatasetFila;
    usuarioId: string;
    puedeGestionar: boolean;
    operadores: Operador[];
    onCambio: () => void;
}) {
    const [suscripciones, setSuscripciones] = useState<Suscripcion[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [ocupado, setOcupado] = useState(false);
    const [nueva, setNueva] = useState('');

    const cargar = useCallback(async () => {
        setError(null);
        try {
            const url = puedeGestionar ? `/api/datasets/suscripciones?datasetId=${dataset.id}` : '/api/datasets/suscripciones';
            const res = await fetch(url);
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudieron cargar los avisos'));
            const lista: Suscripcion[] = await res.json();
            setSuscripciones(
                puedeGestionar ? lista : lista.filter(s => s.datasetId === dataset.id || (s.categoriaId && s.categoriaId === dataset.categoriaId))
            );
        } catch (e: any) {
            setError(e.message);
        }
    }, [dataset.id, dataset.categoriaId, puedeGestionar]);

    useEffect(() => { cargar(); }, [cargar]);

    const mia = suscripciones?.find(s => s.operatorId === usuarioId && s.datasetId === dataset.id) ?? null;
    const miaPorCategoria = suscripciones?.find(s => s.operatorId === usuarioId && s.categoriaId && s.categoriaId === dataset.categoriaId) ?? null;

    const guardar = async (cuerpo: Record<string, unknown>, exito?: string) => {
        setOcupado(true);
        try {
            const res = await fetch('/api/datasets/suscripciones', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ datasetId: dataset.id, ...cuerpo }),
            });
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudo guardar'));
            if (exito) showToast(exito, 'success');
            await cargar();
            onCambio();
            return true;
        } catch (e: any) {
            showToast(e.message, 'error');
            return false;
        } finally {
            setOcupado(false);
        }
    };

    const quitar = async (s: Suscripcion, exito: string) => {
        setOcupado(true);
        try {
            const res = await fetch(`/api/datasets/suscripciones?id=${s.id}`, { method: 'DELETE' });
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudo quitar'));
            showToast(exito, 'success');
            await cargar();
            onCambio();
        } catch (e: any) {
            showToast(e.message, 'error');
        } finally {
            setOcupado(false);
        }
    };

    const otros = useMemo(
        () => (suscripciones ?? []).filter(s => s.operatorId !== usuarioId).sort((a, b) => a.operator.nombreCompleto.localeCompare(b.operator.nombreCompleto)),
        [suscripciones, usuarioId]
    );
    const yaSuscriptos = new Set((suscripciones ?? []).filter(s => s.datasetId === dataset.id).map(s => s.operatorId));
    const candidatos = operadores.filter(o => !yaSuscriptos.has(o.id));

    if (error) return <ErrorState title="No se pudieron cargar los avisos" description={error} onRetry={cargar} />;
    if (!suscripciones) return <div className="space-y-2" aria-busy="true"><Skeleton className="h-12 w-full" /><Skeleton className="h-24 w-full" /></div>;

    return (
        <div className="space-y-5">
            <p className="text-[13px] text-muted-foreground">
                Se avisa cuando el dataset falla por primera vez y, si sigue fallando, una vez por día. El aviso llega al centro
                de notificaciones y, si está activado, como notificación push.
            </p>

            <section className="rounded-lg border border-border p-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-[13px] font-medium text-foreground">
                            {mia ? 'Seguís este dataset' : miaPorCategoria ? `Recibís sus avisos por la categoría ${miaPorCategoria.categoria?.nombre}` : 'No seguís este dataset'}
                        </p>
                        {!mia && !miaPorCategoria && <p className="text-[12px] text-muted-foreground">Seguilo para enterarte cuando falle.</p>}
                    </div>
                    {mia ? (
                        <Button variant="secondary" size="sm" icon={<BellOff />} disabled={ocupado} onClick={() => quitar(mia, 'Dejaste de seguir el dataset')}>
                            Dejar de seguir
                        </Button>
                    ) : (
                        <Button variant="tonal" size="sm" icon={<BellRing />} disabled={ocupado} onClick={() => guardar({}, 'Ahora seguís el dataset')}>
                            Seguir
                        </Button>
                    )}
                </div>
                {mia && (
                    <div className="flex flex-col gap-2 text-[13px]">
                        <label className="inline-flex items-center gap-2">
                            <input type="checkbox" checked={mia.avisarRecuperacion} disabled={ocupado} onChange={e => guardar({ avisarRecuperacion: e.target.checked })} />
                            Avisarme también cuando vuelva a funcionar
                        </label>
                        <label className="inline-flex items-center gap-2">
                            <input type="checkbox" checked={mia.push} disabled={ocupado} onChange={e => guardar({ push: e.target.checked })} />
                            Notificación push en el celular
                        </label>
                    </div>
                )}
            </section>

            {puedeGestionar && (
                <section className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Otras personas que reciben los avisos ({otros.length})
                    </h3>
                    {otros.length === 0 ? (
                        <p className="text-[13px] text-muted-foreground">Nadie más.</p>
                    ) : (
                        <ul className="divide-y divide-border rounded-lg border border-border">
                            {otros.map(s => (
                                <li key={s.id} className="flex items-center gap-3 px-3 py-2">
                                    <div className="min-w-0 flex-1">
                                        <p className="text-[13px] text-foreground truncate">
                                            {s.operator.nombreCompleto}
                                            {!s.operator.activo && <span className="text-muted-foreground"> (inactivo)</span>}
                                        </p>
                                        <p className="text-[12px] text-muted-foreground">
                                            {s.categoriaId ? `Por la categoría ${s.categoria?.nombre}` : 'Directo'}
                                            {s.avisarRecuperacion && ' · también recuperaciones'}
                                            {!s.push && ' · sin push'}
                                        </p>
                                    </div>
                                    {s.datasetId === dataset.id && (
                                        <button
                                            type="button"
                                            className="btn btn-ghost btn-icon btn-sm btn-icon-inline"
                                            aria-label={`Quitar a ${s.operator.nombreCompleto}`}
                                            disabled={ocupado}
                                            onClick={() => quitar(s, `${s.operator.nombreCompleto} ya no recibe los avisos`)}
                                        >
                                            <X aria-hidden="true" />
                                        </button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="flex items-end gap-2 pt-1">
                        <PersonaSelect
                            className="flex-1"
                            size="md"
                            label="Agregar a alguien"
                            personas={candidatos}
                            value={nueva}
                            onChange={setNueva}
                            placeholder="Elegí una persona…"
                        />
                        <Button
                            variant="secondary"
                            size="md"
                            icon={<UserPlus />}
                            disabled={!nueva || ocupado}
                            onClick={async () => {
                                const nombre = operadores.find(o => o.id === nueva)?.nombreCompleto ?? 'La persona';
                                if (await guardar({ operatorId: nueva }, `${nombre} va a recibir los avisos`)) setNueva('');
                            }}
                        >
                            Agregar
                        </Button>
                    </div>
                    <p className="text-[12px] text-muted-foreground">Solo reciben avisos quienes tienen acceso a datasets.</p>
                </section>
            )}
        </div>
    );
}

export default SuscriptoresDataset;
