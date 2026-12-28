'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, MenuAcciones, MoneyInput, Panel, SegmentedControl, Select } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, pesos } from '@/components/presupuestosServicio/cliente';
import VigenciaDialog, { type FilaVigencia } from '@/components/manoObra/VigenciaDialog';
import { CLASE_LABEL, PROPIEDAD_LABEL, UNIDADES_RECURSO, UNIDAD_LABEL, type ClaseRecurso, type Propiedad, type UnidadRecurso } from '@/lib/costos/calculo';

export interface Recurso {
    id: string;
    nombre: string;
    clase: ClaseRecurso;
    propiedad: Propiedad;
    identificacion: string | null;
    unidad: UnidadRecurso;
    proveedor: { id: string; razonSocial: string } | null;
    activo: boolean;
    observaciones: string | null;
    costo: number | null;
    historial: (FilaVigencia & { costo: number })[];
}
export interface DatosRecursos { hoy: string; recursos: Recurso[] }

/** Vehículos y equipos que se cargan a los proyectos, con su costo desde una fecha (Proyectos → Ajustes). */
export default function RecursosCosto() {
    const [datos, setDatos] = useState<DatosRecursos | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [vista, setVista] = useState<'activos' | 'inactivos'>('activos');
    const [edicion, setEdicion] = useState<Recurso | 'nuevo' | null>(null);
    const [costeando, setCosteando] = useState<Recurso | null>(null);

    const cargar = useCallback(async () => {
        setError(null);
        try {
            setDatos(await api<DatosRecursos>('/api/costos/recursos'));
        } catch (e: any) {
            setError(e.message);
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const activar = async (r: Recurso) => {
        try {
            await api(`/api/costos/recursos/${r.id}`, { method: 'PATCH', json: { activo: !r.activo } });
            showToast(r.activo ? `${r.nombre} desactivado. Los proyectos lo conservan` : `${r.nombre} activado`, 'success');
            cargar();
        } catch (e: any) {
            showToast(e.message, 'error');
        }
    };

    if (error) return <ErrorState title="No se pudieron cargar los vehículos y equipos" description={error} onRetry={cargar} />;
    if (!datos) return <LoadingState label="Cargando vehículos y equipos…" />;
    const filas = datos.recursos.filter((r) => r.activo === (vista === 'activos'));

    return (
        <Panel
            title="Vehículos y equipos"
            description="Lo que le cuesta a la empresa usarlos en un proyecto, sin IVA. El costo se propone al cargarlos y rige desde una fecha."
            actions={<Button size="sm" icon={<Plus />} onClick={() => setEdicion('nuevo')}>Agregar</Button>}
            padded={false}
        >
            {datos.recursos.some((r) => !r.activo) && (
                <div className="p-4">
                    <SegmentedControl<'activos' | 'inactivos'> label="Mostrar" value={vista} onChange={setVista} options={[{ value: 'activos', label: 'Activos' }, { value: 'inactivos', label: 'Inactivos' }]} />
                </div>
            )}
            {filas.length === 0 ? (
                <EmptyState title={vista === 'activos' ? 'Sin vehículos ni equipos' : 'Sin inactivos'} description={vista === 'activos' ? 'Agregá las camionetas por km y los equipos que alquilás, como elevadores, por día o por semana.' : undefined} />
            ) : (
                <div className="overflow-x-auto border-t border-border">
                    <table className="w-full text-left text-sm">
                        <thead><tr><th scope="col">Nombre</th><th scope="col">Tipo</th><th scope="col">Proveedor</th><th scope="col" className="text-right">Costo</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
                        <tbody>
                            {filas.map((r) => (
                                <tr key={r.id}>
                                    <td>{r.nombre}{r.identificacion && <span className="block text-xs text-muted-foreground">{r.identificacion}</span>}</td>
                                    <td>{CLASE_LABEL[r.clase]} <Badge tone={r.propiedad === 'alquilado' ? 'info' : 'neutral'} className="ml-1">{PROPIEDAD_LABEL[r.propiedad]}</Badge></td>
                                    <td>{r.proveedor?.razonSocial || <span className="text-muted-foreground">—</span>}</td>
                                    <td className="text-right tabular-nums">{r.costo === null ? <Badge tone="warning">Sin costo</Badge> : `${pesos(r.costo)} / ${UNIDAD_LABEL[r.unidad]}`}</td>
                                    <td className="text-right">
                                        <div className="flex items-center justify-end gap-1">
                                            <Button variant="ghost" size="sm" onClick={() => setCosteando(r)} aria-label={`Cambiar el costo de ${r.nombre}`}>Cambiar costo</Button>
                                            <MenuAcciones etiqueta={`Acciones de ${r.nombre}`} acciones={[
                                                { id: 'editar', etiqueta: 'Editar datos', onClick: () => setEdicion(r) },
                                                { id: 'activar', etiqueta: r.activo ? 'Desactivar' : 'Activar', onClick: () => activar(r) },
                                            ]} />
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {edicion && <RecursoDialog recurso={edicion === 'nuevo' ? null : edicion} hoy={datos.hoy} onClose={() => setEdicion(null)} onGuardado={() => { setEdicion(null); cargar(); }} />}
            {costeando && (
                <VigenciaDialog
                    destino={{ tipo: 'recurso', id: costeando.id, nombre: costeando.nombre, unidad: UNIDAD_LABEL[costeando.unidad] }}
                    actual={costeando.costo}
                    historial={costeando.historial}
                    hoy={datos.hoy}
                    onClose={() => setCosteando(null)}
                    onGuardado={() => { setCosteando(null); cargar(); }}
                />
            )}
        </Panel>
    );
}

function RecursoDialog({ recurso, hoy, onClose, onGuardado }: { recurso: Recurso | null; hoy: string; onClose: () => void; onGuardado: () => void }) {
    const [f, setF] = useState({
        nombre: recurso?.nombre ?? '', clase: recurso?.clase ?? ('vehiculo' as ClaseRecurso), propiedad: recurso?.propiedad ?? ('propio' as Propiedad),
        identificacion: recurso?.identificacion ?? '', unidad: recurso?.unidad ?? ('km' as UnidadRecurso), proveedorId: recurso?.proveedor?.id ?? '',
        observaciones: recurso?.observaciones ?? '', costo: '', vigenteDesde: hoy,
    });
    const [proveedores, setProveedores] = useState<{ id: string; razonSocial: string }[]>(recurso?.proveedor ? [recurso.proveedor] : []);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const cambiar = (c: Partial<typeof f>) => setF((v) => ({ ...v, ...c }));

    useEffect(() => {
        if (f.propiedad !== 'alquilado') return;
        api<any>('/api/ventas/proveedores').then((d) => { const l = Array.isArray(d) ? d : d?.proveedores ?? d?.items ?? []; if (l.length) setProveedores(l); }).catch(() => { /* el proveedor es opcional */ });
    }, [f.propiedad]);

    const guardar = async () => {
        if (f.nombre.trim().length < 2) return setError('Escribí el nombre');
        setError(null);
        setGuardando(true);
        const { costo, vigenteDesde, clase, ...resto } = f;
        const datos = { ...resto, proveedorId: f.propiedad === 'alquilado' ? f.proveedorId || null : null };
        try {
            if (recurso) await api(`/api/costos/recursos/${recurso.id}`, { method: 'PATCH', json: datos });
            else await api('/api/costos/recursos', { method: 'POST', json: { ...datos, clase, costo: costo ? Number(costo) : null, vigenteDesde } });
            showToast('Guardado', 'success');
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
            title={recurso ? 'Editar vehículo o equipo' : 'Agregar vehículo o equipo'}
            footer={<><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button isLoading={guardando} onClick={guardar}>Guardar</Button></>}
        >
            <div className="space-y-4">
                {!recurso && (
                    <SegmentedControl<ClaseRecurso> label="Tipo" value={f.clase} onChange={(clase) => cambiar({ clase, unidad: clase === 'vehiculo' ? 'km' : 'dia' })} options={[{ value: 'vehiculo', label: 'Vehículo' }, { value: 'equipo', label: 'Equipo' }]} />
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input label="Nombre" value={f.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} placeholder={f.clase === 'vehiculo' ? 'Ej.: Camioneta Hilux' : 'Ej.: Elevador tijera 10 m'} />
                    <Input label={f.clase === 'vehiculo' ? 'Patente (opcional)' : 'N° interno (opcional)'} value={f.identificacion} onChange={(e) => cambiar({ identificacion: e.target.value })} />
                    <Select label="Es" value={f.propiedad} onChange={(e) => cambiar({ propiedad: e.target.value as Propiedad })}>
                        <option value="propio">Propio</option>
                        <option value="alquilado">Alquilado</option>
                    </Select>
                    <Select label="Su costo se mide por" value={f.unidad} onChange={(e) => cambiar({ unidad: e.target.value as UnidadRecurso })} disabled={Boolean(recurso?.historial.length)}>
                        {UNIDADES_RECURSO.map((u) => <option key={u} value={u}>{UNIDAD_LABEL[u]}</option>)}
                    </Select>
                </div>
                {f.propiedad === 'alquilado' && (
                    <Select label="Proveedor (opcional)" value={f.proveedorId} onChange={(e) => cambiar({ proveedorId: e.target.value })}>
                        <option value="">Sin indicar</option>
                        {proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}
                    </Select>
                )}
                {!recurso && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Field label={`Costo por ${UNIDAD_LABEL[f.unidad]} ($)`} htmlFor="rec-costo" hint={f.clase === 'vehiculo' && f.propiedad === 'propio' ? 'Combustible, mantenimiento, seguro y desgaste, sin IVA' : 'Sin IVA. Lo podés cargar después'}>
                            <MoneyInput id="rec-costo" className="input" value={f.costo} onValueChange={(costo) => cambiar({ costo })} />
                        </Field>
                        <Field label="Rige desde" htmlFor="rec-desde"><input id="rec-desde" type="date" className="input" value={f.vigenteDesde} onChange={(e) => cambiar({ vigenteDesde: e.target.value })} /></Field>
                    </div>
                )}
                {error && <p role="alert" className="text-sm text-danger-700 dark:text-danger-300">{error}</p>}
            </div>
        </Dialog>
    );
}
