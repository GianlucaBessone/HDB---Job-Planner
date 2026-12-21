'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Dialog, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { errorDeRespuesta, type CategoriaDataset, type Suscripcion } from './tipos';

/** Las suscripciones propias a avisos de falla: datasets y categorías, con sus opciones. */
export function AvisosDialog({
    open,
    categorias,
    onClose,
    onCambio,
}: {
    open: boolean;
    categorias: CategoriaDataset[];
    onClose: () => void;
    onCambio: () => void;
}) {
    const [lista, setLista] = useState<Suscripcion[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [ocupado, setOcupado] = useState(false);
    const [categoria, setCategoria] = useState('');

    const cargar = useCallback(async () => {
        setError(null);
        try {
            const res = await fetch('/api/datasets/suscripciones');
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudieron cargar tus avisos'));
            setLista(await res.json());
        } catch (e: any) {
            setError(e.message);
        }
    }, []);

    useEffect(() => { if (open) cargar(); }, [open, cargar]);

    const pedir = async (url: string, init: RequestInit) => {
        setOcupado(true);
        try {
            const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } });
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudo guardar'));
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

    const actualizar = (s: Suscripcion, cambios: Partial<Pick<Suscripcion, 'push' | 'avisarRecuperacion'>>) =>
        pedir('/api/datasets/suscripciones', {
            method: 'POST',
            body: JSON.stringify(s.datasetId ? { datasetId: s.datasetId, ...cambios } : { categoriaId: s.categoriaId, ...cambios }),
        });

    const porCategoria = (lista ?? []).filter(s => s.categoriaId);
    const porDataset = (lista ?? []).filter(s => s.datasetId).sort((a, b) => (a.dataset?.codigoDataset ?? '').localeCompare(b.dataset?.codigoDataset ?? ''));
    const disponibles = categorias.filter(c => c.activa && !porCategoria.some(s => s.categoriaId === c.id));

    const fila = (s: Suscripcion) => (
        <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
            <span className="min-w-0 flex-1 text-[13px] text-foreground truncate">
                {s.dataset ? <><span className="text-muted-foreground tabular-nums">{s.dataset.codigoDataset}</span> {s.dataset.nombre}</> : `Categoría ${s.categoria?.nombre}`}
            </span>
            <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <input type="checkbox" checked={s.avisarRecuperacion} disabled={ocupado} onChange={e => actualizar(s, { avisarRecuperacion: e.target.checked })} />
                Recuperación
            </label>
            <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <input type="checkbox" checked={s.push} disabled={ocupado} onChange={e => actualizar(s, { push: e.target.checked })} />
                Push
            </label>
            <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm btn-icon-inline"
                aria-label={`Dejar de seguir ${s.dataset ? s.dataset.codigoDataset : `la categoría ${s.categoria?.nombre}`}`}
                disabled={ocupado}
                onClick={() => pedir(`/api/datasets/suscripciones?id=${s.id}`, { method: 'DELETE' })}
            >
                <X aria-hidden="true" />
            </button>
        </li>
    );

    return (
        <Dialog
            open={open}
            onClose={onClose}
            title="Mis avisos de falla"
            description="Te avisamos cuando un dataset que seguís falla por primera vez y, si sigue fallando, una vez por día. Si seguís una categoría, recibís los avisos de todos sus datasets."
            size="lg"
            footer={<Button variant="secondary" onClick={onClose}>Cerrar</Button>}
        >
            {error ? (
                <ErrorState title="No se pudieron cargar tus avisos" description={error} onRetry={cargar} />
            ) : !lista ? (
                <div className="space-y-2" aria-busy="true"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
            ) : (
                <div className="space-y-4">
                    <section className="space-y-2">
                        <h3 className="text-[11px] font-semibold uppercase text-muted-foreground">Categorías</h3>
                        {porCategoria.length > 0 && <ul className="divide-y divide-border rounded-lg border border-border">{porCategoria.map(fila)}</ul>}
                        <div className="flex items-center gap-2">
                            <select className="input h-9 min-h-0 text-sm flex-1" aria-label="Categoría a seguir" value={categoria} onChange={e => setCategoria(e.target.value)}>
                                <option value="">Seguir una categoría…</option>
                                {disponibles.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                            </select>
                            <Button
                                variant="secondary"
                                icon={<Plus />}
                                disabled={!categoria || ocupado}
                                onClick={async () => {
                                    if (await pedir('/api/datasets/suscripciones', { method: 'POST', body: JSON.stringify({ categoriaId: categoria }) })) setCategoria('');
                                }}
                            >
                                Seguir
                            </Button>
                        </div>
                    </section>
                    <section className="space-y-2">
                        <h3 className="text-[11px] font-semibold uppercase text-muted-foreground">Datasets ({porDataset.length})</h3>
                        {porDataset.length > 0 ? (
                            <ul className="divide-y divide-border rounded-lg border border-border">{porDataset.map(fila)}</ul>
                        ) : (
                            <EmptyState compact title="No seguís ningún dataset" description="Usá “Seguir” en el menú de un dataset o en su panel." />
                        )}
                    </section>
                </div>
            )}
        </Dialog>
    );
}

export default AvisosDialog;
