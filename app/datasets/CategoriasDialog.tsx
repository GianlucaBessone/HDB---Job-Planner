'use client';

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button, Dialog, useConfirmar } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { cn } from '@/lib/cn';
import { errorDeRespuesta, type CategoriaDataset } from './tipos';

/** Alta, nombre, orden, activación y borrado de las categorías de datasets. */
export function CategoriasDialog({
    open,
    categorias,
    onClose,
    onCambio,
}: {
    open: boolean;
    categorias: CategoriaDataset[];
    onClose: () => void;
    onCambio: () => Promise<void> | void;
}) {
    const [nueva, setNueva] = useState('');
    const [editando, setEditando] = useState<{ id: string; nombre: string } | null>(null);
    const [ocupado, setOcupado] = useState(false);
    const [confirmar, dialogoConfirmar] = useConfirmar();

    const pedir = async (url: string, init: RequestInit, porDefecto: string) => {
        setOcupado(true);
        try {
            const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } });
            if (!res.ok) throw new Error(await errorDeRespuesta(res, porDefecto));
            await onCambio();
            return true;
        } catch (e: any) {
            showToast(e.message, 'error');
            return false;
        } finally {
            setOcupado(false);
        }
    };

    const agregar = async (e: React.FormEvent) => {
        e.preventDefault();
        const nombre = nueva.trim();
        if (!nombre) return;
        if (await pedir('/api/datasets/categorias', { method: 'POST', body: JSON.stringify({ nombre }) }, 'No se pudo crear la categoría')) {
            setNueva('');
            showToast(`Categoría "${nombre}" creada`, 'success');
        }
    };

    const renombrar = async () => {
        if (!editando) return;
        const nombre = editando.nombre.trim();
        if (!nombre) return;
        if (await pedir(`/api/datasets/categorias/${editando.id}`, { method: 'PUT', body: JSON.stringify({ nombre }) }, 'No se pudo renombrar')) {
            setEditando(null);
        }
    };

    const mover = async (indice: number, delta: number) => {
        const ids = categorias.map(c => c.id);
        const destino = indice + delta;
        if (destino < 0 || destino >= ids.length) return;
        [ids[indice], ids[destino]] = [ids[destino], ids[indice]];
        await pedir('/api/datasets/categorias', { method: 'PUT', body: JSON.stringify({ orden: ids }) }, 'No se pudo reordenar');
    };

    const borrar = async (c: CategoriaDataset) => {
        const cantidad = c._count?.datasets ?? 0;
        const seguidores = c._count?.suscripciones ?? 0;
        const ok = await confirmar({
            title: `¿Eliminar la categoría "${c.nombre}"?`,
            message: cantidad > 0
                ? `${cantidad === 1 ? 'Su dataset queda' : `Sus ${cantidad} datasets quedan`} sin categoría. No se borra ningún dataset.`
                : 'No tiene datasets.',
            detail: seguidores > 0 ? `${seguidores === 1 ? 'Una persona deja' : `${seguidores} personas dejan`} de recibir los avisos de esta categoría.` : undefined,
            confirmLabel: 'Eliminar categoría',
            tone: 'danger',
        });
        if (!ok) return;
        if (await pedir(`/api/datasets/categorias/${c.id}`, { method: 'DELETE' }, 'No se pudo eliminar')) {
            showToast(`Categoría "${c.nombre}" eliminada`, 'success');
        }
    };

    return (
        <>
            <Dialog
                open={open}
                onClose={onClose}
                title="Categorías de datasets"
                description="Ordenan y agrupan el listado. Una categoría desactivada sigue mostrando sus datasets, pero no se puede elegir para uno nuevo."
                size="md"
                footer={<Button variant="secondary" onClick={onClose}>Cerrar</Button>}
            >
                <ul className="divide-y divide-border rounded-lg border border-border">
                    {categorias.map((c, i) => (
                        <li key={c.id} className="flex items-center gap-2 px-2 py-1.5">
                            <div className="flex flex-col">
                                <button type="button" className="btn btn-ghost btn-icon-inline h-4 w-5 p-0 min-h-0" aria-label={`Subir ${c.nombre}`} disabled={ocupado || i === 0} onClick={() => mover(i, -1)}>
                                    <ArrowUp className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button type="button" className="btn btn-ghost btn-icon-inline h-4 w-5 p-0 min-h-0" aria-label={`Bajar ${c.nombre}`} disabled={ocupado || i === categorias.length - 1} onClick={() => mover(i, 1)}>
                                    <ArrowDown className="w-3 h-3" aria-hidden="true" />
                                </button>
                            </div>
                            {editando?.id === c.id ? (
                                <form className="flex flex-1 items-center gap-1" onSubmit={e => { e.preventDefault(); renombrar(); }}>
                                    <input
                                        autoFocus
                                        className="input h-8 min-h-0 text-sm flex-1"
                                        value={editando.nombre}
                                        maxLength={80}
                                        aria-label="Nombre de la categoría"
                                        onChange={e => setEditando({ id: c.id, nombre: e.target.value })}
                                        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setEditando(null); } }}
                                    />
                                    <button type="submit" className="btn btn-ghost btn-icon btn-sm" aria-label="Guardar nombre" disabled={ocupado || !editando.nombre.trim()}><Check aria-hidden="true" /></button>
                                    <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Cancelar" onClick={() => setEditando(null)}><X aria-hidden="true" /></button>
                                </form>
                            ) : (
                                <>
                                    <div className="min-w-0 flex-1">
                                        <span className={cn('text-[13px]', c.activa ? 'text-foreground' : 'text-muted-foreground line-through')}>{c.nombre}</span>
                                        <span className="ml-2 text-[12px] text-muted-foreground tabular-nums">
                                            {c._count?.datasets ?? 0} {(c._count?.datasets ?? 0) === 1 ? 'dataset' : 'datasets'}
                                        </span>
                                    </div>
                                    <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
                                        <input
                                            type="checkbox"
                                            checked={c.activa}
                                            disabled={ocupado}
                                            onChange={e => pedir(`/api/datasets/categorias/${c.id}`, { method: 'PUT', body: JSON.stringify({ activa: e.target.checked }) }, 'No se pudo cambiar')}
                                        />
                                        Activa
                                    </label>
                                    <button type="button" className="btn btn-ghost btn-icon btn-sm btn-icon-inline" aria-label={`Renombrar ${c.nombre}`} disabled={ocupado} onClick={() => setEditando({ id: c.id, nombre: c.nombre })}>
                                        <Pencil aria-hidden="true" />
                                    </button>
                                    <button type="button" className="btn btn-danger-ghost btn-icon btn-sm btn-icon-inline" aria-label={`Eliminar ${c.nombre}`} disabled={ocupado} onClick={() => borrar(c)}>
                                        <Trash2 aria-hidden="true" />
                                    </button>
                                </>
                            )}
                        </li>
                    ))}
                    {categorias.length === 0 && <li className="px-3 py-4 text-[13px] text-muted-foreground">Todavía no hay categorías.</li>}
                </ul>
                <form onSubmit={agregar} className="mt-3 flex items-center gap-2">
                    <input
                        className="input h-9 min-h-0 text-sm flex-1"
                        placeholder="Nueva categoría"
                        aria-label="Nombre de la nueva categoría"
                        value={nueva}
                        maxLength={80}
                        onChange={e => setNueva(e.target.value)}
                    />
                    <Button type="submit" variant="secondary" icon={<Plus />} disabled={ocupado || !nueva.trim()}>Agregar</Button>
                </form>
            </Dialog>
            {dialogoConfirmar}
        </>
    );
}

export default CategoriasDialog;
