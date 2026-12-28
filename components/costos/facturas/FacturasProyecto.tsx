'use client';

import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Badge, Button, EmptyState, Panel, useConfirmar, type BadgeTone } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { useAcceso } from '@/lib/store/useAccessStore';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';
import { RUBRO_FACTURA_LABEL, type Contraste, type RubroFactura } from '@/lib/costos/facturas';
import AsignarFacturaDialog from '@/components/costos/facturas/AsignarFacturaDialog';
import ElegirFacturaDialog from '@/components/costos/facturas/ElegirFacturaDialog';
import type { CostData, FacturaProyecto } from '@/components/costos/tipos';

const conSigno = (n: number) => (n < 0 ? `-${pesos(-n)}` : pesos(n));
const ESTADO: Record<Contraste['estado'], { tono: BadgeTone; texto: (c: Contraste) => string }> = {
    coincide: { tono: 'success', texto: () => 'Coincide' },
    de_mas: { tono: 'warning', texto: (c) => `${pesos(c.diferencia)} más que lo cargado` },
    de_menos: { tono: 'info', texto: (c) => `${pesos(-c.diferencia)} menos que lo cargado` },
    parcial: { tono: 'neutral', texto: (c) => `Facturado en parte: ${conSigno(c.facturado)} de ${pesos(c.cargado)}` },
};

/** Facturas de proveedores asignadas al proyecto: las que suman y las que respaldan algo ya cargado, con la diferencia. */
export default function FacturasProyecto({ data, onCambio }: { data: CostData; onCambio: () => void }) {
    const { puede } = useAcceso();
    const [asignando, setAsignando] = useState<string | null>(null);
    const [eligiendo, setEligiendo] = useState(false);
    const [corrigiendo, setCorrigiendo] = useState<string | null>(null);
    const [confirmar, dialogo] = useConfirmar();
    const { facturas, contraste } = data;
    if (facturas === null) return null;

    const edita = puede('costos.cargar') && (puede('gastos.ver') || puede('gastos.gestionar'));
    const guardado = () => { setAsignando(null); onCambio(); };

    const respaldado = (f: FacturaProyecto): { nombre: string; contraste: Contraste | undefined } => {
        if (f.proyectoCostoId) return { nombre: data.cargas?.find((c) => c.id === f.proyectoCostoId)?.descripcion ?? 'Un costo que ya no está', contraste: contraste.cargas[f.proyectoCostoId] };
        if (f.viajeId) { const v = data.viajes.find((x) => x.id === f.viajeId); return { nombre: v ? `Viaje ${v.codigo}` : 'Un viaje que ya no está en el proyecto', contraste: contraste.viajes[f.viajeId] }; }
        return { nombre: 'Materiales usados', contraste: contraste.materiales ?? undefined };
    };

    const usarFacturado = async (costoId: string, nombre: string, c: Contraste) => {
        if (!(await confirmar({ title: 'Usar lo facturado', message: `«${nombre}» pasa de ${pesos(c.cargado)} a ${pesos(c.facturado)} en el costo del proyecto. La cantidad no cambia.`, confirmLabel: 'Usar lo facturado', tone: 'primary' }))) return;
        setCorrigiendo(costoId);
        try {
            await api(`/api/projects/${data.project.id}/costos/${costoId}/facturado`, { method: 'POST' });
            showToast('Costo actualizado', 'success');
            onCambio();
        } catch (e: any) {
            showToast(e.message, 'error');
        } finally {
            setCorrigiendo(null);
        }
    };

    return (
        <>
            <Panel
                title="Facturas de proveedores"
                description="Sin IVA. Lo que ya estaba cargado se compara y no suma de nuevo"
                actions={edita && <Button variant="secondary" size="sm" icon={<Plus />} onClick={() => setEligiendo(true)}>Asignar factura</Button>}
                padded={false}
            >
                {facturas.length === 0 ? <EmptyState title="Sin facturas asignadas" description="Asigná las facturas de alquileres, subcontratos y compras de este proyecto para confirmar su costo." /> : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead><tr><th scope="col">Factura</th><th scope="col">En el proyecto</th><th scope="col" className="text-right">Importe</th>{edita && <th scope="col"><span className="sr-only">Acciones</span></th>}</tr></thead>
                            <tbody>
                                {facturas.map((f, i) => {
                                    const r = f.modo === 'respalda' ? respaldado(f) : null;
                                    // El contraste es del costo completo: va una sola vez, en su primera factura
                                    const primera = r && facturas.findIndex((x) => x.modo === 'respalda' && x.proyectoCostoId === f.proyectoCostoId && x.viajeId === f.viajeId && x.rubro === f.rubro) === i;
                                    const carga = f.proyectoCostoId ? data.cargas?.find((c) => c.id === f.proyectoCostoId) : undefined;
                                    const corrige = edita && primera && carga && !carga.enCurso && (r.contraste?.estado === 'de_mas' || r.contraste?.estado === 'de_menos') && r.contraste.facturado > 0;
                                    return (
                                        <tr key={f.id}>
                                            <td>{f.proveedor}<span className="block text-xs text-muted-foreground">{f.numero} · {fechaCorta(f.fecha)}</span></td>
                                            <td>
                                                {r ? r.nombre : RUBRO_FACTURA_LABEL[f.rubro as RubroFactura] ?? f.rubro}
                                                <span className="mt-0.5 flex flex-wrap items-center gap-2">
                                                    {!r ? <Badge tone="info">Suma al costo</Badge> : <span className="text-xs text-muted-foreground">Ya cargado</span>}
                                                    {primera && r.contraste && <Badge tone={ESTADO[r.contraste.estado].tono}>{ESTADO[r.contraste.estado].texto(r.contraste)}</Badge>}
                                                    {corrige && <Button variant="secondary" size="sm" isLoading={corrigiendo === carga!.id} onClick={() => usarFacturado(carga!.id, carga!.descripcion, r!.contraste!)}>Usar lo facturado</Button>}
                                                </span>
                                            </td>
                                            <td className="whitespace-nowrap text-right tabular-nums">{conSigno(f.importe)}</td>
                                            {edita && <td className="text-right"><button type="button" className="btn btn-ghost btn-icon btn-sm btn-icon-inline" aria-label={`Cambiar la asignación de ${f.numero}`} title="Cambiar la asignación" onClick={() => setAsignando(f.facturaId)}><Pencil aria-hidden="true" /></button></td>}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Panel>
            {eligiendo && <ElegirFacturaDialog onClose={() => setEligiendo(false)} onElegir={(id) => { setEligiendo(false); setAsignando(id); }} />}
            {asignando && <AsignarFacturaDialog facturaId={asignando} projectId={data.project.id} onClose={() => setAsignando(null)} onGuardado={guardado} />}
            {dialogo}
        </>
    );
}
