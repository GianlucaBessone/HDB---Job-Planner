'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Percent, TrendingUp } from 'lucide-react';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, LoadingState, Panel, SegmentedControl, Select } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { useAcceso } from '@/lib/store/useAccessStore';
import { safeApiRequest } from '@/lib/offline';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';
import VigenciaDialog, { type DestinoVigencia, type FilaVigencia, type PosicionCosto } from '@/components/manoObra/VigenciaDialog';

interface Posicion extends PosicionCosto { valorHora: number; historial: FilaVigencia[] }
interface Persona { id: string; nombre: string; activo: boolean; posicionId: string | null; costoPropio: number | null; costoHora: number | null; origen: 'persona' | 'posicion' | 'sin_costo'; historial: FilaVigencia[] }
interface Recargo extends FilaVigencia { porcentaje: number; client: { id: string; nombre: string } }
interface Datos { hoy: string; posiciones: Posicion[]; personas: Persona[]; recargos: Recargo[]; factorExtra: { actual: number; historial: FilaVigencia[] } }

type Vista = 'posiciones' | 'personas' | 'recargos' | 'extras';
type Edicion = { destino: DestinoVigencia; actual: number | null; historial: FilaVigencia[] };

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Costo de la mano de obra (lo que paga la empresa) en Proyectos → Ajustes. Es distinto del valor hora que se cobra.
 * Se carga por posición y solo se completa la persona que cobra distinto.
 */
export default function CostosManoObra() {
    const { puede } = useAcceso();
    const edita = puede('mano_obra.costos_gestionar');
    const [datos, setDatos] = useState<Datos | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [vista, setVista] = useState<Vista>('posiciones');
    const [busqueda, setBusqueda] = useState('');
    const [edicion, setEdicion] = useState<Edicion | null>(null);
    const [aumento, setAumento] = useState(false);
    const [nuevoRecargo, setNuevoRecargo] = useState(false);

    const cargar = useCallback(async () => {
        setError(null);
        try {
            setDatos(await api<Datos>('/api/mano-obra/costos'));
        } catch (e: any) {
            setError(e.message);
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const activas = useMemo(() => (datos?.personas || []).filter((p) => p.activo), [datos]);
    const personas = activas.filter((p) => sinAcentos(p.nombre).includes(sinAcentos(busqueda)));
    const sinCosto = activas.filter((p) => p.costoHora === null).length;
    const clientes = useMemo(() => {
        const m = new Map<string, { id: string; nombre: string; historial: Recargo[] }>();
        for (const r of datos?.recargos || []) {
            const c = m.get(r.client.id) || { ...r.client, historial: [] };
            c.historial.push(r);
            m.set(c.id, c);
        }
        return Array.from(m.values());
    }, [datos]);

    if (error) return <ErrorState title="No se pudieron cargar los costos" description={error} onRetry={cargar} />;
    if (!datos) return <LoadingState label="Cargando costos…" />;

    const nombrePosicion = (id: string | null) => datos.posiciones.find((p) => p.id === id)?.nombre;
    const cerrarYCargar = () => { setEdicion(null); setAumento(false); setNuevoRecargo(false); cargar(); };
    const cambiar = (e: Edicion, nombre: string) => edita && (
        <Button variant="ghost" size="sm" onClick={() => setEdicion(e)} aria-label={`Cambiar ${nombre}`}>Cambiar</Button>
    );

    return (
        <Panel
            title="Costo de la hora"
            description="Lo que le cuesta cada hora a la empresa, con cargas sociales. No es lo que se cobra. Cada cambio rige desde una fecha: lo ya trabajado no se modifica."
            actions={edita && <Button variant="secondary" size="sm" icon={<TrendingUp />} onClick={() => setAumento(true)}>Aplicar aumento</Button>}
            padded={false}
        >
            <div className="flex flex-wrap items-center gap-3 p-4">
                <SegmentedControl<Vista>
                    label="Costos por"
                    value={vista}
                    onChange={setVista}
                    options={[
                        { value: 'posiciones', label: 'Posiciones' },
                        { value: 'personas', label: 'Personas' },
                        { value: 'recargos', label: 'Recargos' },
                        { value: 'extras', label: 'Horas extra' },
                    ]}
                />
                {vista === 'personas' && <input className="input w-full sm:w-56" placeholder="Buscar persona" aria-label="Buscar persona" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />}
                {vista === 'recargos' && edita && <Button variant="secondary" size="sm" icon={<Percent />} onClick={() => setNuevoRecargo(true)}>Agregar cliente</Button>}
                {sinCosto > 0 && <Badge tone="warning">{sinCosto === 1 ? '1 persona sin costo' : `${sinCosto} personas sin costo`}</Badge>}
            </div>

            {vista === 'posiciones' && (
                <div className="overflow-x-auto border-t border-border">
                    <table className="w-full text-left text-sm">
                        <thead><tr><th scope="col">Posición</th><th scope="col" className="text-right">Costo hora</th><th scope="col" className="text-right">Se cobra (general)</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
                        <tbody>
                            {datos.posiciones.filter((p) => p.activo || p.costoHora !== null).map((p) => (
                                <tr key={p.id}>
                                    <td>{p.nombre}</td>
                                    <td className="text-right tabular-nums">{p.costoHora === null ? <span className="text-muted-foreground">Sin cargar</span> : pesos(p.costoHora)}</td>
                                    <td className="text-right tabular-nums text-muted-foreground">{p.valorHora > 0 ? pesos(p.valorHora) : '—'}</td>
                                    <td className="text-right">{cambiar({ destino: { tipo: 'posicion', id: p.id, nombre: p.nombre }, actual: p.costoHora, historial: p.historial }, p.nombre)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {vista === 'personas' && (personas.length === 0 ? <EmptyState title="Sin personas" description="Probá con otro nombre." /> : (
                <div className="overflow-x-auto border-t border-border">
                    <table className="w-full text-left text-sm">
                        <thead><tr><th scope="col">Persona</th><th scope="col">Posición</th><th scope="col" className="text-right">Costo hora</th><th scope="col">Origen</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
                        <tbody>
                            {personas.map((p) => (
                                <tr key={p.id}>
                                    <td>{p.nombre}</td>
                                    <td>{nombrePosicion(p.posicionId) || <span className="text-muted-foreground">Sin posición</span>}</td>
                                    <td className="text-right tabular-nums">{p.costoHora === null ? '—' : pesos(p.costoHora)}</td>
                                    <td>{p.origen === 'persona' ? <Badge tone="info">Propio</Badge> : p.origen === 'posicion' ? <Badge>De la posición</Badge> : <Badge tone="warning">Sin costo</Badge>}</td>
                                    <td className="text-right">{cambiar({ destino: { tipo: 'persona', id: p.id, nombre: p.nombre, posicionId: p.posicionId, costoPropio: p.costoPropio }, actual: p.costoPropio, historial: p.historial }, p.nombre)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ))}

            {vista === 'recargos' && (clientes.length === 0 ? (
                <EmptyState title="Sin recargos por cliente" description="Si trabajar para un cliente cuesta más (por ejemplo, un 20 % en IFF), cargalo acá. En un proyecto puntual se cambia desde sus Costos." />
            ) : (
                <div className="overflow-x-auto border-t border-border">
                    <table className="w-full text-left text-sm">
                        <thead><tr><th scope="col">Cliente</th><th scope="col" className="text-right">Recargo</th><th scope="col">Desde</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
                        <tbody>
                            {clientes.map((c) => {
                                const vigente = c.historial.find((r) => r.vigenteDesde <= datos.hoy);
                                const fila = vigente || c.historial[c.historial.length - 1];
                                return (
                                    <tr key={c.id}>
                                        <td>{c.nombre}</td>
                                        <td className="text-right tabular-nums">{fila.porcentaje.toLocaleString('es-AR')} %</td>
                                        <td>{fechaCorta(fila.vigenteDesde)}{!vigente && <Badge tone="info" className="ml-2">Programado</Badge>}</td>
                                        <td className="text-right">{cambiar({ destino: { tipo: 'recargo_cliente', id: c.id, nombre: c.nombre }, actual: fila.porcentaje, historial: c.historial }, c.nombre)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ))}

            {vista === 'extras' && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 text-sm">
                    <p>Una hora extra cuesta <strong className="tabular-nums">× {datos.factorExtra.actual.toLocaleString('es-AR')}</strong> respecto de una normal.</p>
                    {cambiar({ destino: { tipo: 'factor_extra', nombre: 'Para todas las personas' }, actual: datos.factorExtra.actual, historial: datos.factorExtra.historial }, 'el costo de la hora extra')}
                </div>
            )}

            {edicion && <VigenciaDialog {...edicion} hoy={datos.hoy} posiciones={datos.posiciones} onClose={() => setEdicion(null)} onGuardado={cerrarYCargar} />}
            {aumento && <AumentoDialog hoy={datos.hoy} onClose={() => setAumento(false)} onGuardado={cerrarYCargar} />}
            {nuevoRecargo && (
                <ElegirClienteDialog
                    excluidos={clientes.map((c) => c.id)}
                    onClose={() => setNuevoRecargo(false)}
                    onElegido={(c) => { setNuevoRecargo(false); setEdicion({ destino: { tipo: 'recargo_cliente', id: c.id, nombre: c.nombre }, actual: null, historial: [] }); }}
                />
            )}
        </Panel>
    );
}

function AumentoDialog({ hoy, onClose, onGuardado }: { hoy: string; onClose: () => void; onGuardado: () => void }) {
    const [porcentaje, setPorcentaje] = useState('');
    const [alcance, setAlcance] = useState('todo');
    const [desde, setDesde] = useState(hoy);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const aplicar = async () => {
        const n = Number(porcentaje.replace(',', '.'));
        if (!(n > 0)) return setError('Escribí un porcentaje mayor a 0');
        setError(null);
        setGuardando(true);
        try {
            const r = await api<{ message: string }>('/api/mano-obra/costos', { method: 'POST', json: { tipo: 'aumento', porcentaje: n, alcance, vigenteDesde: desde } });
            showToast(r.message, 'success');
            onGuardado();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!guardando}
            title="Aplicar aumento"
            description="Suma un porcentaje al costo hora desde una fecha. No cambia lo que se cobra ni las horas anteriores."
            footer={<><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button isLoading={guardando} onClick={aplicar}>Aplicar aumento</Button></>}
        >
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Aumento (%)" htmlFor="aum-porcentaje"><input id="aum-porcentaje" className="input tabular-nums" inputMode="decimal" value={porcentaje} onChange={(e) => setPorcentaje(e.target.value)} /></Field>
                    <Field label="Rige desde" htmlFor="aum-desde"><input id="aum-desde" type="date" className="input" value={desde} onChange={(e) => setDesde(e.target.value)} /></Field>
                </div>
                <Select label="Se aplica a" value={alcance} onChange={(e) => setAlcance(e.target.value)}>
                    <option value="todo">Posiciones y personas con costo propio</option>
                    <option value="posiciones">Solo posiciones</option>
                    <option value="personas">Solo personas con costo propio</option>
                </Select>
                {error && <p role="alert" className="text-sm text-danger-700 dark:text-danger-300">{error}</p>}
            </div>
        </Dialog>
    );
}

function ElegirClienteDialog({ excluidos, onClose, onElegido }: { excluidos: string[]; onClose: () => void; onElegido: (c: { id: string; nombre: string }) => void }) {
    const [clientes, setClientes] = useState<{ id: string; nombre: string; activo?: boolean }[] | null>(null);
    const [elegido, setElegido] = useState('');
    useEffect(() => {
        safeApiRequest('/api/clients').then((r) => r.json()).then((d) => setClientes(Array.isArray(d) ? d : [])).catch(() => setClientes([]));
    }, []);
    const cliente = clientes?.find((c) => c.id === elegido);
    return (
        <Dialog
            open
            onClose={onClose}
            title="Recargo por cliente"
            description="Elegí el cliente en el que la hora cuesta más."
            footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button disabled={!cliente} onClick={() => cliente && onElegido(cliente)}>Continuar</Button></>}
        >
            {clientes === null ? <LoadingState label="Cargando clientes…" /> : (
                <Select label="Cliente" value={elegido} onChange={(e) => setElegido(e.target.value)}>
                    <option value="">Elegir…</option>
                    {clientes.filter((c) => c.activo !== false && !excluidos.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </Select>
            )}
        </Dialog>
    );
}
