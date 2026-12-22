'use client';

import React, { useEffect, useState } from 'react';
import { Check, CornerDownRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import { showToast } from '@/components/Toast';
import { Button, Drawer, EmptyState, ErrorState, LoadingState, Switch, useConfirmar } from '@/components/ui';
import { cn } from '@/lib/cn';
import { textoUsos } from '@/lib/okr/objetivos';
import type { AreaFila } from '@/lib/okr/tipos';

/**
 * Catálogo de áreas y sectores de los objetivos. Un área o sector en uso no se borra: se desactiva (deja de
 * ofrecerse, y los objetivos que lo tienen lo conservan).
 */
export default function AreasSectores({
    abierto,
    onCerrar,
    onCambio,
}: {
    abierto: boolean;
    onCerrar: () => void;
    onCambio: (areas: AreaFila[]) => void;
}) {
    const [areas, setAreas] = useState<AreaFila[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [nueva, setNueva] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [huboCambios, setHuboCambios] = useState(false);
    const [confirmar, dialogo] = useConfirmar();

    const cargar = async () => {
        setError(null);
        try {
            const r = await fetch('/api/okr-kpi/areas');
            const json = await r.json().catch(() => null);
            if (!r.ok) throw new Error(json?.error || 'No se pudieron leer las áreas');
            setAreas(json);
            return json as AreaFila[];
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudieron leer las áreas');
            return null;
        }
    };

    useEffect(() => {
        if (abierto) {
            setHuboCambios(false);
            cargar();
        }
    }, [abierto]);

    const cerrar = () => {
        if (huboCambios && areas) onCambio(areas);
        onCerrar();
    };

    /** Llama a la API; si sale bien, recarga. Devuelve si salió bien. */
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

    const crearArea = async (e: React.FormEvent) => {
        e.preventDefault();
        if (nueva.trim().length < 2) return;
        if (await enviar('/api/okr-kpi/areas', 'POST', { nombre: nueva }, `Área "${nueva.trim()}" creada`)) setNueva('');
    };

    const borrar = async (a: AreaFila, esSector: boolean) => {
        const ok = await confirmar({
            title: `¿Borrar ${esSector ? 'el sector' : 'el área'} "${a.nombre}"?`,
            message: 'No la usa ningún objetivo. Se puede volver a crear cuando haga falta.',
            confirmLabel: 'Borrar',
            tone: 'danger',
        });
        if (ok) await enviar(`/api/okr-kpi/areas/${a.id}`, 'DELETE', undefined, `${esSector ? 'Sector' : 'Área'} "${a.nombre}" borrado`);
    };

    return (
        <Drawer isOpen={abierto} onClose={cerrar} size="md" title="Áreas y sectores" subtitle="Organizan los objetivos y sus filtros">
            <div className="space-y-4 p-5">
                <form onSubmit={crearArea} className="flex gap-2">
                    <input
                        className="input flex-1"
                        value={nueva}
                        onChange={e => setNueva(e.target.value)}
                        placeholder="Nueva área (p. ej., Producción)"
                        aria-label="Nombre de la nueva área"
                        maxLength={80}
                        disabled={ocupado}
                    />
                    <Button type="submit" icon={<Plus />} disabled={ocupado || nueva.trim().length < 2}>Agregar</Button>
                </form>

                {error ? (
                    <ErrorState description={error} onRetry={cargar} />
                ) : !areas ? (
                    <LoadingState label="Cargando áreas…" />
                ) : areas.length === 0 ? (
                    <EmptyState compact title="Todavía no hay áreas" description="Creá la primera arriba. Después podés agregarle sectores." />
                ) : (
                    <ul className="divide-y divide-border border border-border rounded-lg bg-card">
                        {areas.map(a => (
                            <li key={a.id} className="p-2.5">
                                <FilaArea area={a} ocupado={ocupado} onEnviar={enviar} onBorrar={() => borrar(a, false)} />
                                {a.sectores.length > 0 && (
                                    <ul className="mt-1.5 ml-6 space-y-1">
                                        {a.sectores.map(s => (
                                            <li key={s.id}>
                                                <FilaArea area={s} esSector padreActivo={a.activa} ocupado={ocupado} onEnviar={enviar} onBorrar={() => borrar(s, true)} />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {a.activa && <NuevoSector area={a} ocupado={ocupado} onEnviar={enviar} />}
                            </li>
                        ))}
                    </ul>
                )}
                <p className="text-xs text-muted-foreground">
                    Desactivar un área o un sector deja de ofrecerlo al cargar objetivos; los que ya lo tienen lo conservan. Desactivar un área desactiva también sus sectores.
                </p>
            </div>
            {dialogo}
        </Drawer>
    );
}

function FilaArea({
    area,
    esSector = false,
    padreActivo = true,
    ocupado,
    onEnviar,
    onBorrar,
}: {
    area: AreaFila;
    esSector?: boolean;
    padreActivo?: boolean;
    ocupado: boolean;
    onEnviar: (url: string, method: string, cuerpo?: unknown, exito?: string) => Promise<boolean>;
    onBorrar: () => void;
}) {
    const [editando, setEditando] = useState(false);
    const [nombre, setNombre] = useState(area.nombre);
    useEffect(() => setNombre(area.nombre), [area.nombre]);

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        if (nombre.trim() === area.nombre) return setEditando(false);
        if (await onEnviar(`/api/okr-kpi/areas/${area.id}`, 'PUT', { nombre }, 'Nombre guardado')) setEditando(false);
    };

    const usos = area.usos + (area.usosKpi ?? 0);
    const enUso = usos > 0 || area.sectores.length > 0;
    const motivoNoBorrar = area.sectores.length > 0 ? 'Tiene sectores' : usos > 0 ? `La ${usos === 1 ? 'usa' : 'usan'} ${textoUsos(area.usos, area.usosKpi ?? 0)}: desactivala` : undefined;

    return (
        <div className={cn('flex items-center gap-2 min-h-8', !area.activa && 'text-muted-foreground')}>
            {esSector && <CornerDownRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            {editando ? (
                <form onSubmit={guardar} className="flex flex-1 items-center gap-1">
                    <input className="input h-8 min-h-0 flex-1 text-sm" value={nombre} onChange={e => setNombre(e.target.value)} maxLength={80} autoFocus aria-label={`Nombre de ${area.nombre}`} />
                    <Button type="submit" size="icon-sm" variant="ghost" aria-label="Guardar nombre" disabled={ocupado || nombre.trim().length < 2}><Check /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Cancelar" onClick={() => { setNombre(area.nombre); setEditando(false); }}><X /></Button>
                </form>
            ) : (
                <>
                    <span className={cn('flex-1 min-w-0 truncate', esSector ? 'text-sm' : 'text-sm font-medium text-foreground', !area.activa && 'line-through decoration-1')}>{area.nombre}</span>
                    <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">{usos === 0 ? 'sin uso' : textoUsos(area.usos, area.usosKpi ?? 0)}</span>
                    <Button size="icon-sm" variant="ghost" aria-label={`Cambiar el nombre de ${area.nombre}`} title="Cambiar el nombre" onClick={() => setEditando(true)} disabled={ocupado}><Pencil /></Button>
                    <Switch
                        checked={area.activa}
                        onChange={v => onEnviar(`/api/okr-kpi/areas/${area.id}`, 'PUT', { activa: v }, v ? `"${area.nombre}" activada` : `"${area.nombre}" desactivada`)}
                        label={<span className="sr-only">{area.activa ? `Desactivar ${area.nombre}` : `Activar ${area.nombre}`}</span>}
                        disabled={ocupado || (esSector && !padreActivo && !area.activa)}
                    />
                    <Button
                        size="icon-sm"
                        variant="danger-ghost"
                        aria-label={`Borrar ${area.nombre}`}
                        title={motivoNoBorrar ?? 'Borrar'}
                        onClick={onBorrar}
                        disabled={ocupado || enUso}
                    >
                        <Trash2 />
                    </Button>
                </>
            )}
        </div>
    );
}

function NuevoSector({
    area,
    ocupado,
    onEnviar,
}: {
    area: AreaFila;
    ocupado: boolean;
    onEnviar: (url: string, method: string, cuerpo?: unknown, exito?: string) => Promise<boolean>;
}) {
    const [abierto, setAbierto] = useState(false);
    const [nombre, setNombre] = useState('');
    if (!abierto) {
        return (
            <button type="button" onClick={() => setAbierto(true)} className="btn-icon-inline mt-1 ml-6 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Agregar sector
            </button>
        );
    }
    const crear = async (e: React.FormEvent) => {
        e.preventDefault();
        if (nombre.trim().length < 2) return;
        if (await onEnviar('/api/okr-kpi/areas', 'POST', { nombre, padreId: area.id }, `Sector "${nombre.trim()}" creado`)) {
            setNombre('');
            setAbierto(false);
        }
    };
    return (
        <form onSubmit={crear} className="mt-1.5 ml-6 flex items-center gap-1">
            <input className="input h-8 min-h-0 flex-1 text-sm" value={nombre} onChange={e => setNombre(e.target.value)} placeholder={`Sector de ${area.nombre}`} aria-label={`Nombre del nuevo sector de ${area.nombre}`} maxLength={80} autoFocus />
            <Button type="submit" size="sm" disabled={ocupado || nombre.trim().length < 2}>Agregar</Button>
            <Button size="sm" variant="ghost" onClick={() => { setNombre(''); setAbierto(false); }}>Cancelar</Button>
        </form>
    );
}
