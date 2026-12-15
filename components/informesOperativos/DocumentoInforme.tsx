'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    CLASIFICACION_OBRA_INFO,
    ESTADO_INFORME_INFO,
    fechaLarga,
    fmtHoras,
    fmtMoneda,
    fmtNum,
    fmtPct,
    tonoDesvio,
    tonoRendimiento,
    type DatosInforme,
    type EstadoInforme,
    type Tono,
} from '@/lib/informesOperativos/tipos';
import type { TextosInforme } from './ConclusionesEditor';
import { etiquetaTipo } from './InformeVista';

const PRINT_ROOT_ID = 'informe-operativo-print-root';

export interface MetaInforme {
    etiqueta: string;
    estado: EstadoInforme;
    creadoPorNombre: string | null;
    generadoPorNombre: string | null;
    generadoAt: string | null;
    validadoPorNombre: string | null;
    validadoAt: string | null;
    hashIntegridad: string | null;
}

/** Copia para imprimir o guardar como PDF (A4 vertical, presentación gerencial). Se monta en <body>. */
export function DocumentoImprimible({ datos, meta, textos }: { datos: DatosInforme; meta: MetaInforme; textos: TextosInforme }) {
    const [montado, setMontado] = useState(false);
    useEffect(() => setMontado(true), []);
    if (!montado) return null;
    return (
        <>
            <style
                dangerouslySetInnerHTML={{
                    __html: `
                @media print {
                    @page { size: A4 portrait; margin: 12mm 11mm; }
                    html, body { height: auto !important; overflow: visible !important; background: white !important; }
                    body.modal-open { position: static !important; top: auto !important; }
                    body > *:not(#${PRINT_ROOT_ID}) { display: none !important; }
                    #${PRINT_ROOT_ID} { display: block !important; color: #111827; font-size: 10.5px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                    #${PRINT_ROOT_ID} table { width: 100%; border-collapse: collapse; }
                    #${PRINT_ROOT_ID} th, #${PRINT_ROOT_ID} td { border-bottom: 1px solid #e5e7eb; padding: 3px 4px; text-align: left; vertical-align: top; }
                    #${PRINT_ROOT_ID} th { font-size: 9px; text-transform: uppercase; color: #4b5563; font-weight: 600; }
                    #${PRINT_ROOT_ID} .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
                    #${PRINT_ROOT_ID} thead { display: table-header-group; }
                    #${PRINT_ROOT_ID} tr { break-inside: avoid; }
                    #${PRINT_ROOT_ID} h2 { font-size: 13px; font-weight: 600; margin: 14px 0 6px; padding-bottom: 3px; border-bottom: 2px solid #2F74DA; break-after: avoid; }
                    #${PRINT_ROOT_ID} h3 { font-size: 11px; font-weight: 600; margin: 8px 0 4px; break-after: avoid; }
                    #${PRINT_ROOT_ID} .salto { break-before: page; }
                    #${PRINT_ROOT_ID} .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
                    #${PRINT_ROOT_ID} .kpi { border: 1px solid #e5e7eb; border-radius: 6px; padding: 6px 8px; break-inside: avoid; }
                    #${PRINT_ROOT_ID} .kpi b { display: block; font-size: 15px; font-weight: 600; }
                    #${PRINT_ROOT_ID} .kpi span { color: #6b7280; font-size: 9px; }
                    #${PRINT_ROOT_ID} .tag { display: inline-block; padding: 0 5px; border-radius: 4px; font-size: 9px; font-weight: 600; }
                    #${PRINT_ROOT_ID} .t-success { background: #d1fae5; color: #065f46; }
                    #${PRINT_ROOT_ID} .t-warning { background: #fef3c7; color: #92400e; }
                    #${PRINT_ROOT_ID} .t-danger { background: #fee2e2; color: #991b1b; }
                    #${PRINT_ROOT_ID} .t-neutral { background: #f3f4f6; color: #6b7280; }
                    #${PRINT_ROOT_ID} .t-info { background: #dbeafe; color: #1e40af; }
                    #${PRINT_ROOT_ID} .barra { height: 8px; background: #2F74DA; border-radius: 2px; }
                    #${PRINT_ROOT_ID} .texto { white-space: pre-line; line-height: 1.45; }
                    #${PRINT_ROOT_ID} .gris { color: #6b7280; }
                    #${PRINT_ROOT_ID} .dos { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
                }
            `,
                }}
            />
            {createPortal(
                <div id={PRINT_ROOT_ID} className="hidden">
                    <Documento datos={datos} meta={meta} textos={textos} />
                </div>,
                document.body
            )}
        </>
    );
}

const Tag = ({ tono, children }: { tono: Tono | 'info'; children: React.ReactNode }) => <span className={`tag t-${tono}`}>{children}</span>;
const pctOSd = (v: number | null) => (v === null ? 'Sin datos' : fmtPct(v));

function Documento({ datos: d, meta, textos }: { datos: DatosInforme; meta: MetaInforme; textos: TextosInforme }) {
    const p = d.produccion;
    const maxHoras = Math.max(1, ...p.serie.map((s) => s.horasTotales));
    const titulo = d.tipo === 'semanal' ? 'Informe operativo semanal' : 'Informe operativo mensual';
    const inconvenientes = d.obras.filter((o) => o.clasificacion === 'con_inconvenientes');
    return (
        <div>
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: '1px solid #d1d5db', paddingBottom: 8 }}>
                <div>
                    <div className="gris" style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 0.5 }}>HDB Servicios Eléctricos · Indicadores</div>
                    <div style={{ fontSize: 18, fontWeight: 600 }}>{titulo}</div>
                    <div style={{ fontSize: 12 }}>
                        {meta.etiqueta} · {fechaLarga(d.periodo.desde)} al {fechaLarga(d.periodo.hasta)} · {d.periodo.diasHabiles} días hábiles
                    </div>
                </div>
                <div style={{ textAlign: 'right', fontSize: 9 }} className="gris">
                    <div>
                        Estado: <b style={{ color: '#111827' }}>{ESTADO_INFORME_INFO[meta.estado].label}</b>
                    </div>
                    {meta.generadoPorNombre && <div>Generado por {meta.generadoPorNombre} {meta.generadoAt ? `el ${new Date(meta.generadoAt).toLocaleDateString('es-AR')}` : ''}</div>}
                    {meta.validadoPorNombre && <div>Validado por {meta.validadoPorNombre} {meta.validadoAt ? `el ${new Date(meta.validadoAt).toLocaleDateString('es-AR')}` : ''}</div>}
                    <div>Datos calculados el {new Date(d.calculadoEn).toLocaleString('es-AR')}</div>
                    {meta.hashIntegridad && <div>Sello: {meta.hashIntegridad.slice(0, 16)}…</div>}
                </div>
            </header>

            <h2>1. Resumen ejecutivo</h2>
            {textos.resumenEjecutivo ? <p className="texto">{textos.resumenEjecutivo}</p> : <p className="gris">Sin resumen ejecutivo.</p>}
            <div className="kpis" style={{ marginTop: 8 }}>
                <Kpi label="Horas registradas" valor={fmtHoras(p.horasTotales)} pie={`anterior ${fmtHoras(p.anterior.horasTotales)}`} />
                <Kpi label="Obras con actividad" valor={`${p.obrasConActividad} de ${p.obrasActivas}`} pie={`anterior ${p.anterior.obrasConActividad}`} />
                <Kpi label="OT ejecutadas · OS emitidas" valor={`${p.otEjecutadas} · ${p.osEmitidas}`} pie={`anterior ${p.anterior.otEjecutadas} · ${p.anterior.osEmitidas}`} />
                <Kpi label="Tareas de obra completadas" valor={`${p.tareasCompletadas}`} pie={`anterior ${p.anterior.tareasCompletadas}`} />
                <Kpi label="Obras iniciadas · finalizadas" valor={`${p.obrasIniciadas} · ${p.obrasFinalizadas}`} pie={`${p.obrasContinuan} continúan`} />
                <Kpi label="Personal activo" valor={`${d.personal.activosEnPeriodo} de ${d.personal.totalDisponible}`} pie={`${d.personal.sinAsignacion} sin asignación`} />
                <Kpi label="Utilización del personal" valor={pctOSd(d.personal.utilizacion)} pie="horas en obras / disponibles" />
                <Kpi label="Rendimiento" valor={pctOSd(d.productividad.rendimiento)} pie={`cobertura ${pctOSd(d.productividad.cobertura)}`} />
            </div>

            <h2>2. Producción</h2>
            <div className="dos">
                <div>
                    <h3>Evolución de horas registradas</h3>
                    <table>
                        <tbody>
                            {p.serie.map((s) => (
                                <tr key={s.desde}>
                                    <td style={{ width: '38%' }}>{s.etiqueta.split(' · ')[0]}</td>
                                    <td>
                                        <div className="barra" style={{ width: `${(s.horasTotales / maxHoras) * 100}%`, opacity: s.desde === d.periodo.desde ? 1 : 0.55 }} />
                                    </td>
                                    <td className="num" style={{ width: 60 }}>{fmtHoras(s.horasTotales)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <div>
                    <h3>Por cliente</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Cliente</th>
                                <th className="num">Obras</th>
                                <th className="num">Horas</th>
                                <th className="num">OT</th>
                                <th className="num">OS</th>
                            </tr>
                        </thead>
                        <tbody>
                            {p.porCliente.slice(0, 12).map((c) => (
                                <tr key={c.cliente}>
                                    <td>{c.cliente}</td>
                                    <td className="num">{c.obras}</td>
                                    <td className="num">{fmtHoras(c.horas)}</td>
                                    <td className="num">{c.otEjecutadas}</td>
                                    <td className="num">{c.osEmitidas}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <h2>3. Obras y estado de avance</h2>
            <p className="gris">
                {d.obras.length} obras · {inconvenientes.length} con inconvenientes · {d.obras.filter((o) => o.clasificacion === 'proxima_a_finalizar').length} próximas a finalizar ·{' '}
                {d.obras.filter((o) => o.clasificacion === 'sin_actividad').length} sin actividad
            </p>
            <table>
                <thead>
                    <tr>
                        <th>Obra</th>
                        <th>Cliente</th>
                        <th>Situación</th>
                        <th>Responsable</th>
                        <th className="num">Pers.</th>
                        <th className="num">Horas</th>
                        <th className="num">Consumo</th>
                        <th className="num">Avance</th>
                    </tr>
                </thead>
                <tbody>
                    {[...d.obras]
                        .sort((a, b) => CLASIFICACION_OBRA_INFO[a.clasificacion].orden - CLASIFICACION_OBRA_INFO[b.clasificacion].orden || b.horas - a.horas)
                        .map((o) => (
                            <tr key={o.id}>
                                <td>
                                    {o.codigo ? `${o.codigo} · ` : ''}
                                    {o.nombre}
                                    {o.motivos.length > 0 && <div className="gris">{o.motivos.join(' · ')}</div>}
                                </td>
                                <td>{o.cliente}</td>
                                <td>
                                    <Tag tono={CLASIFICACION_OBRA_INFO[o.clasificacion].tone === 'info' ? 'info' : (CLASIFICACION_OBRA_INFO[o.clasificacion].tone as Tono)}>{CLASIFICACION_OBRA_INFO[o.clasificacion].label}</Tag>
                                </td>
                                <td>{o.responsable || '—'}</td>
                                <td className="num">{o.personal.length}</td>
                                <td className="num">{fmtHoras(o.horas)}</td>
                                <td className="num">{o.consumo === null ? 'Sin estimar' : fmtPct(o.consumo)}</td>
                                <td className="num">{o.avance.actual === null ? 'Sin tareas' : `${fmtPct(o.avance.anterior)} → ${fmtPct(o.avance.actual)}`}</td>
                            </tr>
                        ))}
                </tbody>
            </table>

            <h2 className="salto">4. Personal y desempeño</h2>
            <p className="gris">
                Disponible {d.personal.totalDisponible} · activo {d.personal.activosEnPeriodo} · asignado {d.personal.asignadosAObras} · sin asignación {d.personal.sinAsignacion} · horas disponibles{' '}
                {fmtHoras(d.personal.horasDisponibles)} · utilización {pctOSd(d.personal.utilizacion)}. Rendimiento = horas estimadas de tareas completadas ÷ horas reales en ellas (mínimo{' '}
                {d.criterios.horasMinimasRendimiento} h medidas). No es un ranking.
            </p>
            <table>
                <thead>
                    <tr>
                        <th>Persona</th>
                        <th className="num">Horas</th>
                        <th className="num">En obras</th>
                        <th className="num">Util.</th>
                        <th className="num">Obras</th>
                        <th className="num">OT</th>
                        <th className="num">OS</th>
                        <th className="num">Tareas</th>
                        <th>Rendimiento</th>
                        <th>Cumplimiento</th>
                        <th className="num">Ant.</th>
                    </tr>
                </thead>
                <tbody>
                    {[...d.personal.empleados]
                        .sort((a, b) => a.nombre.localeCompare(b.nombre))
                        .map((e) => (
                            <tr key={e.id}>
                                <td>{e.nombre}</td>
                                <td className="num">{fmtNum(e.horas)}</td>
                                <td className="num">{fmtNum(e.horasEnObras)}</td>
                                <td className="num">{e.utilizacion === null ? '—' : fmtPct(e.utilizacion)}</td>
                                <td className="num">{e.obras.length}</td>
                                <td className="num">{e.otEjecutadas}</td>
                                <td className="num">{e.osEmitidas}</td>
                                <td className="num">{e.tareasCompletadas}</td>
                                <td>{e.rendimiento.valor === null ? <Tag tono="neutral">Insuficiente</Tag> : <Tag tono={tonoRendimiento(e.rendimiento.valor, d.criterios)}>{fmtPct(e.rendimiento.valor)}</Tag>}</td>
                                <td>{e.cumplimiento.porcentaje === null ? <span className="gris">Sin datos</span> : fmtPct(e.cumplimiento.porcentaje)}</td>
                                <td className="num gris">{fmtNum(e.anterior.horas)} h</td>
                            </tr>
                        ))}
                </tbody>
            </table>
            {d.productividad.porEtiqueta.length > 0 && (
                <>
                    <h3>Rendimiento por tipo de trabajo</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Tipo</th>
                                <th className="num">Tareas</th>
                                <th className="num">Estimadas</th>
                                <th className="num">Reales</th>
                                <th>Rendimiento</th>
                            </tr>
                        </thead>
                        <tbody>
                            {d.productividad.porEtiqueta.map((x) => (
                                <tr key={x.etiqueta}>
                                    <td>{x.etiqueta}</td>
                                    <td className="num">{x.tareas}</td>
                                    <td className="num">{fmtHoras(x.horasEstimadas)}</td>
                                    <td className="num">{fmtHoras(x.horasReales)}</td>
                                    <td>{x.valor === null ? <Tag tono="neutral">Insuficiente</Tag> : <Tag tono={tonoRendimiento(x.valor, d.criterios)}>{fmtPct(x.valor)}</Tag>}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </>
            )}

            {d.obrasCerradas.length > 0 && (
                <>
                    <h2>5. Obras cerradas</h2>
                    <table>
                        <thead>
                            <tr>
                                <th>Obra</th>
                                <th>Inicio → fin</th>
                                <th className="num">Días</th>
                                <th>Plazo</th>
                                <th className="num">Horas est./real</th>
                                <th>Desv. horas</th>
                                <th>Desv. mat.</th>
                                <th>Desv. costo</th>
                            </tr>
                        </thead>
                        <tbody>
                            {d.obrasCerradas.map((o) => (
                                <tr key={o.id}>
                                    <td>
                                        {o.codigo || o.nombre}
                                        <div className="gris">{o.cliente} · {o.responsable || 'Sin responsable'}</div>
                                    </td>
                                    <td>
                                        {fechaLarga(o.inicioReal)} → {fechaLarga(o.fechaFin)}
                                    </td>
                                    <td className="num">{o.duracionDias ?? '—'}</td>
                                    <td>{o.diasDesvioPlazo === null ? <span className="gris">Sin fecha</span> : o.diasDesvioPlazo <= 0 ? <Tag tono="success">En plazo</Tag> : <Tag tono={o.diasDesvioPlazo > 7 ? 'danger' : 'warning'}>{o.diasDesvioPlazo} d tarde</Tag>}</td>
                                    <td className="num">
                                        {o.horasEstimadas ?? '—'} / {fmtNum(o.horasReales)}
                                    </td>
                                    <td>{o.desvioHorasPct === null ? <span className="gris">—</span> : <Tag tono={tonoDesvio(o.desvioHorasPct, d.criterios)}>{fmtPct(o.desvioHorasPct)}</Tag>}</td>
                                    <td>{o.materiales.desvioPct === null ? <span className="gris">—</span> : <Tag tono={tonoDesvio(o.materiales.desvioPct, d.criterios)}>{fmtPct(o.materiales.desvioPct)}</Tag>}</td>
                                    <td>
                                        {o.costos.desvioPct === null ? <span className="gris">Sin presup.</span> : <Tag tono={tonoDesvio(o.costos.desvioPct, d.criterios)}>{fmtPct(o.costos.desvioPct)}</Tag>}
                                        {o.costos.real !== null && <div className="gris">{fmtMoneda(o.costos.real)}</div>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </>
            )}

            <h2>{d.obrasCerradas.length ? '6' : '5'}. Proyección ({fechaLarga(d.proyeccion.desde)} al {fechaLarga(d.proyeccion.hasta)})</h2>
            <div className="dos">
                <div>
                    <h3>Datos confirmados</h3>
                    <p>
                        {d.proyeccion.confirmados.obrasContinuan.length} obras continúan · {d.proyeccion.confirmados.tareasPendientes} tareas pendientes ({fmtHoras(d.proyeccion.confirmados.horasPendientes)}) ·{' '}
                        {d.proyeccion.confirmados.otAbiertas.length} OT abiertas · {fmtHoras(d.proyeccion.confirmados.horasPlanificadas)} agendadas
                    </p>
                    <p>A comenzar: {d.proyeccion.confirmados.obrasAComenzar.map((o) => o.codigo || o.nombre).join(', ') || 'ninguna'}</p>
                    <p>A finalizar: {d.proyeccion.confirmados.obrasAFinalizar.map((o) => o.codigo || o.nombre).join(', ') || 'ninguna'}</p>
                </div>
                <div>
                    <h3>Estimaciones</h3>
                    <p>
                        Horas requeridas: {d.proyeccion.estimaciones.horasRequeridas === null ? 'sin datos' : fmtHoras(d.proyeccion.estimaciones.horasRequeridas)} · personas por día:{' '}
                        {fmtNum(d.proyeccion.estimaciones.personasRequeridas)} · capacidad: {fmtHoras(d.proyeccion.estimaciones.capacidadHoras)} ({d.proyeccion.estimaciones.personasDisponibles} personas)
                    </p>
                    <h3>Alertas</h3>
                    {d.proyeccion.alertas.length ? (
                        <ul style={{ paddingLeft: 14, margin: 0 }}>
                            {d.proyeccion.alertas.map((a, i) => (
                                <li key={i}>{a.mensaje}</li>
                            ))}
                        </ul>
                    ) : (
                        <p className="gris">Sin alertas.</p>
                    )}
                </div>
            </div>

            <h2>Conclusiones</h2>
            {textos.conclusiones ? <p className="texto">{textos.conclusiones}</p> : <p className="gris">Sin conclusiones.</p>}
            <h3>Puntos de atención para el próximo período</h3>
            {textos.puntosAtencion ? <p className="texto">{textos.puntosAtencion}</p> : <p className="gris">Sin cargar.</p>}
            {textos.observaciones && (
                <>
                    <h3>Observaciones del responsable</h3>
                    <p className="texto">{textos.observaciones}</p>
                </>
            )}

            <footer className="gris" style={{ marginTop: 14, borderTop: '1px solid #e5e7eb', paddingTop: 6, fontSize: 8.5 }}>
                <div>Notas sobre los datos: {d.avisos.map((a) => a.mensaje).join(' ')}</div>
                <div>
                    Criterios: jornada {d.criterios.jornadaHoras} h · rendimiento verde ≥ {fmtPct(d.criterios.rendimientoBueno)}, rojo &lt; {fmtPct(d.criterios.rendimientoBajo)} · desvío amarillo ≥ {fmtPct(d.criterios.desvioAtencion)}, rojo ≥{' '}
                    {fmtPct(d.criterios.desvioCritico)}. {textos.conclusionesConIa ? 'Conclusiones redactadas con asistencia de IA sobre los datos del informe y revisadas por el responsable.' : ''}
                </div>
                <div>Tipos de proyecto incluidos: {d.produccion.porTipoProyecto.map((t) => etiquetaTipo(t.tipo)).join(', ') || '—'}.</div>
            </footer>
        </div>
    );
}

function Kpi({ label, valor, pie }: { label: string; valor: string; pie?: string }) {
    return (
        <div className="kpi">
            <span>{label}</span>
            <b>{valor}</b>
            {pie && <span>{pie}</span>}
        </div>
    );
}
