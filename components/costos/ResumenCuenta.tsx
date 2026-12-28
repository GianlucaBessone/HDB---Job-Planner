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
    return [
        f.horasSinCosto > 0 && `${f.horasSinCosto.toLocaleString('es-AR')} h de personas sin costo cargado no están sumadas.`,
        f.materialesSinCosto > 0 && `${plural(f.materialesSinCosto, 'material no tiene costo y no está sumado', 'materiales no tienen costo y no están sumados')}. Podés cargarlo en la tabla de materiales.`,
        f.materialesAproximados > 0 && `${plural(f.materialesAproximados, 'material tiene', 'materiales tienen')} costo aproximado: se cargó sin tener el costo del proveedor de ese momento.`,
        f.viajesSinRendir > 0 && `${plural(f.viajesSinRendir, 'viaje sin cerrar', 'viajes sin cerrar')}: el gasto puede cambiar al rendirlo.`,
        f.alquileresAbiertos > 0 && `${plural(f.alquileresAbiertos, 'alquiler sigue', 'alquileres siguen')} en curso en un proyecto finalizado y suma todos los días. Cargale la fecha de fin.`,
        f.combustibleRepetido > 0 && `Los viajes ya suman ${pesos(f.combustibleRepetido)} de combustible. Si el costo por km del vehículo lo incluye, está contado dos veces.`,
    ].filter((x): x is string => Boolean(x));
}

/** Cobrado contra costo real, rubro por rubro. Sin permiso para ver mano de obra no hay total ni margen. */
export default function ResumenCuenta({ data, conIva }: { data: CostData; conIva: boolean }) {
    const { cuenta: c, presupuesto } = data;
    const cobro = (n: number) => pesos(conIva ? n * 1.21 : n);
    const filas = c.filas.filter((f) => f.id === 'mano_obra' || f.id === 'materiales' || f.costo);
    const lista = avisos(data);
    const incompleta = data.faltantes.horasSinCosto > 0 || data.faltantes.materialesSinCosto > 0;

    return (
        <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Stat label={presupuesto ? 'Cotizado' : 'A cobrar'} value={cobro(c.venta)} hint={`${presupuesto ? `${presupuesto.numero}. ` : ''}Mano de obra y materiales, ${conIva ? 'con' : 'sin'} IVA`} />
                <Stat label={c.costo === null ? 'Costo sin mano de obra' : 'Costo real'} value={pesos(c.costoVisible)} hint={c.costo === null ? 'No tenés permiso para ver el costo de mano de obra' : 'Lo que le costó a la empresa, sin IVA'} />
                {c.margen && (
                    <Stat
                        label={data.finalizado ? 'Margen' : 'Margen a la fecha'}
                        value={c.margen.porcentaje === null ? '—' : pct(c.margen.porcentaje)}
                        tone={c.margen.importe < 0 ? 'danger' : incompleta ? 'warning' : 'success'}
                        hint={`${conSigno(c.margen.importe)}${incompleta ? '. Es menor: faltan costos' : presupuesto && !data.finalizado ? '. Baja a medida que se cargan costos' : ''}`}
                    />
                )}
            </div>

            {lista.length > 0 && (
                <div role="status" className="flex gap-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2.5 text-sm text-warning-800 dark:border-warning-900 dark:bg-warning-950 dark:text-warning-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <ul className="space-y-1">{lista.map((a) => <li key={a}>{a}</li>)}</ul>
                </div>
            )}

            <Panel title="Resumen por rubro" description="Sin IVA" padded={false}>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead>
                            <tr>
                                <th scope="col">Rubro</th>
                                <th scope="col" className="text-right">{presupuesto ? 'Cotizado' : 'A cobrar'}</th>
                                <th scope="col" className="text-right">Costo real</th>
                                <th scope="col" className="text-right">Diferencia</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filas.map((f) => (
                                <tr key={f.id}>
                                    <td>{f.label}</td>
                                    <td className="whitespace-nowrap text-right tabular-nums">{f.venta === null ? <span className="whitespace-normal text-muted-foreground">No se cobra aparte</span> : pesos(f.venta)}</td>
                                    <td className="whitespace-nowrap text-right tabular-nums">{f.costo === null ? <span className="text-muted-foreground">Sin permiso</span> : pesos(f.costo)}</td>
                                    <td className="whitespace-nowrap text-right tabular-nums">{f.costo === null ? '—' : conSigno((f.venta ?? 0) - f.costo)}</td>
                                </tr>
                            ))}
                        </tbody>
                        {c.margen && (
                            <tfoot>
                                <tr className="border-t border-border font-semibold">
                                    <td className="px-3 py-2">Total</td>
                                    <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums">{pesos(c.venta)}</td>
                                    <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums">{pesos(c.costo)}</td>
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
