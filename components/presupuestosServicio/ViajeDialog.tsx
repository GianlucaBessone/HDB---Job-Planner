'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Select, Switch } from '@/components/ui';
import { lineasDeViaje, type LineaViaje } from '@/lib/presupuestosServicio/adicionales';
import { MEDIOS_TRANSPORTE, type ValoresTarifa } from '@/lib/viajes';
import { pesos } from './cliente';

const num = (s: string) => Math.max(0, Number(s.replace(',', '.')) || 0);

/** Arma los viáticos de una obra con los valores de referencia de Viajes y viáticos. */
export default function ViajeDialog({ tarifa, personas, dias, onClose, onAgregar }: {
    tarifa: ValoresTarifa;
    /** Sugeridos según el plazo del presupuesto. */
    personas: number;
    dias: number;
    onClose: () => void;
    onAgregar: (lineas: LineaViaje[]) => void;
}) {
    const [f, setF] = useState({
        personas: String(personas), dias: String(Math.max(1, dias)), noches: String(Math.max(0, dias - 1)), medio: 'vehiculo_nafta', km: '', idaYVuelta: true, viajes: '1',
        desayuno: false, comidas: '1', lugar: 'viaje' as 'viaje' | 'residencia', hoteleria: false,
    });
    const cambiar = (c: Partial<typeof f>) => setF((v) => ({ ...v, ...c }));
    const lineas = lineasDeViaje(tarifa, {
        personas: num(f.personas), dias: num(f.dias), noches: num(f.noches), viajes: num(f.viajes), medioTransporte: f.medio || null, kmIda: num(f.km), idaYVuelta: f.idaYVuelta,
        desayuno: f.desayuno, comidasPorDia: Number(f.comidas), lugarComidas: f.lugar, hoteleria: f.hoteleria,
    });
    const campo = (id: string, label: string, k: 'personas' | 'dias' | 'noches' | 'km' | 'viajes', hint?: string) => (
        <Field label={label} htmlFor={id} hint={hint}><input id={id} className="input tabular-nums" inputMode="decimal" placeholder="0" value={f[k]} onChange={(e) => cambiar({ [k]: e.target.value })} /></Field>
    );

    return (
        <Dialog
            open
            onClose={onClose}
            title="Calcular viaje"
            description="Usa los valores de referencia de Viajes y viáticos. Después podés corregir cada línea."
            footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button disabled={!lineas.length} onClick={() => onAgregar(lineas)}>Agregar al presupuesto</Button></>}
        >
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    {campo('viaje-personas', 'Personas', 'personas')}
                    {campo('viaje-dias', 'Días', 'dias')}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Select label="Transporte" value={f.medio} onChange={(e) => cambiar({ medio: e.target.value })}>
                        <option value="">Sin traslados</option>
                        {MEDIOS_TRANSPORTE.filter((m) => m.tarifa).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </Select>
                    {f.medio && campo('viaje-km', 'Km de ida', 'km')}
                    {f.medio && campo('viaje-viajes', 'Cantidad de viajes', 'viajes')}
                </div>
                {f.medio && <Switch checked={f.idaYVuelta} onChange={(idaYVuelta) => cambiar({ idaYVuelta })} label="Ida y vuelta" hint="Duplica los km de cada viaje" />}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Select label="Almuerzo y cena" value={f.comidas} onChange={(e) => cambiar({ comidas: e.target.value })}>
                        <option value="0">No</option>
                        <option value="1">Una por día</option>
                        <option value="2">Las dos</option>
                    </Select>
                    {f.comidas !== '0' && (
                        <Select label="Dónde comen" value={f.lugar} onChange={(e) => cambiar({ lugar: e.target.value as 'viaje' | 'residencia' })}>
                            <option value="viaje">En viaje</option>
                            <option value="residencia">En lugar de residencia</option>
                        </Select>
                    )}
                </div>
                <Switch checked={f.desayuno} onChange={(desayuno) => cambiar({ desayuno })} label="Desayuno" />
                <Switch checked={f.hoteleria} onChange={(hoteleria) => cambiar({ hoteleria })} label="Hotelería" />
                {f.hoteleria && campo('viaje-noches', 'Noches', 'noches')}
                {lineas.length > 0 ? (
                    <div className="rounded-lg bg-surface-sunken px-3 py-2 text-sm">
                        <ul className="space-y-1">
                            {lineas.map((l) => (
                                <li key={l.descripcion} className="flex justify-between gap-3">
                                    <span>{l.descripcion} <span className="whitespace-nowrap text-muted-foreground">· {l.cantidad.toLocaleString('es-AR')} × {pesos(l.costoUnitario)}</span></span>
                                    <span className="whitespace-nowrap tabular-nums">{pesos(l.cantidad * l.costoUnitario)}</span>
                                </li>
                            ))}
                        </ul>
                        <p className="mt-2 flex justify-between gap-3 border-t border-border pt-2 font-semibold"><span>Costo</span><span className="whitespace-nowrap tabular-nums">{pesos(lineas.reduce((a, l) => a + l.cantidad * l.costoUnitario, 0))}</span></p>
                    </div>
                ) : <p className="text-sm text-muted-foreground">Completá los km o elegí comidas u hotelería.</p>}
            </div>
        </Dialog>
    );
}
