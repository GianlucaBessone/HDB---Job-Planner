'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, ChevronDown, ChevronRight, Search } from 'lucide-react';
import { Badge, Button, EmptyState, Input, Panel, SegmentedControl, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import {
    CLASIFICACION_OBRA_INFO,
    fechaLarga,
    fmtHoras,
    fmtMoneda,
    fmtNum,
    fmtPct,
    tonoCumplimiento,
    tonoDesvio,
    tonoRendimiento,
    type ClasificacionObra,
    type DatosInforme,
    type EmpleadoInforme,
    type ObraInforme,
} from '@/lib/informesOperativos/tipos';
import { BarrasH, COLOR, PrevistoRealChart, SerieChart, colorTono } from './graficos';
import { Delta, Fuente, Kpi, Rotulo, Semaforo, SinDatos, Tabla, td, tdNum, th, thNum } from './piezas';
import DetalleEmpleadoDialog from './DetalleEmpleadoDialog';
import DrillDownHorasDialog from './DrillDownHorasDialog';

export type SeccionInforme = 'resumen' | 'produccion' | 'obras' | 'personal' | 'desempeno' | 'cerradas' | 'proyeccion';

export const SECCIONES: { id: SeccionInforme; label: string }[] = [
    { id: 'resumen', label: 'Resumen' },
    { id: 'produccion', label: 'Producción' },
    { id: 'obras', label: 'Obras' },
    { id: 'personal', label: 'Personal' },
    { id: 'desempeno', label: 'Desempeño' },
    { id: 'cerradas', label: 'Obras cerradas' },
    { id: 'proyeccion', label: 'Proyección' },
];

const nombrePeriodo = (d: DatosInforme) => (d.tipo === 'semanal' ? 'semana' : 'mes');

/**
 * Vista de un informe operativo (datos guardados o vista previa). Cada sección marca qué es dato del sistema,
 * qué es consolidado y qué es estimación. `onVerPeriodo` permite navegar desde la serie a otro período.
 */
export default function InformeVista({
    datos,
    seccion,
    onSeccion,
    onVerPeriodo,
    conclusiones,
}: {
    datos: DatosInforme;
    seccion: SeccionInforme;
    onSeccion: (s: SeccionInforme) => void;
    onVerPeriodo?: (desde: string) => void;
    /** Bloque de observaciones y conclusiones para el resumen (lo arma la página). */
    conclusiones?: React.ReactNode;
}) {
    const [drill, setDrill] = useState(false);
    const [empleado, setEmpleado] = useState<EmpleadoInforme | null>(null);
    const [filtroCliente, setFiltroCliente] = useState('');

    const verCliente = (cliente: string) => {
        setFiltroCliente(cliente);
        onSeccion('obras');
    };

    return (
        <div className="space-y-4">
            {seccion === 'resumen' && <Resumen d={datos} onHoras={() => setDrill(true)} onSeccion={onSeccion} conclusiones={conclusiones} />}
            {seccion === 'produccion' && <Produccion d={datos} onHoras={() => setDrill(true)} onVerPeriodo={onVerPeriodo} onCliente={verCliente} />}
            {seccion === 'obras' && <Obras d={datos} cliente={filtroCliente} onCliente={setFiltroCliente} onEmpleado={(id) => setEmpleado(datos.personal.empleados.find((e) => e.id === id) ?? null)} />}
            {seccion === 'personal' && <PersonalSeccion d={datos} onEmpleado={setEmpleado} onHoras={() => setDrill(true)} />}
            {seccion === 'desempeno' && <Desempeno d={datos} onEmpleado={setEmpleado} />}
            {seccion === 'cerradas' && <Cerradas d={datos} />}
            {seccion === 'proyeccion' && <ProyeccionSeccion d={datos} />}

            <DrillDownHorasDialog open={drill} onClose={() => setDrill(false)} datos={datos} onEmpleado={(id) => { setDrill(false); setEmpleado(datos.personal.empleados.find((e) => e.id === id) ?? null); }} />
            <DetalleEmpleadoDialog empleado={empleado} datos={datos} onClose={() => setEmpleado(null)} />
        </div>
    );
}

// ── Resumen ──────────────────────────────────────────────────────────────────────────────────────────────────────

function Resumen({ d, onHoras, onSeccion, conclusiones }: { d: DatosInforme; onHoras: () => void; onSeccion: (s: SeccionInforme) => void; conclusiones?: React.ReactNode }) {
    const p = d.produccion;
    const a = p.anterior;
    const inconvenientes = d.obras.filter((o) => o.clasificacion === 'con_inconvenientes');
    const per = nombrePeriodo(d);
    return (
        <>
            <section>
                <Rotulo tipo="consolidado">¿Cuánto trabajamos?</Rotulo>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <Kpi label="Horas registradas" valor={p.horasTotales} texto={fmtHoras(p.horasTotales)} anterior={a.horasTotales} fuente="registro de horas (sin ausencias)" onClick={onHoras} pie={<span>{fmtHoras(p.horasEnObras)} en obras</span>} />
                    <Kpi label="Obras con actividad" valor={p.obrasConActividad} anterior={a.obrasConActividad} fuente="horas, OS, OT, tareas, materiales y bitácora" onClick={() => onSeccion('obras')} pie={<span>de {p.obrasActivas} activas</span>} />
                    <Kpi label="OT ejecutadas" valor={p.otEjecutadas} anterior={a.otEjecutadas} mejorSiSube fuente="órdenes de trabajo cerradas o con ciclo firmado" onClick={() => onSeccion('produccion')} pie={<span>{p.otAbiertasAlCierre} abiertas al cierre</span>} />
                    <Kpi label="OS emitidas" valor={p.osEmitidas} anterior={a.osEmitidas} mejorSiSube fuente="órdenes de servicio no canceladas" onClick={() => onSeccion('produccion')} />
                    <Kpi label="Tareas de obra completadas" valor={p.tareasCompletadas} anterior={a.tareasCompletadas} mejorSiSube fuente="tareas de proyecto marcadas como completadas" />
                    <Kpi label="Obras iniciadas / finalizadas" valor={p.obrasIniciadas} texto={`${p.obrasIniciadas} / ${p.obrasFinalizadas}`} fuente="primera hora registrada / proyectos finalizados" pie={<span>{p.obrasContinuan} continúan en ejecución</span>} />
                    <Kpi
                        label="Utilización del personal"
                        valor={d.personal.utilizacion}
                        texto={fmtPct(d.personal.utilizacion)}
                        tono={d.personal.utilizacion === null ? 'neutral' : d.personal.utilizacion >= 0.75 ? 'success' : d.personal.utilizacion >= 0.5 ? 'warning' : 'danger'}
                        fuente="horas en obras / horas disponibles (días hábiles sin vacaciones ni licencias)"
                        onClick={() => onSeccion('personal')}
                        pie={<span>{d.personal.activosEnPeriodo} de {d.personal.totalDisponible} personas activas</span>}
                    />
                    <Kpi
                        label="Rendimiento"
                        valor={d.productividad.rendimiento}
                        texto={fmtPct(d.productividad.rendimiento)}
                        anterior={d.productividad.rendimientoAnterior}
                        mejorSiSube
                        tono={tonoRendimiento(d.productividad.rendimiento, d.criterios)}
                        fuente="horas estimadas de las tareas completadas / horas reales registradas en ellas"
                        onClick={() => onSeccion('desempeno')}
                        pie={<span>cobertura {fmtPct(d.productividad.cobertura)}</span>}
                    />
                </div>
            </section>

            <div className="grid lg:grid-cols-2 gap-4">
                <Panel title="Puntos de atención" description="Detectados en los datos del período y la proyección">
                    <Rotulo tipo="alertas">Alertas</Rotulo>
                    <ul className="space-y-2 text-sm">
                        {inconvenientes.length > 0 && (
                            <li className="flex gap-2">
                                <AlertTriangle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                                <button type="button" className="text-left hover:underline" onClick={() => onSeccion('obras')}>
                                    {inconvenientes.length} obra{inconvenientes.length > 1 ? 's' : ''} con inconvenientes: {inconvenientes.slice(0, 4).map((o) => o.codigo || o.nombre).join(', ')}
                                    {inconvenientes.length > 4 ? '…' : ''}
                                </button>
                            </li>
                        )}
                        {d.obrasCerradas.filter((o) => tonoDesvio(o.desvioHorasPct, d.criterios) === 'danger').map((o) => (
                            <li key={o.id} className="flex gap-2">
                                <AlertTriangle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                                <span>
                                    {o.codigo || o.nombre} cerró con {fmtPct(o.desvioHorasPct)} de desvío de horas
                                </span>
                            </li>
                        ))}
                        {d.proyeccion.alertas.slice(0, 6).map((al, i) => (
                            <li key={i} className="flex gap-2">
                                <AlertTriangle className={cn('w-4 h-4 shrink-0 mt-0.5', al.tono === 'danger' ? 'text-danger-600' : 'text-warning-600')} aria-hidden="true" />
                                <button type="button" className="text-left hover:underline" onClick={() => onSeccion('proyeccion')}>
                                    {al.mensaje}
                                </button>
                            </li>
                        ))}
                        {!inconvenientes.length && !d.proyeccion.alertas.length && <li className="text-slate-500">Sin alertas en los datos del período.</li>}
                    </ul>
                </Panel>
                <Panel title="Calidad de los datos" description="Qué tan completos son los registros que alimentan el informe">
                    <ul className="space-y-2 text-sm">
                        {d.avisos.map((a, i) => (
                            <li key={i} className="flex gap-2">
                                <span className={cn('mt-1.5 w-1.5 h-1.5 rounded-full shrink-0', a.nivel === 'atencion' ? 'bg-warning-500' : 'bg-slate-400')} aria-hidden="true" />
                                <span className="text-slate-700 dark:text-slate-300">{a.mensaje}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="text-xs text-slate-500 mt-3">
                        Calculado el {new Date(d.calculadoEn).toLocaleString('es-AR')} · {d.periodo.diasHabiles} días hábiles · comparado con {d.anterior.etiqueta}
                    </p>
                </Panel>
            </div>

            {d.tipo === 'mensual' && (
                <Panel title="Informes semanales del mes" description="Conclusiones tal como se guardaron en cada semana. Los números del mes se recalculan desde los registros originales, no se suman.">
                    {d.semanas.length ? (
                        <ul className="divide-y divide-border">
                            {d.semanas.map((s) => (
                                <li key={s.id} className="py-2">
                                    <div className="flex items-center gap-2">
                                        <a href={`/informes-operativos/${s.id}`} className="font-medium text-sm hover:underline">{s.etiqueta}</a>
                                        <Badge tone={s.estado === 'validado' ? 'success' : s.estado === 'generado' ? 'info' : 'neutral'}>{s.estado === 'validado' ? 'Validado' : s.estado === 'generado' ? 'Generado' : 'Borrador'}</Badge>
                                    </div>
                                    {s.resumenEjecutivo ? <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-line line-clamp-3">{s.resumenEjecutivo}</p> : <p className="text-xs text-slate-400 mt-1">Sin resumen ejecutivo</p>}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-slate-500">No hay informes semanales de este mes.</p>
                    )}
                </Panel>
            )}

            {conclusiones}
            <p className="text-xs text-slate-500">Hacé clic en un indicador para ver el detalle de la {per}.</p>
        </>
    );
}

// ── Producción ───────────────────────────────────────────────────────────────────────────────────────────────────

type MetricaSerie = 'horas' | 'obras' | 'ot' | 'os' | 'tareas' | 'rendimiento';

function Produccion({ d, onHoras, onVerPeriodo, onCliente }: { d: DatosInforme; onHoras: () => void; onVerPeriodo?: (desde: string) => void; onCliente: (c: string) => void }) {
    const [metrica, setMetrica] = useState<MetricaSerie>('horas');
    const p = d.produccion;
    const serie = p.serie;
    const valores = useMemo(
        () =>
            serie.map((s) =>
                metrica === 'horas' ? s.horasTotales : metrica === 'obras' ? s.obrasConActividad : metrica === 'ot' ? s.otEjecutadas : metrica === 'os' ? s.osEmitidas : metrica === 'tareas' ? s.tareasCompletadas : s.rendimiento
            ),
        [serie, metrica]
    );
    const filas: { label: string; act: number; ant: number; horas?: boolean; mejor?: boolean | null }[] = [
        { label: 'Obras activas', act: p.obrasActivas, ant: p.anterior.obrasActivas },
        { label: 'Obras con actividad', act: p.obrasConActividad, ant: p.anterior.obrasConActividad },
        { label: 'Obras iniciadas', act: p.obrasIniciadas, ant: p.anterior.obrasIniciadas },
        { label: 'Obras finalizadas', act: p.obrasFinalizadas, ant: p.anterior.obrasFinalizadas, mejor: true },
        { label: 'OT ejecutadas', act: p.otEjecutadas, ant: p.anterior.otEjecutadas, mejor: true },
        { label: 'OS emitidas', act: p.osEmitidas, ant: p.anterior.osEmitidas, mejor: true },
        { label: 'Tareas de obra completadas', act: p.tareasCompletadas, ant: p.anterior.tareasCompletadas, mejor: true },
        { label: 'Horas registradas', act: p.horasTotales, ant: p.anterior.horasTotales, horas: true },
        { label: 'Horas en obras', act: p.horasEnObras, ant: p.anterior.horasEnObras, horas: true },
    ];
    return (
        <>
            <Panel
                title={`Evolución por ${nombrePeriodo(d)}`}
                description="Calculada desde los registros originales de cada período. Clic en una barra para abrir ese período."
                actions={
                    <SegmentedControl<MetricaSerie>
                        label="Indicador"
                        value={metrica}
                        onChange={setMetrica}
                        options={[
                            { value: 'horas', label: 'Horas' },
                            { value: 'obras', label: 'Obras' },
                            { value: 'ot', label: 'OT' },
                            { value: 'os', label: 'OS' },
                            { value: 'tareas', label: 'Tareas' },
                            { value: 'rendimiento', label: 'Rendimiento' },
                        ]}
                    />
                }
            >
                <SerieChart
                    etiquetas={serie.map((s) => s.etiqueta)}
                    valores={valores}
                    porcentaje={metrica === 'rendimiento'}
                    sufijo={metrica === 'horas' ? ' h' : ''}
                    color={metrica === 'rendimiento' ? COLOR.exito : COLOR.marca}
                    onSelect={onVerPeriodo ? (i) => serie[i] && serie[i].desde !== d.periodo.desde && onVerPeriodo(serie[i].desde) : undefined}
                />
            </Panel>

            <div className="grid lg:grid-cols-2 gap-4">
                <Panel title={`Comparación con ${d.anterior.etiqueta}`}>
                    <Rotulo tipo="datos">Conteos del período</Rotulo>
                    <Tabla>
                        <thead>
                            <tr>
                                <th className={th}>Indicador</th>
                                <th className={thNum}>Anterior</th>
                                <th className={thNum}>Actual</th>
                                <th className={thNum}>Variación</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filas.map((f) => (
                                <tr key={f.label}>
                                    <td className={td}>{f.label}</td>
                                    <td className={tdNum}>{f.horas ? fmtHoras(f.ant) : fmtNum(f.ant)}</td>
                                    <td className={cn(tdNum, 'font-medium')}>{f.horas ? fmtHoras(f.act) : fmtNum(f.act)}</td>
                                    <td className={tdNum}>
                                        <Delta actual={f.act} anterior={f.ant} mejorSiSube={f.mejor ?? null} sufijo="" />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </Tabla>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <span>Extras: {fmtHoras(p.horasExtra)}</span>·<span>Devolución: {fmtHoras(p.horasDevolucion)}</span>·<span>Sin obra: {fmtHoras(p.horasSinProyecto)}</span>
                    </div>
                    <Button variant="ghost" size="sm" className="mt-2" onClick={onHoras}>
                        Ver horas por persona, obra y OT
                    </Button>
                </Panel>

                <Panel title="Horas por tipo de proyecto" description="Obra, servicio puntual, contrato de mantenimiento o interno">
                    <BarrasH datos={p.porTipoProyecto.map((t) => ({ nombre: `${etiquetaTipo(t.tipo)} (${t.obras})`, valor: t.horas }))} />
                    {!p.porTipoProyecto.length && <SinDatos texto="Sin horas en proyectos en el período" />}
                    <Fuente>registro de horas por tipo de proyecto</Fuente>
                </Panel>
            </div>

            <Panel title="Producción por cliente" description="Clic en un cliente para ver sus obras">
                {p.porCliente.length ? (
                    <Tabla>
                        <thead>
                            <tr>
                                <th className={th}>Cliente</th>
                                <th className={thNum}>Obras</th>
                                <th className={thNum}>Con actividad</th>
                                <th className={thNum}>Horas</th>
                                <th className={thNum}>OT</th>
                                <th className={thNum}>OS</th>
                                <th className={thNum}>Tareas</th>
                            </tr>
                        </thead>
                        <tbody>
                            {p.porCliente.map((c) => (
                                <tr key={c.clienteId ?? c.cliente} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer" onClick={() => onCliente(c.cliente)}>
                                    <td className={cn(td, 'font-medium')}>{c.cliente}</td>
                                    <td className={tdNum}>{c.obras}</td>
                                    <td className={tdNum}>{c.obrasConActividad}</td>
                                    <td className={tdNum}>{fmtHoras(c.horas)}</td>
                                    <td className={tdNum}>{c.otEjecutadas}</td>
                                    <td className={tdNum}>{c.osEmitidas}</td>
                                    <td className={tdNum}>{c.tareasCompletadas}</td>
                                </tr>
                            ))}
                        </tbody>
                    </Tabla>
                ) : (
                    <SinDatos texto="Sin obras en el período" />
                )}
            </Panel>
        </>
    );
}

export const etiquetaTipo = (t: string) => ({ obra: 'Obra', servicio: 'Servicio puntual', contrato: 'Contrato', interno: 'Interno' })[t] ?? t;

// ── Obras ────────────────────────────────────────────────────────────────────────────────────────────────────────

function Obras({ d, cliente, onCliente, onEmpleado }: { d: DatosInforme; cliente: string; onCliente: (c: string) => void; onEmpleado: (id: string) => void }) {
    const [filtro, setFiltro] = useState<ClasificacionObra | ''>('');
    const [q, setQ] = useState('');
    const [abierta, setAbierta] = useState<string | null>(null);
    const clientes = useMemo(() => Array.from(new Set(d.obras.map((o) => o.cliente))).sort(), [d.obras]);
    const cuenta = (c: ClasificacionObra) => d.obras.filter((o) => o.clasificacion === c).length;
    const lista = d.obras
        .filter((o) => !filtro || o.clasificacion === filtro)
        .filter((o) => !cliente || o.cliente === cliente)
        .filter((o) => !q || `${o.codigo} ${o.nombre} ${o.cliente} ${o.responsable}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => CLASIFICACION_OBRA_INFO[a.clasificacion].orden - CLASIFICACION_OBRA_INFO[b.clasificacion].orden || b.horas - a.horas);

    return (
        <>
            <div className="flex flex-wrap gap-2">
                <FiltroChip activo={!filtro} onClick={() => setFiltro('')}>
                    Todas ({d.obras.length})
                </FiltroChip>
                {(Object.keys(CLASIFICACION_OBRA_INFO) as ClasificacionObra[])
                    .sort((a, b) => CLASIFICACION_OBRA_INFO[a].orden - CLASIFICACION_OBRA_INFO[b].orden)
                    .map((c) => (
                        <FiltroChip key={c} activo={filtro === c} onClick={() => setFiltro(filtro === c ? '' : c)} tono={CLASIFICACION_OBRA_INFO[c].tone}>
                            {CLASIFICACION_OBRA_INFO[c].label} ({cuenta(c)})
                        </FiltroChip>
                    ))}
            </div>
            <div className="grid sm:grid-cols-[1fr_260px] gap-2">
                <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <Input aria-label="Buscar obra" placeholder="Buscar por código, obra, cliente o responsable…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
                </div>
                <Select aria-label="Cliente" value={cliente} onChange={(e) => onCliente(e.target.value)}>
                    <option value="">Todos los clientes</option>
                    {clientes.map((c) => (
                        <option key={c} value={c}>
                            {c}
                        </option>
                    ))}
                </Select>
            </div>

            <Panel padded={false} title={`${lista.length} obra${lista.length === 1 ? '' : 's'}`} description="La situación se calcula con alertas de plazo y horas, bloqueantes de la bitácora, demoras del cliente y cierres incompletos. Una obra sin actividad no se considera demorada por eso solo.">
                {lista.length === 0 ? (
                    <EmptyState title="Sin obras con estos filtros" action={<Button variant="secondary" size="sm" onClick={() => { setFiltro(''); setQ(''); onCliente(''); }}>Limpiar filtros</Button>} />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr>
                                    <th className={cn(th, 'pl-4 w-8')} aria-label="Expandir" />
                                    <th className={th}>Obra</th>
                                    <th className={th}>Situación</th>
                                    <th className={th}>Responsable</th>
                                    <th className={thNum}>Personas</th>
                                    <th className={thNum}>Horas</th>
                                    <th className={thNum}>Consumo</th>
                                    <th className={cn(thNum, 'pr-4')}>Avance</th>
                                </tr>
                            </thead>
                            <tbody>
                                {lista.map((o) => (
                                    <React.Fragment key={o.id}>
                                        <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer" onClick={() => setAbierta(abierta === o.id ? null : o.id)}>
                                            <td className={cn(td, 'pl-4')}>
                                                <button type="button" aria-expanded={abierta === o.id} aria-label={`Detalle de ${o.nombre}`} className="text-slate-500">
                                                    {abierta === o.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                                                </button>
                                            </td>
                                            <td className={td}>
                                                <div className="font-medium">{o.codigo ? `${o.codigo} · ` : ''}{o.nombre}</div>
                                                <div className="text-xs text-slate-500">{o.cliente} · {etiquetaTipo(o.tipo)}</div>
                                            </td>
                                            <td className={td}>
                                                <Badge tone={CLASIFICACION_OBRA_INFO[o.clasificacion].tone} dot>
                                                    {CLASIFICACION_OBRA_INFO[o.clasificacion].label}
                                                </Badge>
                                                {o.motivos[0] && <div className="text-xs text-slate-500 mt-1 max-w-xs">{o.motivos[0]}{o.motivos.length > 1 ? ` (+${o.motivos.length - 1})` : ''}</div>}
                                            </td>
                                            <td className={td}>{o.responsable || <SinDatos texto="Sin responsable" />}</td>
                                            <td className={tdNum}>{o.personal.length}</td>
                                            <td className={tdNum}>{fmtHoras(o.horas)}</td>
                                            <td className={tdNum}>
                                                {o.consumo === null ? (
                                                    <SinDatos texto="Sin estimar" />
                                                ) : (
                                                    <span className={cn(o.consumo > 1 ? 'text-danger-700 dark:text-danger-300' : o.consumo > 0.9 ? 'text-warning-700 dark:text-warning-300' : '')}>
                                                        {fmtPct(o.consumo)}
                                                    </span>
                                                )}
                                                <div className="text-xs text-slate-500">{fmtNum(o.horasAcumuladas)} de {o.horasEstimadas ? fmtNum(o.horasEstimadas) : '—'} h</div>
                                            </td>
                                            <td className={cn(tdNum, 'pr-4')}>
                                                {o.avance.actual === null ? (
                                                    <SinDatos texto="Sin tareas" />
                                                ) : (
                                                    <>
                                                        {fmtPct(o.avance.actual)}
                                                        <div className="text-xs text-slate-500">antes {fmtPct(o.avance.anterior)}</div>
                                                    </>
                                                )}
                                            </td>
                                        </tr>
                                        {abierta === o.id && (
                                            <tr>
                                                <td colSpan={8} className="bg-surface-sunken/60 px-4 py-3 border-b border-border">
                                                    <DetalleObra o={o} onEmpleado={onEmpleado} />
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Panel>
        </>
    );
}

function FiltroChip({ activo, onClick, children, tono }: { activo: boolean; onClick: () => void; children: React.ReactNode; tono?: string }) {
    const punto = { success: 'bg-success-500', warning: 'bg-warning-500', danger: 'bg-danger-500', info: 'bg-info-500', neutral: 'bg-slate-400' }[tono || ''] ?? '';
    return (
        <button
            type="button"
            aria-pressed={activo}
            onClick={onClick}
            className={cn(
                'inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-[13px] transition-colors',
                activo ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-100' : 'border-border bg-card text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            )}
        >
            {punto && <span className={cn('w-2 h-2 rounded-full', punto)} aria-hidden="true" />}
            {children}
        </button>
    );
}

function Lista({ titulo, vacio, children }: { titulo: string; vacio: boolean; children: React.ReactNode }) {
    return (
        <div>
            <h4 className="eyebrow text-slate-500 mb-1">{titulo}</h4>
            {vacio ? <SinDatos texto="Sin registros" /> : children}
        </div>
    );
}

function DetalleObra({ o, onEmpleado }: { o: ObraInforme; onEmpleado: (id: string) => void }) {
    return (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 text-sm">
            <Lista titulo="Situación" vacio={!o.motivos.length && !o.alertaMotivo}>
                <ul className="list-disc pl-4 space-y-0.5">
                    {o.motivos.map((m, i) => (
                        <li key={i}>{m}</li>
                    ))}
                </ul>
            </Lista>
            <Lista titulo="Fechas" vacio={false}>
                <div className="space-y-0.5">
                    <div>Inicio previsto: {fechaLarga(o.fechaInicio)} · real: {fechaLarga(o.inicioReal)}</div>
                    <div>Fin previsto: {fechaLarga(o.fechaFin)}</div>
                    <div>Estado actual: {o.estadoActual.replace('_', ' ')}</div>
                </div>
            </Lista>
            <Lista titulo="Personal (horas del período)" vacio={!o.personal.length && !o.asignados.length}>
                <ul className="space-y-0.5">
                    {o.personal.map((p) => (
                        <li key={p.id} className="flex justify-between gap-2">
                            <button type="button" className="hover:underline text-left" onClick={() => onEmpleado(p.id)}>
                                {p.nombre}
                            </button>
                            <span className="tabular-nums">{fmtHoras(p.horas)}</span>
                        </li>
                    ))}
                </ul>
                {o.asignados.length > 0 && <p className="text-xs text-slate-500 mt-1">Asignados o agendados: {o.asignados.join(', ')}</p>}
                {(o.horasExtra > 0 || o.horasDevolucion > 0) && <p className="text-xs text-slate-500 mt-1">Extras {fmtHoras(o.horasExtra)} · devolución {fmtHoras(o.horasDevolucion)}</p>}
            </Lista>
            <Lista titulo="Actividades del período" vacio={!o.tareasCompletadas.length && !o.osEmitidas.length && !o.otEjecutadas.length}>
                <ul className="space-y-0.5">
                    {o.tareasCompletadas.map((t, i) => (
                        <li key={`t${i}`}>Tarea: {t.descripcion}{t.horasEstimadas ? ` (${fmtHoras(t.horasEstimadas)} est.)` : ''}</li>
                    ))}
                    {o.otEjecutadas.map((t) => (
                        <li key={t.numero}>{t.numero} · {t.estado.toLowerCase().replace('_', ' ')}{t.tipoCierre && t.tipoCierre !== 'NORMAL' ? ` (${t.tipoCierre.toLowerCase()})` : ''}</li>
                    ))}
                    {o.osEmitidas.map((s) => (
                        <li key={s.codigo}>{s.codigo}: {s.reporte.slice(0, 120)}{s.reporte.length > 120 ? '…' : ''}</li>
                    ))}
                </ul>
            </Lista>
            <Lista titulo="Observaciones e inconvenientes" vacio={!o.bitacora.length && !o.demoras.cantidad}>
                <ul className="space-y-1">
                    {o.bitacora.map((b, i) => (
                        <li key={i}>
                            <Badge tone={b.categoria === 'Bloqueante' ? 'danger' : 'neutral'}>{b.categoria}</Badge> <span className="text-xs text-slate-500">{fechaLarga(b.fecha)} · {b.autor}</span>
                            <div>{b.texto}</div>
                        </li>
                    ))}
                    {o.demoras.motivos.map((m, i) => (
                        <li key={`d${i}`}>
                            <Badge tone="warning">Demora del cliente</Badge> {m}
                        </li>
                    ))}
                </ul>
            </Lista>
            <Lista titulo="Materiales utilizados" vacio={!o.materiales.length}>
                <ul className="space-y-0.5">
                    {o.materiales.slice(0, 12).map((m, i) => (
                        <li key={i} className="flex justify-between gap-2">
                            <span className="truncate">{m.nombre}</span>
                            <span className="tabular-nums whitespace-nowrap">
                                {fmtNum(m.cantidad)} {m.unidad}
                                {m.importe !== null ? ` · ${fmtMoneda(m.importe)}` : ''}
                            </span>
                        </li>
                    ))}
                </ul>
                {o.materiales.length > 12 && <p className="text-xs text-slate-500">y {o.materiales.length - 12} más</p>}
            </Lista>
        </div>
    );
}

// ── Personal ─────────────────────────────────────────────────────────────────────────────────────────────────────

function PersonalSeccion({ d, onEmpleado, onHoras }: { d: DatosInforme; onEmpleado: (e: EmpleadoInforme) => void; onHoras: () => void }) {
    const pe = d.personal;
    const conHoras = pe.empleados.filter((e) => e.horas > 0);
    return (
        <>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <Kpi label="Personal disponible" valor={pe.totalDisponible} fuente="operadores y supervisores activos" />
                <Kpi label="Activo en el período" valor={pe.activosEnPeriodo} fuente="personas con horas registradas" />
                <Kpi label="Asignado a obras" valor={pe.asignadosAObras} fuente="horas en obras, asignaciones del proyecto o agenda" />
                <Kpi label="Sin asignación" valor={pe.sinAsignacion} tono={pe.sinAsignacion > 0 ? 'warning' : 'success'} fuente="personal disponible sin horas, asignación ni agenda" />
                <Kpi label="Horas disponibles" valor={pe.horasDisponibles} texto={fmtHoras(pe.horasDisponibles)} fuente={`días hábiles × ${d.criterios.jornadaHoras} h, sin vacaciones ni licencias`} onClick={onHoras} pie={<span>utilización {fmtPct(pe.utilizacion)}</span>} />
            </div>
            <div className="grid lg:grid-cols-2 gap-4">
                <Panel title="Horas por persona" description="Clic en una persona para ver su detalle">
                    {conHoras.length ? <BarrasH datos={conHoras.map((e) => ({ nombre: e.nombre, valor: e.horas }))} max={20} onSelect={(i) => onEmpleado(conHoras[i])} /> : <SinDatos texto="Sin horas registradas" />}
                </Panel>
                <Panel title="Distribución del personal por obra" description="Horas del período y cantidad de personas">
                    {pe.distribucionPorObra.length ? (
                        <BarrasH datos={pe.distribucionPorObra.map((o) => ({ nombre: `${o.obra} (${o.personas} p.)`, valor: o.horas }))} color={COLOR.acento} max={20} />
                    ) : (
                        <SinDatos texto="Sin horas en obras" />
                    )}
                </Panel>
            </div>
            <Panel padded={false} title="Detalle por persona" description="Horas disponibles = días hábiles sin vacaciones ni licencias × jornada. Las faltas no descuentan disponibilidad.">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr>
                                <th className={cn(th, 'pl-4')}>Persona</th>
                                <th className={thNum}>Horas</th>
                                <th className={thNum}>En obras</th>
                                <th className={thNum}>Sin obra</th>
                                <th className={thNum}>Extras</th>
                                <th className={thNum}>Días</th>
                                <th className={thNum}>Disponibles</th>
                                <th className={thNum}>Utilización</th>
                                <th className={th}>Obras</th>
                                <th className={cn(th, 'pr-4')}>Asignación</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pe.empleados.map((e) => (
                                <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer" onClick={() => onEmpleado(e)}>
                                    <td className={cn(td, 'pl-4 font-medium')}>
                                        {e.nombre}
                                        {!e.activo && <span className="text-xs text-slate-400"> (inactivo)</span>}
                                    </td>
                                    <td className={tdNum}>{fmtHoras(e.horas)}</td>
                                    <td className={tdNum}>{fmtHoras(e.horasEnObras)}</td>
                                    <td className={tdNum}>{fmtHoras(e.horasSinProyecto)}</td>
                                    <td className={tdNum}>{fmtHoras(e.horasExtra)}</td>
                                    <td className={tdNum}>{e.diasTrabajados}</td>
                                    <td className={tdNum}>{fmtHoras(e.horasDisponibles)}</td>
                                    <td className={tdNum}>{e.utilizacion === null ? <SinDatos texto="—" /> : fmtPct(e.utilizacion)}</td>
                                    <td className={cn(td, 'text-xs text-slate-600 dark:text-slate-300 max-w-[220px]')}>{e.obras.map((o) => o.nombre).join(', ') || '—'}</td>
                                    <td className={cn(td, 'pr-4')}>{e.asignado ? <Badge tone="success">Asignado</Badge> : <Badge tone="warning">Sin asignación</Badge>}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Panel>
        </>
    );
}

// ── Desempeño ────────────────────────────────────────────────────────────────────────────────────────────────────

function Desempeno({ d, onEmpleado }: { d: DatosInforme; onEmpleado: (e: EmpleadoInforme) => void }) {
    const c = d.criterios;
    const pr = d.productividad;
    const lista = [...d.personal.empleados].filter((e) => e.horas > 0 || e.otEjecutadas || e.osEmitidas || e.tareasCompletadas).sort((a, b) => a.nombre.localeCompare(b.nombre));
    return (
        <>
            <Panel title="Cómo se mide" description="Horas trabajadas y productividad son cosas distintas">
                <ul className="text-sm text-slate-700 dark:text-slate-300 space-y-1 list-disc pl-5">
                    <li>
                        <b className="font-semibold">Rendimiento</b> = horas estimadas de las tareas de obra completadas ÷ horas reales registradas en esas tareas. 100 % significa que se hizo en el tiempo previsto. Cada persona gana la parte de las horas estimadas que corresponde a su participación en la tarea.
                    </li>
                    <li>
                        Se informa solo con al menos {c.horasMinimasRendimiento} h medidas. La <b className="font-semibold">cobertura</b> dice qué parte de sus horas en obra se pudo medir (horas cargadas con tarea completada y estimada).
                    </li>
                    <li>OT, OS y tareas son unidades de distinta naturaleza: se muestran por separado y no se suman ni se ordenan en un ranking.</li>
                    <li>El cumplimiento de tareas asignadas se informa con al menos {c.tareasMinimasCumplimiento} tareas con vencimiento en el período.</li>
                </ul>
            </Panel>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Kpi label="Rendimiento global" valor={pr.rendimiento} texto={fmtPct(pr.rendimiento)} anterior={pr.rendimientoAnterior} mejorSiSube tono={tonoRendimiento(pr.rendimiento, c)} fuente="tareas completadas con horas estimadas" />
                <Kpi label="Horas medidas" valor={pr.horasMedidas} texto={fmtHoras(pr.horasMedidas)} pie={<span>cobertura {fmtPct(pr.cobertura)}</span>} fuente="horas registradas en tareas completadas" />
                <Kpi label="Horas estimadas ganadas" valor={pr.horasGanadas} texto={fmtHoras(pr.horasGanadas)} fuente="horas estimadas de las tareas completadas" />
                <Kpi label="Obras finalizadas" valor={pr.obrasFinalizadas} fuente="proyectos finalizados en el período" />
            </div>

            <Panel title="Rendimiento por tipo de trabajo" description="Por etiqueta de la tarea (o tipo de actividad del proyecto)">
                {pr.porEtiqueta.length ? (
                    <Tabla>
                        <thead>
                            <tr>
                                <th className={th}>Tipo de trabajo</th>
                                <th className={thNum}>Tareas</th>
                                <th className={thNum}>Horas estimadas</th>
                                <th className={thNum}>Horas reales</th>
                                <th className={thNum}>Rendimiento</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pr.porEtiqueta.map((e) => (
                                <tr key={e.etiqueta}>
                                    <td className={td}>{e.etiqueta}</td>
                                    <td className={tdNum}>{e.tareas}</td>
                                    <td className={tdNum}>{fmtHoras(e.horasEstimadas)}</td>
                                    <td className={tdNum}>{fmtHoras(e.horasReales)}</td>
                                    <td className={tdNum}>{e.valor === null ? <SinDatos /> : <Semaforo tono={tonoRendimiento(e.valor, c)}>{fmtPct(e.valor)}</Semaforo>}</td>
                                </tr>
                            ))}
                        </tbody>
                    </Tabla>
                ) : (
                    <SinDatos texto="No hay tareas completadas con horas estimadas y horas registradas en el período: no se puede medir el rendimiento." />
                )}
            </Panel>

            <Panel padded={false} title="Desempeño individual" description="Ordenado por nombre. Clic en una persona para ver su evolución y en qué tipo de trabajos rinde.">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr>
                                <th className={cn(th, 'pl-4')}>Persona</th>
                                <th className={thNum}>Horas en obras</th>
                                <th className={thNum}>Obras</th>
                                <th className={thNum}>OT</th>
                                <th className={thNum}>OS</th>
                                <th className={thNum}>Tareas</th>
                                <th className={th}>Cumplimiento</th>
                                <th className={th}>Rendimiento</th>
                                <th className={thNum}>Participación</th>
                                <th className={th}>Evolución horas</th>
                                <th className={cn(th, 'pr-4')}>Incidencias</th>
                            </tr>
                        </thead>
                        <tbody>
                            {lista.map((e) => (
                                <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer" onClick={() => onEmpleado(e)}>
                                    <td className={cn(td, 'pl-4 font-medium')}>{e.nombre}</td>
                                    <td className={tdNum}>{fmtHoras(e.horasEnObras)}</td>
                                    <td className={tdNum}>{e.obras.length}</td>
                                    <td className={tdNum}>{e.otEjecutadas}{e.otResponsable ? <span className="text-xs text-slate-500"> ({e.otResponsable} resp.)</span> : null}</td>
                                    <td className={tdNum}>{e.osEmitidas}</td>
                                    <td className={tdNum}>{e.tareasCompletadas}</td>
                                    <td className={td}>
                                        {e.cumplimiento.porcentaje === null ? (
                                            <SinDatos texto={e.cumplimiento.asignadas ? `${e.cumplimiento.aTiempo}/${e.cumplimiento.asignadas} a tiempo` : 'Sin tareas'} />
                                        ) : (
                                            <Semaforo tono={tonoCumplimiento(e.cumplimiento.porcentaje)} titulo={`${e.cumplimiento.aTiempo} a tiempo, ${e.cumplimiento.tarde} tarde, ${e.cumplimiento.vencidas} vencidas`}>
                                                {fmtPct(e.cumplimiento.porcentaje)}
                                            </Semaforo>
                                        )}
                                    </td>
                                    <td className={td}>
                                        {e.rendimiento.valor === null ? (
                                            <SinDatos texto={e.rendimiento.horasMedidas > 0 ? `Insuficiente (${fmtHoras(e.rendimiento.horasMedidas)})` : 'Información insuficiente'} />
                                        ) : (
                                            <>
                                                <Semaforo tono={tonoRendimiento(e.rendimiento.valor, c)}>{fmtPct(e.rendimiento.valor)}</Semaforo>
                                                <div className="text-xs text-slate-500">cobertura {fmtPct(e.rendimiento.cobertura)}</div>
                                            </>
                                        )}
                                    </td>
                                    <td className={tdNum}>
                                        {fmtPct(e.participacionHoras)}
                                        <div className="text-xs text-slate-500">prod. {fmtPct(e.participacionProduccion)}</div>
                                    </td>
                                    <td className={td}>
                                        <Delta actual={e.horas} anterior={e.anterior.horas} sufijo="" />
                                    </td>
                                    <td className={cn(td, 'pr-4 text-xs')}>
                                        {e.faltas || e.llegadasTarde ? (
                                            <span className="text-warning-700 dark:text-warning-300">
                                                {e.faltas ? `${e.faltas} falta${e.faltas > 1 ? 's' : ''}` : ''}
                                                {e.faltas && e.llegadasTarde ? ' · ' : ''}
                                                {e.llegadasTarde ? `${e.llegadasTarde} llegada${e.llegadasTarde > 1 ? 's' : ''} tarde` : ''}
                                            </span>
                                        ) : (
                                            <span className="text-slate-400">Ninguna</span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Panel>
        </>
    );
}

// ── Obras cerradas ───────────────────────────────────────────────────────────────────────────────────────────────

function Cerradas({ d }: { d: DatosInforme }) {
    const c = d.criterios;
    const [abierta, setAbierta] = useState<string | null>(null);
    if (!d.obrasCerradas.length) return <EmptyState title="No se cerraron obras en el período" description="Las obras cerradas son los proyectos finalizados con fecha de fin dentro del período." />;
    const conEst = d.obrasCerradas.filter((o) => o.horasEstimadas);
    const totEst = conEst.reduce((s, o) => s + (o.horasEstimadas || 0), 0);
    const totReal = conEst.reduce((s, o) => s + o.horasReales, 0);
    const conPlazo = d.obrasCerradas.filter((o) => o.diasDesvioPlazo !== null);
    const enPlazo = conPlazo.filter((o) => (o.diasDesvioPlazo || 0) <= 0).length;
    const desvioTot = totEst > 0 ? totReal / totEst - 1 : null;
    return (
        <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Kpi label="Obras cerradas" valor={d.obrasCerradas.length} />
                <Kpi label="Desvío de horas" valor={desvioTot} texto={desvioTot === null ? undefined : `${desvioTot > 0 ? '+' : ''}${fmtPct(desvioTot)}`} tono={tonoDesvio(desvioTot, c)} pie={<span>{fmtHoras(totReal)} reales de {fmtHoras(totEst)} estimadas ({conEst.length} obras)</span>} fuente="registro de horas vs. horas estimadas del proyecto" />
                <Kpi label="Cumplimiento de plazo" valor={conPlazo.length ? enPlazo / conPlazo.length : null} texto={conPlazo.length ? `${enPlazo} de ${conPlazo.length}` : undefined} tono={conPlazo.length ? tonoCumplimiento(enPlazo / conPlazo.length) : 'neutral'} fuente="fecha de fin prevista antes del cierre (auditoría)" />
                <Kpi label="Cerradas con pendientes" valor={d.obrasCerradas.filter((o) => o.finalizadaConPendientes).length} fuente="checklist incompleto al finalizar" />
            </div>
            <Panel title="Horas estimadas vs. reales" description={`Verde: desvío menor al ${fmtPct(c.desvioAtencion)}; amarillo: hasta ${fmtPct(c.desvioCritico)}; rojo: mayor. Gris: sin estimación.`}>
                <PrevistoRealChart datos={d.obrasCerradas.map((o) => ({ nombre: o.codigo || o.nombre, previsto: o.horasEstimadas, real: o.horasReales, tono: colorTono(tonoDesvio(o.desvioHorasPct, c)) }))} />
            </Panel>
            <Panel padded={false} title="Detalle de obras cerradas" description="Clic en una obra para ver materiales y personal">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr>
                                <th className={cn(th, 'pl-4')}>Obra</th>
                                <th className={th}>Inicio → fin</th>
                                <th className={thNum}>Duración</th>
                                <th className={th}>Plazo</th>
                                <th className={thNum}>Horas est. / reales</th>
                                <th className={th}>Desvío horas</th>
                                <th className={th}>Desvío materiales</th>
                                <th className={cn(th, 'pr-4')}>Desvío costos</th>
                            </tr>
                        </thead>
                        <tbody>
                            {d.obrasCerradas.map((o) => (
                                <React.Fragment key={o.id}>
                                    <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer" onClick={() => setAbierta(abierta === o.id ? null : o.id)}>
                                        <td className={cn(td, 'pl-4')}>
                                            <div className="font-medium">{o.codigo ? `${o.codigo} · ` : ''}{o.nombre}</div>
                                            <div className="text-xs text-slate-500">{o.cliente} · {o.responsable || 'Sin responsable'}</div>
                                        </td>
                                        <td className={cn(td, 'whitespace-nowrap')}>
                                            {fechaLarga(o.inicioReal)} → {fechaLarga(o.fechaFin)}
                                            <div className="text-xs text-slate-500">previsto {fechaLarga(o.fechaInicioPrevista)} → {fechaLarga(o.finPrevisto)}</div>
                                        </td>
                                        <td className={tdNum}>{o.duracionDias === null ? '—' : `${o.duracionDias} d`}</td>
                                        <td className={td}>
                                            {o.diasDesvioPlazo === null ? (
                                                <SinDatos texto="Sin fecha comprometida" />
                                            ) : o.diasDesvioPlazo <= 0 ? (
                                                <Semaforo tono="success">En plazo{o.diasDesvioPlazo < 0 ? ` (${-o.diasDesvioPlazo} d antes)` : ''}</Semaforo>
                                            ) : (
                                                <Semaforo tono={o.diasDesvioPlazo > 7 ? 'danger' : 'warning'}>{o.diasDesvioPlazo} d tarde</Semaforo>
                                            )}
                                        </td>
                                        <td className={tdNum}>
                                            {o.horasEstimadas === null ? '—' : fmtNum(o.horasEstimadas)} / {fmtNum(o.horasReales)} h
                                        </td>
                                        <td className={td}>{o.desvioHorasPct === null ? <SinDatos texto="Sin estimar" /> : <Semaforo tono={tonoDesvio(o.desvioHorasPct, c)}>{o.desvioHorasPct > 0 ? '+' : ''}{fmtPct(o.desvioHorasPct)}</Semaforo>}</td>
                                        <td className={td}>{o.materiales.desvioPct === null ? <SinDatos texto={o.materiales.fuente === 'ninguna' ? 'Sin materiales' : 'Sin previsto'} /> : <Semaforo tono={tonoDesvio(o.materiales.desvioPct, c)}>{o.materiales.desvioPct > 0 ? '+' : ''}{fmtPct(o.materiales.desvioPct)}</Semaforo>}</td>
                                        <td className={cn(td, 'pr-4')}>{o.costos.desvioPct === null ? <SinDatos texto="Sin presupuesto" /> : <Semaforo tono={tonoDesvio(o.costos.desvioPct, c)}>{o.costos.desvioPct > 0 ? '+' : ''}{fmtPct(o.costos.desvioPct)}</Semaforo>}</td>
                                    </tr>
                                    {abierta === o.id && (
                                        <tr>
                                            <td colSpan={8} className="bg-surface-sunken/60 px-4 py-3 border-b border-border">
                                                <div className="grid lg:grid-cols-[2fr_1fr] gap-4 text-sm">
                                                    <div>
                                                        <h4 className="eyebrow text-slate-500 mb-1">
                                                            Materiales · {o.materiales.fuente === 'presupuesto' ? 'previsto según presupuesto aceptado' : o.materiales.fuente === 'provision' ? 'previsto según provisión de la obra' : 'sin registro'}
                                                        </h4>
                                                        {o.materiales.filas.length ? (
                                                            <Tabla>
                                                                <thead>
                                                                    <tr>
                                                                        <th className={th}>Material</th>
                                                                        <th className={thNum}>Previsto</th>
                                                                        <th className={thNum}>Usado</th>
                                                                        <th className={thNum}>Importe previsto</th>
                                                                        <th className={thNum}>Importe real</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody>
                                                                    {o.materiales.filas.map((m, i) => (
                                                                        <tr key={i}>
                                                                            <td className={td}>{m.descripcion}</td>
                                                                            <td className={tdNum}>{m.cantidadPrevista === null ? '—' : `${fmtNum(m.cantidadPrevista)} ${m.unidad}`}</td>
                                                                            <td className={tdNum}>
                                                                                {fmtNum(m.cantidadUsada)} {m.unidad}
                                                                            </td>
                                                                            <td className={tdNum}>{fmtMoneda(m.importePrevisto)}</td>
                                                                            <td className={tdNum}>{fmtMoneda(m.importeReal)}</td>
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </Tabla>
                                                        ) : (
                                                            <SinDatos texto="Sin materiales registrados" />
                                                        )}
                                                        <p className="text-xs text-slate-500 mt-2">Las cantidades se comparan solo dentro del mismo material y unidad. Los importes son de referencia (precio de venta).</p>
                                                        {o.costos.fuente === 'presupuesto' && (
                                                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                                                                Costo total: presupuestado {fmtMoneda(o.costos.presupuestado)} · real {fmtMoneda(o.costos.real)}. {o.costos.nota}
                                                            </p>
                                                        )}
                                                        {o.costos.fuente === 'ninguna' && <p className="text-xs text-slate-500 mt-1">{o.costos.nota}</p>}
                                                    </div>
                                                    <div>
                                                        <h4 className="eyebrow text-slate-500 mb-1">Personal participante</h4>
                                                        <ul className="space-y-0.5">
                                                            {o.personal.map((p) => (
                                                                <li key={p.nombre} className="flex justify-between">
                                                                    <span>{p.nombre}</span>
                                                                    <span className="tabular-nums">{fmtHoras(p.horas)}</span>
                                                                </li>
                                                            ))}
                                                        </ul>
                                                        {o.horasDevolucion > 0 && <p className="text-xs text-slate-500 mt-1">Incluye {fmtHoras(o.horasDevolucion)} de devolución.</p>}
                                                        {o.finalizadaConPendientes && <Badge tone="warning" className="mt-2">Finalizada con pendientes del checklist</Badge>}
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Panel>
        </>
    );
}

// ── Proyección ───────────────────────────────────────────────────────────────────────────────────────────────────

function ProyeccionSeccion({ d }: { d: DatosInforme }) {
    const pr = d.proyeccion;
    const conf = pr.confirmados;
    const est = pr.estimaciones;
    const uso = est.horasRequeridas !== null && est.capacidadHoras > 0 ? est.horasRequeridas / est.capacidadHoras : null;
    return (
        <>
            <p className="text-sm text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <CalendarClock className="w-4 h-4" aria-hidden="true" />
                Horizonte: {fechaLarga(pr.desde)} al {fechaLarga(pr.hasta)} ({pr.diasHabiles} días hábiles). Calculado con el estado de las obras, la agenda y las asignaciones al generar el informe.
            </p>

            <section>
                <Rotulo tipo="datos">Datos confirmados</Rotulo>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <Kpi label="Obras que continúan" valor={conf.obrasContinuan.length} fuente="obras activas o planificadas" />
                    <Kpi label="Trabajos pendientes" valor={conf.tareasPendientes} pie={<span>{fmtHoras(conf.horasPendientes)} estimadas</span>} fuente="tareas de obra sin completar" />
                    <Kpi label="OT abiertas" valor={conf.otAbiertas.length} fuente="órdenes de trabajo abiertas, pausadas o pendientes de firma" />
                    <Kpi label="Horas agendadas" valor={conf.horasPlanificadas} texto={fmtHoras(conf.horasPlanificadas)} pie={<span>{conf.asignacionesPlanificadas} asignaciones de obra</span>} fuente="agenda (planificación) y asignaciones del proyecto" />
                </div>
            </section>

            <div className="grid lg:grid-cols-2 gap-4">
                <Panel title="Obras próximas a comenzar" description="Fecha de inicio prevista dentro del horizonte">
                    <ListaObras obras={conf.obrasAComenzar} vacio="Ninguna obra con inicio previsto en el horizonte" />
                </Panel>
                <Panel title="Obras próximas a finalizar" description="Fecha de fin prevista dentro del horizonte">
                    <ListaObras obras={conf.obrasAFinalizar} vacio="Ninguna obra con fin previsto en el horizonte" />
                </Panel>
            </div>

            <section>
                <Rotulo tipo="estimacion">Capacidad y personal requerido</Rotulo>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <Kpi label="Horas requeridas (estimado)" valor={est.horasRequeridas} texto={fmtHoras(est.horasRequeridas)} fuente="horas pendientes de cada obra repartidas hasta su fin previsto" />
                    <Kpi label="Personas por día (estimado)" valor={est.personasRequeridas} texto={fmtNum(est.personasRequeridas)} fuente={`horas requeridas / días hábiles / ${d.criterios.jornadaHoras} h`} />
                    <Kpi label="Capacidad del personal" valor={est.capacidadHoras} texto={fmtHoras(est.capacidadHoras)} pie={<span>{est.personasDisponibles} personas disponibles</span>} fuente="días hábiles sin vacaciones × jornada" />
                    <Kpi label="Uso de la capacidad" valor={uso} texto={fmtPct(uso)} tono={uso === null ? 'neutral' : uso > 1 ? 'danger' : uso > 0.85 ? 'warning' : 'success'} />
                </div>
                {est.obrasSinDatos.length > 0 && (
                    <p className="text-xs text-slate-500 mt-2">
                        Sin datos para estimar ({est.obrasSinDatos.length}): faltan horas estimadas o fecha de fin en {est.obrasSinDatos.slice(0, 8).join(', ')}
                        {est.obrasSinDatos.length > 8 ? '…' : ''}.
                    </p>
                )}
            </section>

            <div className="grid lg:grid-cols-2 gap-4">
                <Panel title="Alertas y riesgos" description="Detectados al cruzar plazos, horas pendientes, agenda y capacidad">
                    <Rotulo tipo="alertas">Riesgos</Rotulo>
                    {pr.alertas.length ? (
                        <ul className="space-y-2 text-sm">
                            {pr.alertas.map((a, i) => (
                                <li key={i} className="flex gap-2">
                                    <AlertTriangle className={cn('w-4 h-4 shrink-0 mt-0.5', a.tono === 'danger' ? 'text-danger-600' : 'text-warning-600')} aria-hidden="true" />
                                    {a.mensaje}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-slate-500">Sin alertas.</p>
                    )}
                </Panel>
                <Panel title="Conflictos de asignación" description="Misma persona en dos lugares por encima de la jornada, o asignada en vacaciones">
                    {pr.conflictos.length ? (
                        <ul className="space-y-1 text-sm max-h-72 overflow-y-auto">
                            {pr.conflictos.map((c, i) => (
                                <li key={i}>
                                    <span className="font-medium">{c.persona}</span> · {fechaLarga(c.fecha)}
                                    <div className="text-xs text-slate-500">{c.detalle}</div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-slate-500">Sin conflictos en la agenda del horizonte.</p>
                    )}
                </Panel>
            </div>

            <Panel title="Detalle de la estimación por obra" description="Horas pendientes × días del horizonte ÷ días hábiles hasta el fin previsto">
                {est.detalle.length ? (
                    <Tabla>
                        <thead>
                            <tr>
                                <th className={th}>Obra</th>
                                <th className={thNum}>Horas pendientes</th>
                                <th className={thNum}>Días hábiles al fin</th>
                                <th className={thNum}>Horas en el horizonte</th>
                                <th className={thNum}>Personas por día</th>
                            </tr>
                        </thead>
                        <tbody>
                            {est.detalle.map((x) => (
                                <tr key={x.obra}>
                                    <td className={td}>{x.obra}</td>
                                    <td className={tdNum}>{fmtHoras(x.horasPendientes)}</td>
                                    <td className={tdNum}>{x.diasRestantes || <span className="text-danger-700">vencida</span>}</td>
                                    <td className={tdNum}>{fmtHoras(x.horasEnHorizonte)}</td>
                                    <td className={tdNum}>{fmtNum(x.personasDia)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </Tabla>
                ) : (
                    <SinDatos texto="Ninguna obra en curso tiene horas pendientes y fecha de fin para estimar." />
                )}
            </Panel>

            <Panel title="Obras que continúan y OT abiertas">
                <div className="grid lg:grid-cols-2 gap-4">
                    <ListaObras obras={conf.obrasContinuan} vacio="Sin obras en curso" />
                    <div>
                        {conf.otAbiertas.length ? (
                            <ul className="divide-y divide-border text-sm">
                                {conf.otAbiertas.map((o) => (
                                    <li key={o.numero} className="py-1.5 flex justify-between gap-2">
                                        <span>
                                            <span className="font-medium">{o.numero}</span> · {o.obra}
                                            <span className="text-xs text-slate-500"> · {o.cliente} · {o.responsable}</span>
                                        </span>
                                        <Badge tone={o.estado === 'PAUSADA' ? 'warning' : 'info'}>{o.estado.toLowerCase().replace('_', ' ')}</Badge>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <SinDatos texto="Sin OT abiertas" />
                        )}
                    </div>
                </div>
            </Panel>
        </>
    );
}

function ListaObras({ obras, vacio }: { obras: DatosInforme['proyeccion']['confirmados']['obrasContinuan']; vacio: string }) {
    if (!obras.length) return <p className="text-sm text-slate-500">{vacio}</p>;
    return (
        <ul className="divide-y divide-border text-sm max-h-80 overflow-y-auto">
            {obras.map((o) => (
                <li key={o.id} className="py-1.5 flex justify-between gap-3">
                    <span className="min-w-0">
                        <span className="font-medium">{o.codigo ? `${o.codigo} · ` : ''}{o.nombre}</span>
                        <span className="text-xs text-slate-500 block">{o.cliente}</span>
                    </span>
                    <span className="text-right text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {o.fecha ? fechaLarga(o.fecha) : 'Sin fecha'}
                        <span className="block text-slate-500">{o.horasPendientes === null ? `${o.tareasPendientes} tareas` : `${fmtHoras(o.horasPendientes)} pend.`}</span>
                    </span>
                </li>
            ))}
        </ul>
    );
}

