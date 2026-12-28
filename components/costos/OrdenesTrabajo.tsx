'use client';

import Link from 'next/link';
import { Badge, Panel } from '@/components/ui';
import { horasTxt, pesos } from '@/components/presupuestosServicio/cliente';
import CeldaImporte from '@/components/costos/CeldaImporte';
import type { CostData } from '@/components/costos/tipos';
import { ESTADO_OT_INFO, estadoDe } from '@/lib/estados';

/** Lo que cobran las órdenes de trabajo del proyecto. El costo de esas horas ya está en Mano de obra. */
export default function OrdenesTrabajo({ data, onCostoMaterial }: { data: CostData; onCostoMaterial?: (clave: string, costo: number | null) => void }) {
    const o = data.ordenes;
    if (!o) return null;
    const total = (f: (x: (typeof o.lista)[number]) => number) => o.lista.reduce((a, x) => a + f(x), 0);
    return (
        <Panel
            title="Órdenes de trabajo"
            description={data.presupuesto ? 'El proyecto se cobra por su presupuesto: estos importes son informativos' : 'Lo que se cobra en cada orden. El costo sale de las horas del registro de tiempos'}
            padded={false}
        >
            <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead><tr><th scope="col">Orden</th><th scope="col" className="text-right">Registradas</th><th scope="col" className="text-right">Se cobran</th><th scope="col" className="text-right">Mano de obra</th><th scope="col" className="text-right">Materiales</th><th scope="col" className="text-right">Ya firmado</th></tr></thead>
                    <tbody>
                        {o.lista.map((x) => (
                            <tr key={x.id}>
                                <td><Link href={`/ordenes-trabajo/${x.id}`} className="font-medium text-primary hover:underline">{x.numero}</Link><span className="block text-xs text-muted-foreground">{estadoDe(ESTADO_OT_INFO, x.estado).label}</span></td>
                                <td className="text-right tabular-nums">{horasTxt(x.registradas)}</td>
                                <td className="text-right tabular-nums">{horasTxt(x.cobradas)}</td>
                                <td className="whitespace-nowrap text-right tabular-nums">{pesos(x.manoObra)}</td>
                                <td className="whitespace-nowrap text-right tabular-nums">{pesos(x.materiales)}</td>
                                <td className="whitespace-nowrap text-right tabular-nums">{pesos(x.firmado)}</td>
                            </tr>
                        ))}
                    </tbody>
                    {o.lista.length > 1 && (
                        <tfoot>
                            <tr className="border-t border-border font-semibold">
                                <td className="px-3 py-2">Total</td>
                                <td className="px-3 py-2 text-right tabular-nums">{horasTxt(total((x) => x.registradas))}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{horasTxt(total((x) => x.cobradas))}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pesos(total((x) => x.manoObra))}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pesos(total((x) => x.materiales))}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pesos(total((x) => x.firmado))}</td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
            <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                {!data.presupuesto && o.horasFuera > 0 && <p>Además, {horasTxt(o.horasFuera)} registradas fuera de estas órdenes se estiman a su valor hora: {pesos(o.ventaFuera)}.</p>}
                {o.sinRegistro.map((p) => <p key={p.id}>{p.nombre}: se cobran {horasTxt(p.horas)} ({pesos(p.venta)}) y no tiene horas registradas en el proyecto, así que no suman costo.</p>)}
                <p>Los importes de cada orden van como los ve el cliente{data.preciosConIva ? '; los materiales incluyen IVA y el resumen de arriba lo descuenta' : ''}.</p>
            </div>
            {data.materialesOt.length > 0 && (
                <div className="overflow-x-auto border-t border-border">
                    <table className="w-full text-left text-sm">
                        <thead><tr><th scope="col">Orden</th><th scope="col">Material</th><th scope="col" className="text-right">Cantidad</th><th scope="col" className="text-right">Se cobra sin IVA</th><th scope="col" className="text-right">Costo unitario</th><th scope="col" className="text-right">Costo</th></tr></thead>
                        <tbody>
                            {data.materialesOt.map((m) => (
                                <tr key={m.id}>
                                    <td className="whitespace-nowrap">{m.orden}</td>
                                    <td>{m.name}{m.codigo && <span className="block font-mono text-xs text-muted-foreground">{m.codigo}</span>}</td>
                                    <td className="text-right tabular-nums">{m.cantidad.toLocaleString('es-AR')}</td>
                                    <td className="whitespace-nowrap text-right tabular-nums">{pesos(m.venta)}</td>
                                    <td className="text-right tabular-nums">
                                        {onCostoMaterial
                                            ? <CeldaImporte valor={m.costoUnitario} etiqueta={`Costo de ${m.name}`} onGuardar={(v) => onCostoMaterial(m.clave, v)} onVaciar={() => onCostoMaterial(m.clave, null)} />
                                            : m.costoUnitario === null ? <Badge tone="warning">Sin costo</Badge> : pesos(m.costoUnitario)}
                                        {(m.origenCosto === 'manual' || m.aproximado) && <span className="block text-xs text-muted-foreground">{m.origenCosto === 'manual' ? 'Cargado a mano' : 'Aproximado'}</span>}
                                    </td>
                                    <td className="whitespace-nowrap text-right tabular-nums">{m.costoTotal === null ? '—' : pesos(m.costoTotal)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </Panel>
    );
}
