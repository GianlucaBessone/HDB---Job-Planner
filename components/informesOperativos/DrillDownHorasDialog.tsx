'use client';

import { useState } from 'react';
import { Clock } from 'lucide-react';
import { Dialog, Tabs } from '@/components/ui';
import { fmtHoras, type DatosInforme } from '@/lib/informesOperativos/tipos';
import { BarrasH, COLOR } from './graficos';
import { Fuente, SinDatos, Tabla, td, tdNum, th, thNum } from './piezas';

type Vista = 'persona' | 'obra' | 'ot';

/** Drill-down de las horas del período: por persona, por obra y por orden de trabajo. */
export default function DrillDownHorasDialog({ open, onClose, datos, onEmpleado }: { open: boolean; onClose: () => void; datos: DatosInforme; onEmpleado: (id: string) => void }) {
    const [vista, setVista] = useState<Vista>('persona');
    const personas = datos.personal.empleados.filter((e) => e.horas > 0);
    const obras = datos.obras.filter((o) => o.horas > 0).sort((a, b) => b.horas - a.horas);
    const ots = datos.produccion.horasPorOt;
    return (
        <Dialog
            open={open}
            onClose={onClose}
            size="lg"
            icon={<Clock className="w-5 h-5" />}
            title={`Horas de ${datos.periodo.etiqueta}`}
            description={`${fmtHoras(datos.produccion.horasTotales)} registradas · ${fmtHoras(datos.produccion.horasEnObras)} en obras · ${fmtHoras(datos.produccion.horasSinProyecto)} sin obra`}
        >
            <Tabs
                label="Desglose de horas"
                value={vista}
                onChange={(v) => setVista(v as Vista)}
                tabs={[
                    { id: 'persona', label: 'Por persona', count: personas.length },
                    { id: 'obra', label: 'Por obra', count: obras.length },
                    { id: 'ot', label: 'Por orden de trabajo', count: ots.length },
                ]}
                className="mb-3"
            />
            {vista === 'persona' && (
                <>
                    <BarrasH datos={personas.map((e) => ({ nombre: e.nombre, valor: e.horas }))} max={30} onSelect={(i) => onEmpleado(personas[i].id)} />
                    <Fuente>registro de horas (sin ausencias). Clic en una persona para ver su detalle.</Fuente>
                </>
            )}
            {vista === 'obra' && (
                <>
                    {obras.length ? (
                        <Tabla>
                            <thead>
                                <tr>
                                    <th className={th}>Obra</th>
                                    <th className={th}>Cliente</th>
                                    <th className={thNum}>Horas</th>
                                    <th className={th}>Personas</th>
                                </tr>
                            </thead>
                            <tbody>
                                {obras.map((o) => (
                                    <tr key={o.id}>
                                        <td className={td}>{o.codigo ? `${o.codigo} · ` : ''}{o.nombre}</td>
                                        <td className={td}>{o.cliente}</td>
                                        <td className={tdNum}>{fmtHoras(o.horas)}</td>
                                        <td className={td + ' text-xs'}>
                                            {o.personal.map((p, i) => (
                                                <span key={p.id}>
                                                    {i > 0 && ', '}
                                                    <button type="button" className="hover:underline" onClick={() => onEmpleado(p.id)}>
                                                        {p.nombre}
                                                    </button>{' '}
                                                    ({fmtHoras(p.horas)})
                                                </span>
                                            ))}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </Tabla>
                    ) : (
                        <SinDatos texto="Sin horas en obras" />
                    )}
                    <Fuente>registro de horas por proyecto</Fuente>
                </>
            )}
            {vista === 'ot' && (
                <>
                    {ots.length ? <BarrasH datos={ots.map((o) => ({ nombre: `${o.numero} · ${o.obra}`, valor: o.horas }))} color={COLOR.acento} max={30} /> : <SinDatos texto="Ninguna OT con ciclo firmado en el período" />}
                    <Fuente>horas certificadas en los ciclos firmados de las órdenes de trabajo. Es una fuente distinta del registro de horas: no se suman.</Fuente>
                </>
            )}
        </Dialog>
    );
}
