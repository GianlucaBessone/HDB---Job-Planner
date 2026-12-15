'use client';

import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { Dialog, ErrorState, LoadingState, SegmentedControl } from '@/components/ui';
import { api } from '@/components/presupuestosServicio/cliente';
import type { HistorialEmpleado } from '@/lib/informesOperativos/calculo';
import { fmtHoras, fmtPct, tonoCumplimiento, tonoRendimiento, type DatosInforme, type EmpleadoInforme } from '@/lib/informesOperativos/tipos';
import { BarrasH, COLOR, SerieChart } from './graficos';
import { Delta, Fuente, Kpi, Semaforo, SinDatos, Tabla, td, tdNum, th, thNum } from './piezas';

type Metrica = 'horas' | 'rendimiento' | 'ot' | 'os' | 'tareas';

/**
 * Detalle individual: los números del período (tal como quedaron en el informe) y la evolución histórica de la
 * persona, que se lee de los registros actuales.
 */
export default function DetalleEmpleadoDialog({ empleado, datos, onClose }: { empleado: EmpleadoInforme | null; datos: DatosInforme; onClose: () => void }) {
    const [hist, setHist] = useState<HistorialEmpleado | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [cargando, setCargando] = useState(false);
    const [metrica, setMetrica] = useState<Metrica>('horas');
    const id = empleado?.id;

    useEffect(() => {
        if (!id) return;
        let vigente = true;
        setHist(null);
        setError(null);
        setCargando(true);
        api<HistorialEmpleado>(`/api/informes-operativos/empleado/${id}?tipo=${datos.tipo}&fecha=${datos.periodo.hasta}`)
            .then((h) => vigente && setHist(h))
            .catch((e) => vigente && setError(e.message))
            .finally(() => vigente && setCargando(false));
        return () => {
            vigente = false;
        };
    }, [id, datos.tipo, datos.periodo.hasta]);

    if (!empleado) return null;
    const e = empleado;
    const c = datos.criterios;
    return (
        <Dialog open={!!empleado} onClose={onClose} size="xl" icon={<User className="w-5 h-5" />} title={e.nombre} description={`${e.posicion || e.rol} · ${datos.periodo.etiqueta}`}>
            <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <Kpi label="Horas trabajadas" valor={e.horas} texto={fmtHoras(e.horas)} anterior={e.anterior.horas} pie={<span>{fmtHoras(e.horasEnObras)} en obras · {e.diasTrabajados} días</span>} />
                    <Kpi label="Utilización" valor={e.utilizacion} texto={fmtPct(e.utilizacion)} pie={<span>de {fmtHoras(e.horasDisponibles)} disponibles</span>} />
                    <Kpi
                        label="Rendimiento"
                        valor={e.rendimiento.valor}
                        texto={fmtPct(e.rendimiento.valor)}
                        anterior={e.anterior.rendimiento}
                        mejorSiSube
                        tono={tonoRendimiento(e.rendimiento.valor, c)}
                        pie={<span>{fmtHoras(e.rendimiento.horasMedidas)} medidas · cobertura {fmtPct(e.rendimiento.cobertura)}</span>}
                    />
                    <Kpi label="Cumplimiento de tareas" valor={e.cumplimiento.porcentaje} texto={fmtPct(e.cumplimiento.porcentaje)} tono={tonoCumplimiento(e.cumplimiento.porcentaje)} pie={<span>{e.cumplimiento.aTiempo} a tiempo de {e.cumplimiento.asignadas}</span>} />
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                    <div>
                        <h4 className="eyebrow text-slate-500 mb-2">Producción del período</h4>
                        <Tabla>
                            <tbody>
                                <Fila label="OT ejecutadas" valor={e.otEjecutadas} anterior={e.anterior.otEjecutadas} extra={e.otResponsable ? `${e.otResponsable} como responsable` : undefined} />
                                <Fila label="OS emitidas" valor={e.osEmitidas} anterior={e.anterior.osEmitidas} />
                                <Fila label="Tareas de obra completadas" valor={e.tareasCompletadas} anterior={e.anterior.tareasCompletadas} extra={e.horasEstimadasCompletadas ? `${fmtHoras(e.horasEstimadasCompletadas)} estimadas` : undefined} />
                                <tr>
                                    <td className={td}>Participación en horas de obra</td>
                                    <td className={tdNum}>{fmtPct(e.participacionHoras)}</td>
                                    <td className={td} />
                                </tr>
                                <tr>
                                    <td className={td}>Participación en la producción medida</td>
                                    <td className={tdNum}>{fmtPct(e.participacionProduccion)}</td>
                                    <td className={td} />
                                </tr>
                                <tr>
                                    <td className={td}>Extras · devolución · sin obra</td>
                                    <td className={tdNum} colSpan={2}>
                                        {fmtHoras(e.horasExtra)} · {fmtHoras(e.horasDevolucion)} · {fmtHoras(e.horasSinProyecto)}
                                    </td>
                                </tr>
                                <tr>
                                    <td className={td}>Vacaciones · licencias · faltas · llegadas tarde</td>
                                    <td className={tdNum} colSpan={2}>
                                        {e.diasVacaciones} · {e.diasLicencia} · {e.faltas} · {e.llegadasTarde}
                                    </td>
                                </tr>
                            </tbody>
                        </Tabla>
                    </div>
                    <div>
                        <h4 className="eyebrow text-slate-500 mb-2">Obras en las que participó</h4>
                        {e.obras.length ? <BarrasH datos={e.obras.map((o) => ({ nombre: o.nombre, valor: o.horas }))} max={10} /> : <SinDatos texto="Sin horas en obras" />}
                    </div>
                </div>

                <div>
                    <h4 className="eyebrow text-slate-500 mb-2">Rendimiento por tipo de trabajo (período)</h4>
                    {e.rendimiento.porEtiqueta.length ? (
                        <Tabla>
                            <thead>
                                <tr>
                                    <th className={th}>Tipo de trabajo</th>
                                    <th className={thNum}>Horas medidas</th>
                                    <th className={thNum}>Horas ganadas</th>
                                    <th className={th}>Rendimiento</th>
                                </tr>
                            </thead>
                            <tbody>
                                {e.rendimiento.porEtiqueta.map((x) => (
                                    <tr key={x.etiqueta}>
                                        <td className={td}>{x.etiqueta}</td>
                                        <td className={tdNum}>{fmtHoras(x.horasMedidas)}</td>
                                        <td className={tdNum}>{fmtHoras(x.horasGanadas)}</td>
                                        <td className={td}>{x.valor === null ? <SinDatos /> : <Semaforo tono={tonoRendimiento(x.valor, c)}>{fmtPct(x.valor)}</Semaforo>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </Tabla>
                    ) : (
                        <SinDatos texto="No registró horas en tareas completadas con horas estimadas: no se puede medir su rendimiento en este período." />
                    )}
                </div>

                <div className="border-t border-border pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <h4 className="eyebrow text-slate-500">Evolución histórica</h4>
                        <SegmentedControl<Metrica>
                            label="Indicador"
                            value={metrica}
                            onChange={setMetrica}
                            options={[
                                { value: 'horas', label: 'Horas' },
                                { value: 'rendimiento', label: 'Rendimiento' },
                                { value: 'ot', label: 'OT' },
                                { value: 'os', label: 'OS' },
                                { value: 'tareas', label: 'Tareas' },
                            ]}
                        />
                    </div>
                    {cargando && <LoadingState label="Cargando historial…" />}
                    {error && <ErrorState description={error} />}
                    {hist && (
                        <>
                            <SerieChart
                                etiquetas={hist.serie.map((s) => s.etiqueta)}
                                valores={hist.serie.map((s) => (metrica === 'horas' ? s.horas : metrica === 'rendimiento' ? s.rendimiento : metrica === 'ot' ? s.otEjecutadas : metrica === 'os' ? s.osEmitidas : s.tareasCompletadas))}
                                porcentaje={metrica === 'rendimiento'}
                                sufijo={metrica === 'horas' ? ' h' : ''}
                                color={metrica === 'rendimiento' ? COLOR.exito : COLOR.marca}
                            />
                            {hist.porEtiqueta.length > 0 && (
                                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
                                    Tipos de trabajo en el historial:{' '}
                                    {hist.porEtiqueta
                                        .slice(0, 6)
                                        .map((x) => `${x.etiqueta} ${x.valor === null ? '(sin datos suficientes)' : fmtPct(x.valor)}`)
                                        .join(' · ')}
                                </p>
                            )}
                            <Fuente>registros actuales del sistema (el historial no depende de los informes guardados)</Fuente>
                        </>
                    )}
                </div>
            </div>
        </Dialog>
    );
}

function Fila({ label, valor, anterior, extra }: { label: string; valor: number; anterior: number; extra?: string }) {
    return (
        <tr>
            <td className={td}>
                {label}
                {extra && <div className="text-xs text-slate-500">{extra}</div>}
            </td>
            <td className={tdNum}>{valor}</td>
            <td className={tdNum}>
                <Delta actual={valor} anterior={anterior} sufijo="" />
            </td>
        </tr>
    );
}
