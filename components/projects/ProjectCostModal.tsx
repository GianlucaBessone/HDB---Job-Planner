'use client';

import { useState, useEffect, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { safeApiRequest } from '@/lib/offline';
import { Badge, Button, Dialog, EmptyState, ErrorState, LoadingState, Panel, Stat, Switch, Tabs } from '@/components/ui';
import { showToast } from '@/components/Toast';
import PresupuestoVsReal from '@/components/projects/PresupuestoVsReal';
import ValoresHoraDialog from '@/components/manoObra/ValoresHoraDialog';
import RecargoCosto from '@/components/manoObra/RecargoCosto';
import { ETIQUETA_ORIGEN_TARIFA, type OrigenTarifa } from '@/lib/manoObra/etiquetas';

export interface CostoManoObra {
    disponible: boolean;
    total: number;
    margen: { importe: number; porcentaje: number | null };
    horasSinCosto: number;
    aproximado: boolean;
    recargo: { porcentaje: number; origen: 'proyecto' | 'cliente' } | null;
    factorExtra: number;
}

interface CostData {
    project: { id: string; nombre: string; codigoProyecto: string | null };
    /** Presupuesto aceptado del que nació: su mano de obra es la venta. */
    presupuesto: { numero: string; manoObra: number; horas: number } | null;
    personas: {
        id: string;
        nombre: string;
        posicion: string | null;
        horas: number;
        horasExtra: number;
        valorHora: number | null;
        origenTarifa: OrigenTarifa | null;
        venta: number | null;
        // Solo con permiso para ver costos
        costoHora?: number | null;
        costo?: number;
        horasSinCosto?: number;
        aproximado?: boolean;
    }[];
    materials: { id: string; name: string; codigo: string | null; unidad: string; cantidad: number; precioUnitario: number; costo: number }[];
    resumen: { horas: number; horasExtra: number; horasDevolucion: number; horasOT: number; ventaManoObra: number; ventaMateriales: number };
    /** null sin permiso para ver costos. */
    costoManoObra: CostoManoObra | null;
    finalizado: boolean;
    hasPendingReturns?: boolean;
}

const formatCurrency = (n: number) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const horas = (n: number) => `${n.toLocaleString('es-AR')} h`;
const porcentaje = (n: number) => `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`;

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
                        <PresupuestoVsReal data={pvr} costoManoObra={data?.costoManoObra ?? null} />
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

function Detalle({ data, conIva, onConIva, onEditarValores, onRecargar, onPrecio, onSincronizar }: {
    data: CostData;
    conIva: boolean;
    onConIva: (v: boolean) => void;
    onEditarValores: () => void;
    onRecargar: () => void;
    onPrecio: (codigo: string | null, id: string, name: string, precio: number) => void;
    onSincronizar: () => void;
}) {
    const { resumen: r, presupuesto, costoManoObra: costo, personas } = data;
    // El IVA es de lo que se cobra: el costo y el margen van siempre netos
    const venta = (n: number) => formatCurrency(conIva ? n * 1.21 : n);
    const veCosto = Boolean(costo?.disponible);
    const sinNingunCosto = veCosto && r.horas > 0 && costo!.horasSinCosto >= r.horas;

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Switch checked={conIva} onChange={onConIva} label="Mostrar lo que se cobra con IVA (21 %)" />
                {!presupuesto && <Button variant="secondary" size="sm" onClick={onEditarValores}>Valores hora del proyecto</Button>}
            </div>

            <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${veCosto ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
                <Stat
                    label={presupuesto ? 'Mano de obra cotizada' : 'Mano de obra a cobrar'}
                    value={venta(r.ventaManoObra)}
                    hint={presupuesto ? `${presupuesto.numero} · ${horas(presupuesto.horas)} cotizadas, ${horas(r.horas)} trabajadas` : `${horas(r.horas)}${r.horasExtra ? ` (${horas(r.horasExtra)} extra, cobradas dobles)` : ''}`}
                />
                {veCosto && (
                    <>
                        <Stat label="Costo de mano de obra" value={sinNingunCosto ? 'Sin cargar' : formatCurrency(costo!.total)} hint={sinNingunCosto ? 'Cargalo en Proyectos → Ajustes' : costo!.aproximado ? 'Aproximado: hay horas anteriores al primer costo cargado' : 'Según lo que costaba cada persona ese día'} />
                        <Stat
                            label={data.finalizado ? 'Margen de mano de obra' : 'Margen a la fecha'}
                            value={sinNingunCosto || costo!.margen.porcentaje === null ? '—' : porcentaje(costo!.margen.porcentaje)}
                            tone={sinNingunCosto ? 'neutral' : costo!.margen.importe < 0 ? 'danger' : 'success'}
                            hint={sinNingunCosto ? undefined : `${formatCurrency(costo!.margen.importe)} netos${presupuesto && !data.finalizado ? '. Baja a medida que se cargan horas' : ''}`}
                        />
                    </>
                )}
                <Stat label="Materiales" value={venta(r.ventaMateriales)} hint={`${data.materials.length === 1 ? '1 material' : `${data.materials.length} materiales`}, a precio de venta`} />
                {!veCosto && !presupuesto && <Stat label="Total a cobrar" value={venta(r.ventaManoObra + r.ventaMateriales)} hint="Mano de obra y materiales" />}
            </div>

            {veCosto && !sinNingunCosto && costo!.horasSinCosto > 0 && (
                <p role="status" className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-800 dark:border-warning-800 dark:bg-warning-900/20 dark:text-warning-200">
                    {horas(costo!.horasSinCosto)} de personas sin costo cargado no están sumadas: el costo real es mayor y el margen, menor.
                </p>
            )}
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
                                        <td className="text-right tabular-nums">{horas(p.horas)}{p.horasExtra > 0 && <span className="block text-xs text-muted-foreground">{horas(p.horasExtra)} extra</span>}</td>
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
                {(veCosto || r.horasDevolucion > 0 || r.horasOT > 0) && (
                    <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                        {veCosto && <p>Costo por hora: promedio de lo que regía cada día{costo!.recargo ? `, con el recargo (hoy ${costo!.recargo.porcentaje.toLocaleString('es-AR')} %)` : ''}. Las horas extra cuestan × {costo!.factorExtra.toLocaleString('es-AR')}.</p>}
                        {r.horasDevolucion > 0 && <p>{horas(r.horasDevolucion)} de devolución no se cobran ni se costean.</p>}
                        {r.horasOT > 0 && <p>{horas(r.horasOT)} cargadas en órdenes de trabajo van aparte y no están sumadas.</p>}
                    </div>
                )}
            </Panel>

            <Panel
                title={<>Materiales utilizados {data.hasPendingReturns && <Badge tone="danger" className="ml-2">Devoluciones pendientes</Badge>}</>}
                description="A precio de venta"
                actions={<Button variant="ghost" size="sm" icon={<RefreshCw />} onClick={onSincronizar}>Actualizar precios</Button>}
                padded={false}
            >
                {data.materials.length === 0 ? <EmptyState title="Sin materiales utilizados" /> : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead><tr><th scope="col">Código</th><th scope="col">Material</th><th scope="col" className="text-right">Cantidad</th><th scope="col" className="text-right">Precio unitario</th><th scope="col" className="text-right">Subtotal</th></tr></thead>
                            <tbody>
                                {data.materials.map((m) => (
                                    <tr key={m.id}>
                                        <td className="font-mono text-xs text-muted-foreground">{m.codigo || '—'}</td>
                                        <td>{m.name}</td>
                                        <td className="text-right tabular-nums">{m.cantidad.toLocaleString('es-AR')} {m.unidad}</td>
                                        <td className="text-right"><EditablePriceCell value={m.precioUnitario} onSave={(v) => onPrecio(m.codigo, m.id, m.name, v)} formatCurrency={formatCurrency} /></td>
                                        <td className="text-right tabular-nums">{formatCurrency(m.costo)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Panel>
        </>
    );
}

function EditablePriceCell({ value, onSave, formatCurrency }: { value: number, onSave: (v: number) => void, formatCurrency: (v: number) => string }) {
    const [isEditing, setIsEditing] = useState(false);
    const [val, setVal] = useState(value.toString());

    useEffect(() => { setVal(value.toString()); }, [value]);

    const handleBlur = () => {
        setIsEditing(false);
        const parsed = parseFloat(val);
        if (!isNaN(parsed) && parsed >= 0 && parsed !== value) {
            onSave(parsed);
        } else {
            setVal(value.toString());
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleBlur();
        if (e.key === 'Escape') {
            setVal(value.toString());
            setIsEditing(false);
        }
    };

    if (isEditing) {
        return (
            <input 
                autoFocus
                type="number" 
                min={0}
                step="any"
                value={val} 
                onChange={e => setVal(e.target.value)} 
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                className="w-24 bg-card text-card-foreground border border-primary/50 shadow-sm rounded px-1.5 py-1 outline-none focus:ring-2 focus:ring-primary/20 text-right text-sm font-medium"
            />
        );
    }

    return (
        <span 
            onClick={() => setIsEditing(true)} 
            className="text-sm font-medium text-slate-500 dark:text-slate-400 cursor-text hover:bg-slate-100 dark:hover:bg-slate-700/50 px-2 py-1 rounded transition-colors"
            title="Click para editar"
        >
            {formatCurrency(value)}
        </span>
    );
}
