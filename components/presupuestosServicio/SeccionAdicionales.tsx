'use client';

import { useState } from 'react';
import { Plus, Route, Trash2 } from 'lucide-react';
import { Badge, Button, Panel } from '@/components/ui';
import { RUBROS_COSTO, type RubroCosto } from '@/lib/costos/calculo';
import { UNIDADES_ADICIONAL, UNIDAD_ADICIONAL_LABEL, precioDesdeCosto, type LineaViaje, type UnidadAdicional } from '@/lib/presupuestosServicio/adicionales';
import { numCampo, pesos, reemplazarAlEditar } from './cliente';
import ViajeDialog from './ViajeDialog';
import type { DatosCotizables, FormAdicional } from './adicionalesForm';

const RUBRO_OPCION: Record<RubroCosto, string> = { vehiculo: 'Vehículo', equipo: 'Equipo o alquiler', subcontrato: 'Subcontrato', viatico: 'Viático', otro: 'Otro' };
const num = (s: string) => Number(String(s).replace(',', '.')) || 0;

/** Vehículos, alquileres, viáticos y otros rubros del presupuesto, con su costo previsto y su precio. */
export default function SeccionAdicionales({ lineas, subtotales, datos, veCostos, ivaDiscriminado, soloLectura, error, personas, dias, nuevaKey, onChange }: {
    lineas: FormAdicional[];
    subtotales: number[];
    datos: DatosCotizables | null;
    veCostos: boolean;
    ivaDiscriminado: boolean;
    soloLectura: boolean;
    error: (campo: string) => string | undefined;
    personas: number;
    dias: number;
    nuevaKey: () => string;
    onChange: (fn: (l: FormAdicional[]) => FormAdicional[]) => void;
}) {
    const [recargo, setRecargo] = useState('');
    const [viaje, setViaje] = useState(false);
    const recursos = datos?.recursos ?? [];
    const precioDe = (costo: number, iva = 21) => (costo > 0 ? numCampo(precioDesdeCosto(costo, num(recargo), iva, ivaDiscriminado)) : '');

    const agregar = (nuevas: Partial<FormAdicional>[]) => onChange((l) => [...l, ...nuevas.map((n) => ({
        key: nuevaKey(), id: null, rubro: 'otro' as RubroCosto, recursoId: null, descripcion: '', unidad: 'total' as UnidadAdicional, cantidad: '1', costoUnitario: '', precioUnitario: '', ivaPorcentaje: 21, ...n,
    }))]);
    const agregarRecurso = (id: string) => {
        const r = recursos.find((x) => x.id === id);
        if (r) agregar([{ rubro: r.clase, recursoId: r.id, descripcion: r.nombre, unidad: r.unidad, cantidad: '', costoUnitario: numCampo(r.costo), precioUnitario: precioDe(r.costo ?? 0) }]);
    };
    const agregarViaje = (l: LineaViaje[]) => {
        agregar(l.map((x) => ({ rubro: 'viatico' as RubroCosto, descripcion: x.descripcion, unidad: x.unidad, cantidad: String(x.cantidad), costoUnitario: numCampo(x.costoUnitario), precioUnitario: precioDe(x.costoUnitario) })));
        setViaje(false);
    };
    const editar = (key: string, c: Partial<FormAdicional>) => onChange((l) => l.map((x) => (x.key === key ? { ...x, ...c } : x)));
    const grupo = (clase: string, label: string) => {
        const de = recursos.filter((r) => r.clase === clase);
        return de.length ? <optgroup label={label}>{de.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.identificacion ? ` · ${r.identificacion}` : ''} (por {UNIDAD_ADICIONAL_LABEL[r.unidad]})</option>)}</optgroup> : null;
    };

    return (
        <Panel
            title="Vehículos, alquileres y viáticos"
            description="Con precio 0 no aparece en el documento del cliente, pero su costo cuenta en el margen."
            bodyClassName="p-0"
        >
            {!soloLectura && (
                <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                    {recursos.length > 0 && (
                        <select className="input w-full sm:w-72" value="" onChange={(e) => agregarRecurso(e.target.value)} aria-label="Agregar un vehículo o equipo del listado">
                            <option value="">Agregar vehículo o equipo…</option>
                            {grupo('vehiculo', 'Vehículos')}
                            {grupo('equipo', 'Equipos')}
                        </select>
                    )}
                    {datos?.tarifa && <Button variant="secondary" size="sm" icon={<Route />} onClick={() => setViaje(true)}>Calcular viaje</Button>}
                    <Button variant="secondary" size="sm" icon={<Plus />} onClick={() => agregar([{}])}>Otro ítem</Button>
                </div>
            )}
            {lineas.length === 0 ? (
                <p className="px-4 py-4 text-sm text-muted-foreground">Sin vehículos, alquileres ni viáticos.</p>
            ) : (
                <div className="relative overflow-x-auto">
                    <table className="w-full min-w-[740px]">
                        <thead>
                            <tr>
                                <th className="!pl-4 text-left">Descripción y rubro</th>
                                <th className="w-20 text-right">Cantidad</th>
                                <th className="w-32 text-left">Unidad</th>
                                {veCostos && <th className="w-28 text-right">Costo unit.</th>}
                                <th className="w-28 text-right">Precio unit.</th>
                                <th className="w-28 text-right">Subtotal</th>
                                {!soloLectura && <th className="w-10"><span className="sr-only">Quitar</span></th>}
                            </tr>
                        </thead>
                        <tbody>
                            {lineas.map((l, i) => {
                                const recurso = l.recursoId ? recursos.find((r) => r.id === l.recursoId) : undefined;
                                const actual = veCostos && !soloLectura && recurso?.costo && recurso.costo !== num(l.costoUnitario) ? recurso.costo : null;
                                return (
                                    <tr key={l.key}>
                                        <td className="!pl-4 align-top">
                                            <input className="input h-8" value={l.descripcion} onChange={(e) => editar(l.key, { descripcion: e.target.value })} placeholder="Descripción" aria-label="Descripción" aria-invalid={Boolean(error(`${i}.descripcion`))} maxLength={300} />
                                            {error(`${i}.descripcion`) && <p className="field-error" role="alert">{error(`${i}.descripcion`)}</p>}
                                            {l.recursoId ? <span className="mt-1 block text-xs text-muted-foreground">{RUBRO_OPCION[l.rubro]}</span> : (
                                                <select className="input mt-1 h-8 text-xs" value={l.rubro} onChange={(e) => editar(l.key, { rubro: e.target.value as RubroCosto })} aria-label="Rubro">
                                                    {RUBROS_COSTO.map((r) => <option key={r} value={r}>{RUBRO_OPCION[r]}</option>)}
                                                </select>
                                            )}
                                        </td>
                                        <td className="align-top">
                                            {l.unidad === 'total' ? <span className="block pt-1.5 text-right text-muted-foreground">—</span> : (
                                                <input className="input h-8 text-right tabular-nums" inputMode="decimal" placeholder="0" value={l.cantidad} {...reemplazarAlEditar} onChange={(e) => editar(l.key, { cantidad: e.target.value })} aria-label="Cantidad" aria-invalid={Boolean(error(`${i}.cantidad`))} />
                                            )}
                                            {error(`${i}.cantidad`) && <p className="field-error" role="alert">Falta la cantidad</p>}
                                        </td>
                                        <td className="align-top">
                                            {l.recursoId ? <span className="block pt-1.5">{UNIDAD_ADICIONAL_LABEL[l.unidad]}</span> : (
                                                <select className="input h-8" value={l.unidad} onChange={(e) => editar(l.key, { unidad: e.target.value as UnidadAdicional })} aria-label="Unidad">
                                                    {UNIDADES_ADICIONAL.map((u) => <option key={u} value={u}>{UNIDAD_ADICIONAL_LABEL[u]}</option>)}
                                                </select>
                                            )}
                                        </td>
                                        {veCostos && (
                                            <td className="align-top">
                                                <input className="input h-8 text-right tabular-nums" inputMode="decimal" placeholder="Sin costo" value={l.costoUnitario} {...reemplazarAlEditar} onChange={(e) => editar(l.key, { costoUnitario: e.target.value })} aria-label="Costo unitario previsto, sin IVA" />
                                                {actual && <button type="button" className="mt-1 whitespace-nowrap text-xs text-primary hover:underline" onClick={() => editar(l.key, { costoUnitario: numCampo(actual) })}>Usar {pesos(actual)}</button>}
                                            </td>
                                        )}
                                        <td className="align-top"><input className="input h-8 text-right tabular-nums" inputMode="decimal" placeholder="0" value={l.precioUnitario} {...reemplazarAlEditar} onChange={(e) => editar(l.key, { precioUnitario: e.target.value })} aria-label="Precio unitario" /></td>
                                        <td className="whitespace-nowrap text-right align-top tabular-nums"><span className="block pt-1.5">{subtotales[i] > 0 ? pesos(subtotales[i]) : <Badge tone="neutral">No se cobra</Badge>}</span></td>
                                        {!soloLectura && <td className="align-top"><Button variant="ghost" size="icon-sm" icon={<Trash2 />} aria-label={`Quitar ${l.descripcion || 'el ítem'}`} onClick={() => onChange((x) => x.filter((y) => y.key !== l.key))} /></td>}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {veCostos && lineas.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                    {!soloLectura && (
                        <>
                            <label htmlFor="recargo-adicionales">Precio = costo +</label>
                            <input id="recargo-adicionales" className="input h-8 w-16 text-right" inputMode="decimal" placeholder="0" value={recargo} {...reemplazarAlEditar} onChange={(e) => setRecargo(e.target.value)} />
                            <span>%</span>
                            <Button variant="secondary" size="sm" onClick={() => onChange((x) => x.map((l) => (num(l.costoUnitario) > 0 ? { ...l, precioUnitario: precioDe(num(l.costoUnitario), l.ivaPorcentaje) } : l)))}>Aplicar a todos</Button>
                        </>
                    )}
                    <span className="field-hint !mt-0">El costo es interno y va sin IVA. {ivaDiscriminado ? 'El precio también va sin IVA.' : 'El precio va con IVA incluido, como la lista.'}</span>
                </div>
            )}
            {viaje && datos?.tarifa && <ViajeDialog tarifa={datos.tarifa} personas={personas} dias={dias} onClose={() => setViaje(false)} onAgregar={agregarViaje} />}
        </Panel>
    );
}
