'use client';

import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { showToast } from '@/components/Toast';
import { Button, Drawer, EmptyState, ErrorState, LoadingState, Switch, useConfirmar } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { CategoriaFila } from '@/lib/okr/tipos';

/**
 * Catálogo de categorías de indicadores (Calidad, Productividad, Seguridad…). Una categoría en uso no se borra: se
 * desactiva (deja de ofrecerse y los indicadores que la tienen la conservan).
 */
export default function CategoriasKpi({
    abierto,
    onCerrar,
    onCambio,
}: {
    abierto: boolean;
    onCerrar: () => void;
    onCambio: (categorias: CategoriaFila[]) => void;
}) {
    const [categorias, setCategorias] = useState<CategoriaFila[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [nueva, setNueva] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [huboCambios, setHuboCambios] = useState(false);
    const [confirmar, dialogo] = useConfirmar();

    const cargar = async () => {
        setError(null);
        try {
            const r = await fetch('/api/okr-kpi/categorias');
            const json = await r.json().catch(() => null);
            if (!r.ok) throw new Error(json?.error || 'No se pudieron leer las categorías');
            setCategorias(json);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudieron leer las categorías');
        }
    };

    useEffect(() => {
        if (abierto) {
            setHuboCambios(false);
            cargar();
        }
    }, [abierto]);

    const cerrar = () => {
        if (huboCambios && categorias) onCambio(categorias);
        onCerrar();
    };

    const enviar = async (url: string, method: string, cuerpo?: unknown, exito?: string): Promise<boolean> => {
        setOcupado(true);
        try {
            const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                showToast(json?.error || 'No se pudo guardar', 'error');
                return false;
            }
            setHuboCambios(true);
            await cargar();
            if (exito) showToast(exito);
            return true;
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
            return false;
        } finally {
            setOcupado(false);
        }
    };

    const crear = async (e: React.FormEvent) => {
        e.preventDefault();
        if (nueva.trim().length < 2) return;
        if (await enviar('/api/okr-kpi/categorias', 'POST', { nombre: nueva }, `Categoría "${nueva.trim()}" creada`)) setNueva('');
    };

    const borrar = async (c: CategoriaFila) => {
        const ok = await confirmar({
            title: `¿Borrar la categoría "${c.nombre}"?`,
            message: 'No la usa ningún indicador. Se puede volver a crear cuando haga falta.',
            confirmLabel: 'Borrar',
            tone: 'danger',
        });
        if (ok) await enviar(`/api/okr-kpi/categorias/${c.id}`, 'DELETE', undefined, `Categoría "${c.nombre}" borrada`);
    };

    return (
        <Drawer isOpen={abierto} onClose={cerrar} size="md" title="Categorías de indicadores" subtitle="Agrupan los indicadores y sus filtros">
            <div className="space-y-4 p-5">
                <form onSubmit={crear} className="flex gap-2">
                    <input
                        className="input flex-1"
                        value={nueva}
                        onChange={e => setNueva(e.target.value)}
                        placeholder="Nueva categoría (p. ej., Seguridad)"
                        aria-label="Nombre de la nueva categoría"
                        maxLength={60}
                        disabled={ocupado}
                    />
                    <Button type="submit" icon={<Plus />} disabled={ocupado || nueva.trim().length < 2}>Agregar</Button>
                </form>

                {error ? (
                    <ErrorState description={error} onRetry={cargar} />
                ) : !categorias ? (
                    <LoadingState label="Cargando categorías…" />
                ) : categorias.length === 0 ? (
                    <EmptyState compact title="Todavía no hay categorías" description="Creá la primera arriba: Calidad, Productividad, Seguridad, Costos…" />
                ) : (
                    <ul className="divide-y divide-border border border-border rounded-lg bg-card">
                        {categorias.map(c => (
                            <li key={c.id} className="px-2.5 py-1.5">
                                <FilaCategoria categoria={c} ocupado={ocupado} onEnviar={enviar} onBorrar={() => borrar(c)} />
                            </li>
                        ))}
                    </ul>
                )}
                <p className="text-xs text-muted-foreground">
                    Desactivar una categoría deja de ofrecerla al cargar indicadores; los que ya la tienen la conservan.
                </p>
            </div>
            {dialogo}
        </Drawer>
    );
}

function FilaCategoria({
    categoria,
    ocupado,
    onEnviar,
    onBorrar,
}: {
    categoria: CategoriaFila;
    ocupado: boolean;
    onEnviar: (url: string, method: string, cuerpo?: unknown, exito?: string) => Promise<boolean>;
    onBorrar: () => void;
}) {
    const [editando, setEditando] = useState(false);
    const [nombre, setNombre] = useState(categoria.nombre);
    useEffect(() => setNombre(categoria.nombre), [categoria.nombre]);

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        if (nombre.trim() === categoria.nombre) return setEditando(false);
        if (await onEnviar(`/api/okr-kpi/categorias/${categoria.id}`, 'PUT', { nombre }, 'Nombre guardado')) setEditando(false);
    };

    return (
        <div className={cn('flex items-center gap-2 min-h-8', !categoria.activa && 'text-muted-foreground')}>
            {editando ? (
                <form onSubmit={guardar} className="flex flex-1 items-center gap-1">
                    <input className="input h-8 min-h-0 flex-1 text-sm" value={nombre} onChange={e => setNombre(e.target.value)} maxLength={60} autoFocus aria-label={`Nombre de ${categoria.nombre}`} />
                    <Button type="submit" size="icon-sm" variant="ghost" aria-label="Guardar nombre" disabled={ocupado || nombre.trim().length < 2}><Check /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Cancelar" onClick={() => { setNombre(categoria.nombre); setEditando(false); }}><X /></Button>
                </form>
            ) : (
                <>
                    <span className={cn('flex-1 min-w-0 truncate text-sm font-medium text-foreground', !categoria.activa && 'line-through decoration-1 text-muted-foreground')}>{categoria.nombre}</span>
                    <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {categoria.usos === 0 ? 'sin uso' : `${categoria.usos} ${categoria.usos === 1 ? 'indicador' : 'indicadores'}`}
                    </span>
                    <Button size="icon-sm" variant="ghost" aria-label={`Cambiar el nombre de ${categoria.nombre}`} title="Cambiar el nombre" onClick={() => setEditando(true)} disabled={ocupado}><Pencil /></Button>
                    <Switch
                        checked={categoria.activa}
                        onChange={v => onEnviar(`/api/okr-kpi/categorias/${categoria.id}`, 'PUT', { activa: v }, v ? `"${categoria.nombre}" activada` : `"${categoria.nombre}" desactivada`)}
                        label={<span className="sr-only">{categoria.activa ? `Desactivar ${categoria.nombre}` : `Activar ${categoria.nombre}`}</span>}
                        disabled={ocupado}
                    />
                    <Button
                        size="icon-sm"
                        variant="danger-ghost"
                        aria-label={`Borrar ${categoria.nombre}`}
                        title={categoria.usos > 0 ? `La ${categoria.usos === 1 ? 'usa un indicador' : `usan ${categoria.usos} indicadores`}: desactivala` : 'Borrar'}
                        onClick={onBorrar}
                        disabled={ocupado || categoria.usos > 0}
                    >
                        <Trash2 />
                    </Button>
                </>
            )}
        </div>
    );
}
