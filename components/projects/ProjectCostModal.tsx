'use client';

import { useState, useEffect, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { safeApiRequest } from '@/lib/offline';
import { Badge, Button, Dialog, EmptyState, ErrorState, LoadingState, Panel, Switch, Tabs } from '@/components/ui';
import { showToast } from '@/components/Toast';
import PresupuestoVsReal from '@/components/projects/PresupuestoVsReal';
import ValoresHoraDialog from '@/components/manoObra/ValoresHoraDialog';
import RecargoCosto from '@/components/manoObra/RecargoCosto';
import ResumenCuenta from '@/components/costos/ResumenCuenta';
import FacturasProyecto from '@/components/costos/facturas/FacturasProyecto';
import OrdenesTrabajo from '@/components/costos/OrdenesTrabajo';
import OtrosCostos from '@/components/costos/OtrosCostos';
import CeldaImporte from '@/components/costos/CeldaImporte';
import type { CostData } from '@/components/costos/tipos';
import { ETIQUETA_ORIGEN_TARIFA } from '@/lib/manoObra/etiquetas';
import { useAcceso } from '@/lib/store/useAccessStore';

const formatCurrency = (n: number) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const horas = (n: number) => `${n.toLocaleString('es-AR')} h`;

export default function ProjectCostModal({
    projectId,
    onClose,
    tabInicial = 'costo',
}: {
    projectId: string;
    onClose: () => void;
    /** Pestaña con la que abre si el proyecto viene de un presupuesto de servicio. */
    tabInicial?: 'costo' | 'pvr';
}) {
    const [data, setData] = useState<CostData | null>(null);
    const [loading, setLoading] = useState(true);
    const [conIva, setConIva] = useState(false);
    const [editarValores, setEditarValores] = useState(false);
    // Presupuestado vs. real: solo para proyectos creados desde un presupuesto de servicio.
    const [pvr, setPvr] = useState<any>(null);
    const [tab, setTab] = useState<string>(tabInicial);

    useEffect(() => {
        fetch(`/api/projects/${projectId}/presupuesto-vs-real`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => setPvr(d?.tienePresupuesto ? d : null))
            .catch(() => setPvr(null));
    }, [projectId]);

    const fetchCost = useCallback(async () => {
        try {
            const res = await safeApiRequest(`/api/projects/${projectId}/cost`);
            if (res.ok) setData(await res.json());
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    }, [projectId]);

    useEffect(() => { fetchCost(); }, [fetchCost]);

    const handleUpdatePrice = async (codigo: string | null, id: string, name: string, newPrice: number) => {
        const res = await safeApiRequest(`/api/projects/${projectId}/cost/materials`, {
            method: 'PATCH',
            body: JSON.stringify({ codigo, id, nombre: name, precioUnitario: newPrice }),
        }).catch(() => null);
        if (res?.ok) await fetchCost();
        else showToast('No se pudo guardar el precio', 'error');
    };

    const handleCostoMaterial = async (clave: string, costoUnitario: number | null) => {
        const res = await safeApiRequest(`/api/projects/${projectId}/cost/material-costo`, { method: 'PUT', body: JSON.stringify({ clave, costoUnitario }) }).catch(() => null);
        if (res?.ok) await fetchCost();
        else showToast('No se pudo guardar el costo', 'error');
    };

    const handleSyncPrices = async () => {
        const res = await safeApiRequest(`/api/projects/${projectId}/cost/sync-prices`, { method: 'POST' }).catch(() => null);
        if (res?.ok) await fetchCost();
        else showToast('No se pudieron actualizar los precios', 'error');
    };

    return (
        <>
            <Dialog
                open
                onClose={onClose}
                size="xl"
                title="Costos del proyecto"
                description={data ? [data.project.codigoProyecto, data.project.nombre].filter(Boolean).join(' · ') : undefined}
                footer={<Button variant="secondary" onClick={onClose}>Cerrar</Button>}
            >
                <div className="space-y-4">
                    {pvr && (
                        <Tabs
                            label="Vistas de costos"
                            value={tab}
                            onChange={setTab}
                            tabs={[{ id: 'costo', label: 'Costo real' }, { id: 'pvr', label: 'Presupuestado vs. real' }]}
                        />
                    )}
                    {pvr && tab === 'pvr' ? (
                        <PresupuestoVsReal data={pvr} costos={data} />
                    ) : loading ? (
                        <LoadingState label="Calculando costos…" />
                    ) : !data ? (
                        <ErrorState title="No se pudieron cargar los costos" onRetry={fetchCost} />
                    ) : (
                        <Detalle
                            data={data}
                            conIva={conIva}
                            onConIva={setConIva}
                            onEditarValores={() => setEditarValores(true)}
                            onRecargar={fetchCost}
                            onPrecio={handleUpdatePrice}
                            onCostoMaterial={handleCostoMaterial}
                            onSincronizar={handleSyncPrices}
                        />
                    )}
                </div>
            </Dialog>
            {editarValores && (
                <ValoresHoraDialog projectId={projectId} onClose={() => setEditarValores(false)} onGuardado={() => { setEditarValores(false); fetchCost(); }} />
            )}
        </>
    );
}

function Detalle({ data, conIva, onConIva, onEditarValores, onRecargar, onPrecio, onCostoMaterial, onSincronizar }: {
    data: CostData;
    conIva: boolean;
    onConIva: (v: boolean) => void;
    onEditarValores: () => void;
    onRecargar: () => void;
    onPrecio: (codigo: string | null, id: string, name: string, precio: number) => void;
    onCostoMaterial: (clave: string, costo: number | null) => void;
    onSincronizar: () => void;
}) {
    const { resumen: r, presupuesto, costoManoObra: costo, personas } = data;
    // El IVA es de lo que se cobra: el costo y el margen van siempre netos
    const venta = (n: number) => formatCurrency(conIva ? n * 1.21 : n);
    const veCosto = Boolean(costo?.disponible);
    const { puede } = useAcceso();
    const cargaCostos = puede('costos.cargar') && data.cargas !== null;

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Switch checked={conIva} onChange={onConIva} label="Mostrar lo que se cobra con IVA (21 %)" />
                {!presupuesto && <Button variant="secondary" size="sm" onClick={onEditarValores}>Valores hora del proyecto</Button>}
            </div>

            <ResumenCuenta data={data} conIva={conIva} />

            {costo && !costo.disponible && <p className="text-sm text-muted-foreground">Los costos de mano de obra todavía no están instalados en la base de datos.</p>}

            <RecargoCosto tipo="proyecto" id={data.project.id} nombre={data.project.nombre} onCambio={onRecargar} />

            <Panel title="Mano de obra" padded={false}>
                {personas.length === 0 ? <EmptyState title="Sin horas registradas" /> : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr>
                                    <th scope="col">Persona</th>
                                    <th scope="col" className="text-right">Horas</th>
                                    {!presupuesto && <th scope="col" className="text-right">Se cobra por hora</th>}
                                    {!presupuesto && <th scope="col" className="text-right">A cobrar</th>}
                                    {veCosto && <th scope="col" className="text-right">Costo por hora</th>}
                                    {veCosto && <th scope="col" className="text-right">Costo</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {personas.map((p) => (
                                    <tr key={p.id}>
                                        <td>{p.nombre}<span className="block text-xs text-muted-foreground">{p.posicion || 'Sin posición'}</span></td>
                                        <td className="text-right tabular-nums">{horas(p.horas)}{p.horasExtra > 0 && <span className="block text-xs text-muted-foreground">{horas(p.horasExtra)} extra</span>}{p.horasEnOt > 0 && <span className="block text-xs text-muted-foreground">{horas(p.horasEnOt)} se cobran en OT</span>}</td>
                                        {!presupuesto && (
                                            <td className="text-right tabular-nums">
                                                {formatCurrency(p.valorHora ?? 0)}
                                                {p.origenTarifa && <span className="block text-xs text-muted-foreground">{ETIQUETA_ORIGEN_TARIFA[p.origenTarifa]}</span>}
                                            </td>
                                        )}
                                        {!presupuesto && <td className="text-right tabular-nums">{venta(p.venta ?? 0)}</td>}
                                        {veCosto && <td className="text-right tabular-nums">{p.costoHora === null || p.costoHora === undefined ? <Badge tone="warning">Sin costo</Badge> : formatCurrency(p.costoHora)}</td>}
                                        {veCosto && <td className="text-right tabular-nums">{p.costoHora === null || p.costoHora === undefined ? '—' : formatCurrency(p.costo ?? 0)}</td>}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                {(veCosto || r.horasDevolucion > 0 || (data.ordenes && !presupuesto)) && (
                    <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                        {veCosto && <p>Costo por hora: promedio de lo que regía cada día{costo!.recargo ? `, con el recargo (hoy ${costo!.recargo.porcentaje.toLocaleString('es-AR')} %)` : ''}. Las horas extra cuestan × {costo!.factorExtra.toLocaleString('es-AR')}.</p>}
                        {r.horasDevolucion > 0 && <p>{horas(r.horasDevolucion)} de devolución no se cobran ni se costean.</p>}
                        {data.ordenes && !presupuesto && <p>«A cobrar» suma lo que se le cobra a cada persona en las órdenes de trabajo y sus horas fuera de ellas.</p>}
                    </div>
                )}
            </Panel>

            <OrdenesTrabajo data={data} onCostoMaterial={cargaCostos ? onCostoMaterial : undefined} />

            <Panel
                title={<>Materiales utilizados {data.hasPendingReturns && <Badge tone="danger" className="ml-2">Devoluciones pendientes</Badge>}</>}
                description={`Precio de venta ${data.preciosConIva ? 'con' : 'sin'} IVA, como lo define la lista del proyecto. El costo es el del proveedor, sin IVA.`}
                actions={<Button variant="ghost" size="sm" icon={<RefreshCw />} onClick={onSincronizar}>Actualizar precios</Button>}
                padded={false}
            >
                {data.materials.length === 0 ? <EmptyState title="Sin materiales utilizados" /> : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead><tr><th scope="col">Código</th><th scope="col">Material</th><th scope="col" className="text-right">Cantidad</th><th scope="col" className="text-right">Precio unitario</th><th scope="col" className="text-right">Subtotal</th><th scope="col" className="text-right">Costo unitario</th><th scope="col" className="text-right">Costo</th></tr></thead>
                            <tbody>
                                {data.materials.map((m) => (
                                    <tr key={m.id}>
                                        <td className="font-mono text-xs text-muted-foreground">{m.codigo || '—'}</td>
                                        <td>{m.name}</td>
                                        <td className="text-right tabular-nums">{m.cantidad.toLocaleString('es-AR')} {m.unidad}</td>
                                        <td className="text-right"><CeldaImporte valor={m.precioUnitario} etiqueta={`Precio de ${m.name}`} onGuardar={(v) => onPrecio(m.codigo, m.id, m.name, v)} /></td>
                                        <td className="text-right tabular-nums">{formatCurrency(m.subtotal)}</td>
                                        <td className="text-right tabular-nums">
                                            {cargaCostos
                                                ? <CeldaImporte valor={m.costoUnitario} etiqueta={`Costo de ${m.name}`} onGuardar={(v) => onCostoMaterial(m.codigo || m.name, v)} onVaciar={() => onCostoMaterial(m.codigo || m.name, null)} />
                                                : m.costoUnitario === null ? <Badge tone="warning">Sin costo</Badge> : formatCurrency(m.costoUnitario)}
                                            {(m.origenCosto === 'manual' || m.aproximado) && <span className="block text-xs text-muted-foreground">{m.origenCosto === 'manual' ? 'Cargado a mano' : 'Aproximado'}</span>}
                                        </td>
                                        <td className="text-right tabular-nums">{m.costoTotal === null ? '—' : formatCurrency(m.costoTotal)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Panel>

            <OtrosCostos data={data} onCambio={onRecargar} />

            <FacturasProyecto data={data} onCambio={onRecargar} />
        </>
    );
}
