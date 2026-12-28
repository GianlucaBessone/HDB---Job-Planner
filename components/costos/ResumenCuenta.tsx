'use client';

import { AlertTriangle } from 'lucide-react';
import { Panel, Stat } from '@/components/ui';
import { pesos } from '@/components/presupuestosServicio/cliente';
import type { CostData } from '@/components/costos/tipos';

const pct = (n: number) => `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`;
/** El signo va antes del $: -$ 1.000 */
const conSigno = (n: number) => (n < 0 ? `-${pesos(-n)}` : pesos(n));
const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-AR')} ${n === 1 ? uno : varios}`;

/** Avisos de lo que falta para que la cuenta sea confiable. */
function avisos(d: CostData): string[] {
    const f = d.faltantes;
    const p = d.faltantesPrevisto;
    const sinPrever = p ? [
        p.horasSinCosto > 0 && `${p.horasSinCosto.toLocaleString('es-AR')} h`,
        p.materialesSinCosto > 0 && plural(p.materialesSinCosto, 'material', 'materiales'),
        p.adicionalesSinCosto > 0 && plural(p.adicionalesSinCosto, 'vehículo, alquiler o viático', 'vehículos, alquileres o viáticos'),
    ].filter(Boolean) : [];
    return [
        f.rubrosSinCargar.length > 0 && `Previsto en el presupuesto y todavía sin costo cargado: ${f.rubrosSinCargar.join(', ')}.`,
        f.horasSinCosto > 0 && `${f.horasSinCosto.toLocaleString('es-AR')} h de personas sin costo cargado no están sumadas.`,
        f.horasSinOrden > 0 && `${f.horasSinOrden.toLocaleString('es-AR')} h registradas no tienen orden de trabajo elegida: ${d.presupuesto ? 'revisá en cuál se trabajó' : 'lo que se cobra por ellas es una estimación'}. Elegila desde la orden, en «Horas del registro».`,
        f.horasAMano > 0 && `${f.horasAMano.toLocaleString('es-AR')} h están cargadas a mano en las órdenes y también en el registro. Se cuentan una sola vez; para dejarlas unidas, traelas desde la orden, en «Horas del registro».`,
        f.materialesSinCosto > 0 && `${plural(f.materialesSinCosto, 'material no tiene costo y no está sumado', 'materiales no tienen costo y no están sumados')}. Podés cargarlo en las tablas de materiales.`,
        f.materialesAproximados > 0 && `${plural(f.materialesAproximados, 'material tiene', 'materiales tienen')} costo aproximado: se cargó sin tener el costo del proveedor de ese momento.`,
        f.viajesSinRendir > 0 && `${plural(f.viajesSinRendir, 'viaje sin cerrar', 'viajes sin cerrar')}: el gasto puede cambiar al rendirlo.`,
        f.alquileresAbiertos > 0 && `${plural(f.alquileresAbiertos, 'alquiler sigue', 'alquileres siguen')} en curso en un proyecto finalizado y suma todos los días. Cargale la fecha de fin.`,
        f.combustibleRepetido > 0 && `Los viajes ya suman ${pesos(f.combustibleRepetido)} de combustible. Si el costo por km del vehículo lo incluye, está contado dos veces.`,
        f.facturasDeMas > 0 && `${plural(f.facturasDeMas, 'costo está cargado', 'costos están cargados')} por menos de lo que se facturó: el costo real es mayor. Mirá Facturas de proveedores.`,
        f.facturasRepetidas > 0 && `${plural(f.facturasRepetidas, 'factura suma', 'facturas suman')} como costo nuevo y se parece${f.facturasRepetidas === 1 ? '' : 'n'} a algo ya cargado. Si es lo mismo, está contado dos veces.`,
        f.facturasSueltas > 0 && `${plural(f.facturasSueltas, 'factura asignada', 'facturas asignadas')} a un viaje o un costo que ya no está en este proyecto. Revisá la asignación.`,
        sinPrever.length > 0 && `Al costo previsto le falta el costo de ${sinPrever.join(', ')}.`,
    ].filter((x): x is string => Boolean(x));
}

/** Cuánto se pasó el costo real del previsto. Por debajo no es un ahorro hasta que la obra termina: va sin color. */
function Desvio({ real, previsto }: { real: number | null; previsto: number | null | undefined }) {
    if (real === null || previsto === null || previsto === undefined) return <>—</>;
    const d = Math.round((real - previsto) * 100) / 100;
    return <span className={d > 0 ? 'text-danger-700 dark:text-danger-300' : undefined}>{d > 0 ? '+' : ''}{conSigno(d)}</span>;
}

/** Cobrado contra costo previsto y real, rubro por rubro. Sin permiso para ver mano de obra no hay total ni margen. */
export default function ResumenCuenta({ data, conIva }: { data: CostData; conIva: boolean }) {
    const { cuenta: c, presupuesto } = data;
    const cobro = (n: number) => pesos(conIva ? n * 1.21 : n);
    const filas = c.filas.filter((f) => f.id === 'mano_obra' || f.id === 'materiales' || f.costo || f.venta || f.previsto);
    const previsto = c.previsto;
    const conPrevisto = Boolean(presupuesto);
    const importe = (n: number | null | undefined) => (n === null || n === undefined ? <span className="text-muted-foreground">Sin permiso</span> : pesos(n));
    const lista = avisos(data);
    const incompleta = data.faltantes.horasSinCosto > 0 || data.faltantes.materialesSinCosto > 0 || (data.finalizado && data.faltantes.rubrosSinCargar.length > 0);

    return (
        <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Stat label={presupuesto ? 'Cotizado' : 'A cobrar'} value={cobro(c.venta)} hint={`${presupuesto ? `${presupuesto.numero}, ` : 'Mano de obra y materiales, '}${conIva ? 'con' : 'sin'} IVA`} />
                <Stat label={c.costo === null ? 'Costo sin mano de obra' : 'Costo real'} value={pesos(c.costoVisible)} hint={c.costo === null ? 'No tenés permiso para ver el costo de mano de obra' : 'Lo que le costó a la empresa, sin IVA'} />
                {c.margen && (
                    <Stat
                        label={data.finalizado ? 'Margen' : 'Margen a la fecha'}
                        value={c.margen.porcentaje === null ? '—' : pct(c.margen.porcentaje)}
                        tone={c.margen.importe < 0 ? 'danger' : incompleta ? 'warning' : 'success'}
                        hint={`${conSigno(c.margen.importe)}${incompleta ? '. Es menor: faltan costos' : presupuesto && !data.finalizado ? '. Baja a medida que se cargan costos' : ''}${previsto?.margen.porcentaje != null ? `. Previsto: ${pct(previsto.margen.porcentaje)}` : ''}`}
                    />
                )}
            </div>

            {lista.length > 0 && (
                <div role="status" className="flex gap-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2.5 text-sm text-warning-800 dark:border-warning-900 dark:bg-warning-950 dark:text-warning-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <ul className="space-y-1">{lista.map((a) => <li key={a}>{a}</li>)}</ul>
                </div>
            )}

            <Panel title="Resumen por rubro" description={presupuesto ? 'Sin IVA. El previsto usa los costos del día en que se envió el presupuesto' : 'Sin IVA'} padded={false}>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead>
                            <tr>
                                <th scope="col">Rubro</th>
                                <th scope="col" className="text-right">{presupuesto ? 'Cotizado' : 'A cobrar'}</th>
                                {conPrevisto && <th scope="col" className="text-right">Costo previsto</th>}
                                <th scope="col" className="text-right">Costo real</th>
                                {conPrevisto && <th scope="col" className="text-right">Desvío de costo</th>}
                                <th scope="col" className="text-right">Margen</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filas.map((f) => (
                                <tr key={f.id}>
                                    <td>{f.label}</td>
                                    <td className="whitespace-nowrap text-right tabular-nums">{f.venta === null ? <span className="whitespace-normal text-muted-foreground">No se cobra aparte</span> : pesos(f.venta)}</td>
                                    {conPrevisto && <td className="whitespace-nowrap text-right tabular-nums">{importe(f.previsto)}</td>}
                                    <td className="whitespace-nowrap text-right tabular-nums">{importe(f.costo)}</td>
                                    {conPrevisto && <td className="whitespace-nowrap text-right tabular-nums"><Desvio real={f.costo} previsto={f.previsto} /></td>}
                                    <td className="whitespace-nowrap text-right tabular-nums">{f.costo === null ? '—' : conSigno((f.venta ?? 0) - f.costo)}</td>
                                </tr>
                            ))}
                        </tbody>
                        {c.margen && (
                            <tfoot>
                                <tr className="border-t border-border font-semibold">
                                    <td className="px-3 py-2">Total</td>
                                    <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums">{pesos(c.venta)}</td>
                                    {conPrevisto && <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums">{previsto ? pesos(previsto.costo) : '—'}</td>}
                                    <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums">{pesos(c.costo)}</td>
                                    {conPrevisto && <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums"><Desvio real={c.costo} previsto={previsto?.costo} /></td>}
                                    <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums">{conSigno(c.margen.importe)}</td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </Panel>
        </>
    );
}
