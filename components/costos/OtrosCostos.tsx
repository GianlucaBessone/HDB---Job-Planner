'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState, Panel, useConfirmar } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { useAcceso } from '@/lib/store/useAccessStore';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';
import { RUBRO_LABEL, cantidadTxt, type RubroCosto } from '@/lib/costos/calculo';
import { VIAJE_ESTADO_LABEL, VIAJE_ESTADO_TONE, type ViajeEstado } from '@/lib/viajes';
import CargaDialog from '@/components/costos/CargaDialog';
import type { CargaProyecto, CostData } from '@/components/costos/tipos';

/** Vehículos, equipos, subcontratos y demás costos cargados, y los viajes del proyecto. */
export default function OtrosCostos({ data, onCambio }: { data: CostData; onCambio: () => void }) {
    const { puede } = useAcceso();
    const [edicion, setEdicion] = useState<CargaProyecto | 'nueva' | null>(null);
    const [confirmar, dialogo] = useConfirmar();
    const { cargas, viajes } = data;
    const edita = puede('costos.cargar') && cargas !== null;

    const borrar = async (c: CargaProyecto) => {
        if (!(await confirmar({ title: 'Eliminar este costo', message: `${c.descripcion}, ${pesos(c.total)}. Deja de sumar al costo del proyecto.`, confirmLabel: 'Eliminar' }))) return;
        try {
            await api(`/api/projects/${data.project.id}/costos/${c.id}`, { method: 'DELETE' });
            showToast('Costo eliminado', 'success');
            onCambio();
        } catch (e: any) {
            showToast(e.message, 'error');
        }
    };
    const periodo = (c: CargaProyecto) => (c.enCurso ? `Desde el ${fechaCorta(c.fecha)}` : c.fechaHasta && c.fechaHasta !== c.fecha ? `${fechaCorta(c.fecha)} al ${fechaCorta(c.fechaHasta)}` : fechaCorta(c.fecha));

    return (
        <>
            <Panel
                title="Vehículos, equipos y otros costos"
                description="Sin IVA"
                actions={edita && <Button variant="secondary" size="sm" icon={<Plus />} onClick={() => setEdicion('nueva')}>Agregar costo</Button>}
                padded={false}
            >
                {cargas === null ? <EmptyState title="Todavía no está instalado" description="Falta actualizar la base de datos para cargar estos costos." />
                    : cargas.length === 0 ? <EmptyState title="Sin costos cargados" description="Agregá los km de las camionetas, los elevadores alquilados y los subcontratos." /> : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead><tr><th scope="col">Costo</th><th scope="col">Fecha</th><th scope="col" className="text-right">Cantidad</th><th scope="col" className="text-right">Costo unitario</th><th scope="col" className="text-right">Total</th>{edita && <th scope="col"><span className="sr-only">Acciones</span></th>}</tr></thead>
                                <tbody>
                                    {cargas.map((c) => (
                                        <tr key={c.id}>
                                            <td>{c.descripcion}<span className="block text-xs text-muted-foreground">{[RUBRO_LABEL[c.rubro as RubroCosto] ?? c.rubro, c.recurso?.identificacion, c.comprobante && `Comp. ${c.comprobante}`].filter(Boolean).join(' · ')}</span></td>
                                            <td>{periodo(c)}{c.enCurso && <Badge tone="info" className="ml-2">En uso</Badge>}</td>
                                            <td className="whitespace-nowrap text-right tabular-nums">{cantidadTxt(c.cantidad, c.unidad)}</td>
                                            <td className="whitespace-nowrap text-right tabular-nums">{c.unidad === 'total' ? '—' : pesos(c.costoUnitario)}</td>
                                            <td className="whitespace-nowrap text-right tabular-nums">{pesos(c.total)}</td>
                                            {edita && <td className="text-right"><div className="flex justify-end gap-1"><button type="button" className="btn btn-ghost btn-icon btn-sm btn-icon-inline" aria-label={`Editar ${c.descripcion}`} title={`Editar ${c.descripcion}`} onClick={() => setEdicion(c)}><Pencil aria-hidden="true" /></button><button type="button" className="btn btn-ghost btn-icon btn-sm btn-icon-inline" aria-label={`Eliminar ${c.descripcion}`} title={`Eliminar ${c.descripcion}`} onClick={() => borrar(c)}><Trash2 aria-hidden="true" /></button></div></td>}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
            </Panel>

            {viajes.length > 0 && (
                <Panel title="Viajes" description="Gastos aprobados en la rendición o, si falta rendir, los cargados. Se suman solos." padded={false}>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead><tr><th scope="col">Viaje</th><th scope="col">Fechas</th><th scope="col">Estado</th><th scope="col" className="text-right">Gasto</th></tr></thead>
                            <tbody>
                                {viajes.map((v) => (
                                    <tr key={v.id}>
                                        <td><Link href={`/viajes/${v.id}`} className="text-primary hover:underline">{v.codigo}</Link><span className="block text-xs text-muted-foreground">{v.motivo}</span></td>
                                        <td>{fechaCorta(v.fechaInicio)}{v.fechaFin !== v.fechaInicio && ` al ${fechaCorta(v.fechaFin)}`}</td>
                                        <td><Badge tone={VIAJE_ESTADO_TONE[v.estado as ViajeEstado]}>{VIAJE_ESTADO_LABEL[v.estado as ViajeEstado] ?? v.estado}</Badge></td>
                                        <td className="whitespace-nowrap text-right tabular-nums">{pesos(v.total)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Panel>
            )}
            {edicion && <CargaDialog projectId={data.project.id} carga={edicion === 'nueva' ? null : edicion} viajes={viajes} hoy={data.hoy} onClose={() => setEdicion(null)} onGuardado={() => { setEdicion(null); onCambio(); }} />}
            {dialogo}
        </>
    );
}
