'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Badge, Button, Dialog, EmptyState, ErrorState, Input, LoadingState, Switch, Tabs } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, fechaCorta, horasTxt } from '@/components/presupuestosServicio/cliente';
import { r2 } from '@/lib/manoObra/costo';
import type { AccionRegistros, RegistrosDeOrden } from '@/lib/ot/horasServer';

type Registro = RegistrosDeOrden['registros'][number];
const total = (l: readonly Registro[]) => r2(l.reduce((a, r) => a + (r.devolucion ? 0 : r.horas), 0));

/** Trae a la orden horas que ya están en el registro de tiempos, o las quita. No crea ni cambia horas. */
export default function HorasDelRegistroDialog({ ordenId, numero, desdeInicial, hastaInicial, onClose, onCambio }: {
    ordenId: string;
    numero: string;
    desdeInicial: string;
    hastaInicial: string;
    onClose: () => void;
    onCambio: () => void;
}) {
    const [desde, setDesde] = useState(desdeInicial);
    const [hasta, setHasta] = useState(hastaInicial);
    const [datos, setDatos] = useState<RegistrosDeOrden | null>(null);
    const [falla, setFalla] = useState<string | null>(null);
    const [vista, setVista] = useState<string>('fuera');
    const [elegidos, setElegidos] = useState<ReadonlySet<string>>(new Set());
    const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());
    const [reemplazar, setReemplazar] = useState(true);
    const [guardando, setGuardando] = useState<AccionRegistros | null>(null);
    const pedido = useRef(0);

    const cargar = useCallback(async () => {
        if (!desde || !hasta) return;
        const n = ++pedido.current;
        setFalla(null);
        try {
            const d = await api<RegistrosDeOrden>(`/api/ordenes-trabajo/${ordenId}/registros?desde=${desde}&hasta=${hasta}`);
            if (n !== pedido.current) return;
            setDatos(d);
            setElegidos(new Set());
        } catch (e: any) {
            if (n === pedido.current) setFalla(e.message);
        }
    }, [ordenId, desde, hasta]);
    useEffect(() => { cargar(); }, [cargar]);

    const fuera = useMemo(() => datos?.registros.filter((r) => !r.enLaOrden) ?? [], [datos]);
    const dentro = useMemo(() => datos?.registros.filter((r) => r.enLaOrden) ?? [], [datos]);
    const lista = vista === 'fuera' ? fuera : dentro;
    const personas = useMemo(() => {
        const m = new Map<string, { id: string; nombre: string; registros: Registro[] }>();
        for (const r of lista) {
            const p = m.get(r.operadorId) ?? { id: r.operadorId, nombre: r.operador, registros: [] };
            p.registros.push(r);
            m.set(r.operadorId, p);
        }
        return Array.from(m.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
    }, [lista]);

    const marcar = (ids: string[], si: boolean) => setElegidos((prev) => {
        const s = new Set(prev);
        ids.forEach((id) => (si ? s.add(id) : s.delete(id)));
        return s;
    });
    const seleccion = lista.filter((r) => elegidos.has(r.id));
    // Personas elegidas que ya tenían horas cargadas a mano en la orden: son, casi siempre, las mismas
    const conManuales = vista === 'fuera' && datos ? personas.filter((p) => datos.aMano[p.id] && p.registros.some((r) => elegidos.has(r.id) && !r.devolucion)) : [];

    const guardar = async (accion: AccionRegistros) => {
        setGuardando(accion);
        try {
            await api(`/api/ordenes-trabajo/${ordenId}/registros`, { method: 'POST', json: { accion, ids: seleccion.map((r) => r.id), reemplazar: accion === 'traer' && reemplazar } });
            const h = horasTxt(total(seleccion));
            showToast(accion === 'traer' ? `${h} pasaron a ${numero}` : accion === 'quitar' ? `${h} ya no están en ${numero}` : `${h} quedaron sin orden de trabajo`, 'success');
            onCambio();
            await cargar();
        } catch (e: any) {
            showToast(e.message, 'error');
        } finally {
            setGuardando(null);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            size="lg"
            dismissible={!guardando}
            title="Horas del registro"
            description={`Elegí qué horas ya registradas en el proyecto son de ${numero}. No hace falta volver a cargarlas.`}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={!!guardando}>Cerrar</Button>
                    {vista === 'fuera' ? (
                        <>
                            <Button variant="secondary" onClick={() => guardar('sin_orden')} disabled={!seleccion.length || !!guardando} isLoading={guardando === 'sin_orden'}>Marcar sin orden</Button>
                            <Button onClick={() => guardar('traer')} disabled={!seleccion.length || !!guardando} isLoading={guardando === 'traer'}>Traer {seleccion.length ? horasTxt(total(seleccion)) : 'horas'}</Button>
                        </>
                    ) : (
                        <Button onClick={() => guardar('quitar')} disabled={!seleccion.length || !!guardando} isLoading={guardando === 'quitar'}>Quitar {seleccion.length ? horasTxt(total(seleccion)) : 'horas'}</Button>
                    )}
                </>
            }
        >
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <Input type="date" label="Desde" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />
                    <Input type="date" label="Hasta" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
                </div>
                {falla ? <ErrorState title="No se pudieron cargar las horas" description={falla} onRetry={cargar} /> : !datos ? <LoadingState label="Buscando horas…" /> : (
                    <>
                        <Tabs
                            label="Horas del proyecto"
                            value={vista}
                            onChange={(v) => { setVista(v); setElegidos(new Set()); }}
                            tabs={[{ id: 'fuera', label: `Sin orden (${horasTxt(total(fuera))})` }, { id: 'dentro', label: `En esta orden (${horasTxt(total(dentro))})` }]}
                        />
                        {datos.recortado && <p className="text-sm text-warning-700 dark:text-warning-300">Hay más registros de los que se muestran. Acortá las fechas.</p>}
                        {personas.length === 0 ? (
                            <EmptyState title={vista === 'fuera' ? 'No hay horas sin orden en estas fechas' : 'La orden no tiene horas del registro en estas fechas'} />
                        ) : (
                            <ul className="divide-y divide-border rounded-lg border border-border">
                                {personas.map((p) => {
                                    const ids = p.registros.map((r) => r.id);
                                    const marcados = ids.filter((id) => elegidos.has(id)).length;
                                    const abierta = abiertas.has(p.id);
                                    return (
                                        <li key={p.id}>
                                            <div className="flex items-center gap-3 px-3 py-2">
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4 shrink-0 accent-primary"
                                                    aria-label={`Elegir todas las horas de ${p.nombre}`}
                                                    checked={marcados === ids.length}
                                                    ref={(el) => { if (el) el.indeterminate = marcados > 0 && marcados < ids.length; }}
                                                    onChange={(e) => marcar(ids, e.target.checked)}
                                                />
                                                <button
                                                    type="button"
                                                    aria-expanded={abierta}
                                                    onClick={() => setAbiertas((prev) => { const s = new Set(prev); if (!s.delete(p.id)) s.add(p.id); return s; })}
                                                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
                                                >
                                                    {abierta ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                                                    <span className="min-w-0 flex-1 truncate font-medium">{p.nombre}</span>
                                                    <span className="tabular-nums text-muted-foreground">{marcados > 0 && marcados < ids.length ? `${horasTxt(total(p.registros.filter((r) => elegidos.has(r.id))))} de ` : ''}{horasTxt(total(p.registros))}</span>
                                                </button>
                                            </div>
                                            {abierta && (
                                                <ul className="border-t border-border bg-surface-sunken/60 px-3 py-1">
                                                    {p.registros.map((r) => (
                                                        <li key={r.id}>
                                                            <label className="flex cursor-pointer items-center gap-3 py-1.5 text-sm">
                                                                <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={elegidos.has(r.id)} onChange={(e) => marcar([r.id], e.target.checked)} />
                                                                <span className="w-24 tabular-nums">{fechaCorta(r.fecha)}</span>
                                                                <span className="hidden text-muted-foreground tabular-nums sm:inline">{r.ingreso}–{r.egreso}</span>
                                                                <span className="flex flex-1 flex-wrap justify-end gap-1">
                                                                    {r.extra && <Badge tone="warning">Extra</Badge>}
                                                                    {r.devolucion && <Badge tone="neutral">Devolución: no se cobra</Badge>}
                                                                    {r.sinOrden && <Badge tone="neutral">Marcada sin orden</Badge>}
                                                                </span>
                                                                <span className="w-16 text-right tabular-nums">{horasTxt(r.horas)}</span>
                                                            </label>
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {conManuales.length > 0 && (
                            <div className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-3 text-sm text-warning-800 dark:border-warning-900 dark:bg-warning-950 dark:text-warning-200">
                                <Switch checked={reemplazar} onChange={setReemplazar} label="Reemplazar las horas cargadas a mano" />
                                <p className="mt-2">
                                    {conManuales.map((p) => `${p.nombre} (${horasTxt(datos.aMano[p.id])})`).join(', ')} ya {conManuales.length === 1 ? 'tiene' : 'tienen'} horas a mano en la orden.{' '}
                                    {reemplazar ? 'Se va a cobrar solo lo registrado.' : 'Las horas del registro se van a sumar a esas: usalo solo si son trabajos distintos.'}
                                </p>
                            </div>
                        )}
                    </>
                )}
            </div>
        </Dialog>
    );
}
