'use client';

import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { Badge, BarraAvance, DataTable, EmptyState, IndicadorCabecera, Skeleton, Tooltip, type ColumnaTabla } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { FiltrosTablero, RendimientoProyecto, ResumenProyectos } from '@/lib/dashboard/agregacion';
import { etiquetaMes, rangoDeMes } from '@/lib/dashboard/periodo';
import { COLOR_CLASIFICACION, COLOR_SERIE, ETIQUETA_CLASIFICACION, opcionBarrasHorizontales, opcionTendencia } from './graficos';
import { COLOR_ESTADO } from '@/lib/graficos/tema';

// ECharts se carga recién al abrir el tablero.
const PanelGrafico = dynamic(() => import('@/components/ui/PanelGrafico').then(m => m.PanelGrafico), {
    ssr: false,
    loading: () => <Skeleton className="h-[220px] w-full rounded-2xl" />,
});

const num = (v: number, d = 0) => v.toLocaleString('es-AR', { maximumFractionDigits: d });
/** TPI siempre con dos decimales (1,00 y no 1). */
const tpi = (v: number) => v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const conSigno = (v: number, d = 0) => `${v > 0 ? '+' : ''}${num(v, d)}`;

const ESTADOS_PROYECTO = [
    { id: 'por_hacer', etiqueta: 'Por hacer', punto: 'bg-slate-400' },
    { id: 'planificado', etiqueta: 'Planificado', punto: 'bg-info-500' },
    { id: 'activo', etiqueta: 'Activo', punto: 'bg-brand-500' },
    { id: 'en_riesgo', etiqueta: 'En riesgo', punto: 'bg-warning-500' },
    { id: 'atrasado', etiqueta: 'Atrasado', punto: 'bg-danger-500' },
    { id: 'finalizado', etiqueta: 'Finalizado', punto: 'bg-slate-300 dark:bg-slate-600' },
] as const;

const TONO_CLASIFICACION = { eficiente: 'success', exacto: 'info', desvio: 'danger' } as const;

const MAXIMO_BARRAS = 12;

/** Proyectos del Tablero general: TPI, balance de horas, estado, consumo y demoras del cliente. */
export default function ProyectosTab({
    data,
    filtros,
    onCambio,
    indicadores,
    onIrIndicadores,
}: {
    data: ResumenProyectos;
    filtros: FiltrosTablero;
    onCambio: (c: Partial<FiltrosTablero>) => void;
    /** Del Resumen de Objetivos e indicadores, si el usuario lo puede ver. */
    indicadores?: { noCumplen: number; total: number; desvios: number } | null;
    onIrIndicadores?: () => void;
}) {
    const { kpis, performance, delays } = data;
    const alternar = (campo: 'proyectoId' | 'clasificacion' | 'operador' | 'area' | 'clienteId', valor: string) =>
        onCambio({ [campo]: filtros[campo] === valor ? '' : valor } as Partial<FiltrosTablero>);
    const alternarEstado = (estado: string) => onCambio({ estado: filtros.estado === estado ? 'active' : estado });
    const alternarMes = (mes: string) => {
        const r = rangoDeMes(mes);
        onCambio(filtros.desde === r.desde && filtros.hasta === r.hasta ? { desde: '', hasta: '' } : r);
    };

    const tendencia = performance.trend;
    const ultimo = tendencia.at(-1);
    const anterior = tendencia.length > 1 ? tendencia.at(-2) : undefined;
    const varTpi = ultimo && anterior && anterior.ipt > 0 ? Number((ultimo.ipt - anterior.ipt).toFixed(2)) : null;
    const enRiesgo = data.statusDistribution.en_riesgo + data.statusDistribution.atrasado;

    // TPI por proyecto: los de menor TPI primero (los que piden atención).
    const porTpi = useMemo(() => [...performance.porProyecto].sort((a, b) => a.ipt - b.ipt), [performance.porProyecto]);
    const opcionTpi = useMemo(() => opcionBarrasHorizontales(
        porTpi.slice(0, MAXIMO_BARRAS).map(p => ({
            etiqueta: p.codigoProyecto || p.nombre,
            detalle: `${p.codigoProyecto ? `${p.codigoProyecto} · ` : ''}${p.nombre}`,
            valor: Number(p.ipt.toFixed(2)),
            color: COLOR_CLASIFICACION[p.classification],
            clave: p.id,
        })),
        { decimales: 2, referencia: { valor: 1, texto: 'TPI 1' } }
    ), [porTpi]);

    const opcionTrend = useMemo(() => opcionTendencia(
        tendencia.map(t => ({ etiqueta: etiquetaMes(t.label), clave: t.label, valor: t.ipt })),
        { decimales: 2, banda: [0.95, 1.05], nombre: 'TPI' }
    ), [tendencia]);

    const clases = (Object.keys(ETIQUETA_CLASIFICACION) as (keyof typeof ETIQUETA_CLASIFICACION)[]);
    const opcionClasif = useMemo(() => opcionBarrasHorizontales(
        clases.map(c => ({ etiqueta: ETIQUETA_CLASIFICACION[c], valor: performance.classification[c], color: COLOR_CLASIFICACION[c], clave: c })),
        { sufijo: '' }
    ), [performance.classification]); // eslint-disable-line react-hooks/exhaustive-deps

    const opcionAreas = useMemo(() => opcionBarrasHorizontales(
        delays.topAreas.slice(0, 6).map(a => ({ etiqueta: a.name, valor: a.hours, color: COLOR_ESTADO.riesgo, clave: a.name })),
        { sufijo: ' h', decimales: 1 }
    ), [delays.topAreas]);

    const opcionDemoras = useMemo(() => opcionTendencia(
        delays.trend.map(t => ({ etiqueta: etiquetaMes(t.label), clave: t.label, valor: t.hours })),
        { sufijo: ' h', decimales: 1, color: COLOR_ESTADO.riesgo, nombre: 'Horas' }
    ), [delays.trend]);

    const maxBalance = Math.max(1, ...performance.porProyecto.map(p => Math.abs(p.savings)));
    const columnas: ColumnaTabla<RendimientoProyecto>[] = useMemo(() => [
        {
            id: 'proyecto', encabezado: 'Proyecto', ocultable: false,
            valor: p => `${p.codigoProyecto ?? ''} ${p.nombre}`.trim(),
            celda: p => (
                <span className="flex min-w-0 items-baseline gap-1.5">
                    {p.codigoProyecto && <span className="shrink-0 font-mono text-xs text-muted-foreground">{p.codigoProyecto}</span>}
                    <span className="truncate">{p.nombre}</span>
                </span>
            ),
        },
        { id: 'estimadas', encabezado: 'Estimadas', alinear: 'fin', valor: p => p.horasEstimadas, celda: p => `${num(p.horasEstimadas, 1)} h` },
        { id: 'consumidas', encabezado: 'Consumidas', alinear: 'fin', valor: p => p.horasConsumidas, celda: p => `${num(p.horasConsumidas, 1)} h` },
        {
            id: 'balance', encabezado: 'Balance', alinear: 'fin', ancho: 220,
            ayuda: 'Estimadas menos consumidas. Verde: ahorro; rojo: exceso.',
            valor: p => p.savings,
            celda: p => <BarraBalance valor={p.savings} maximo={maxBalance} />,
        },
        { id: 'tpi', encabezado: 'TPI', alinear: 'fin', ayuda: 'Estimadas / consumidas. Más de 1: se usaron menos horas que las estimadas.', valor: p => Number(p.ipt.toFixed(2)), celda: p => tpi(p.ipt) },
        {
            id: 'clasificacion', encabezado: 'Clasificación',
            valor: p => ETIQUETA_CLASIFICACION[p.classification],
            celda: p => <Badge tone={TONO_CLASIFICACION[p.classification]}>{ETIQUETA_CLASIFICACION[p.classification]}</Badge>,
        },
        { id: 'variacion', encabezado: 'Desvío', alinear: 'fin', oculta: true, valor: p => Number(p.variation.toFixed(1)), celda: p => `${conSigno(p.variation, 1)} %` },
    ], [maxBalance]);

    if (filtros.estado === 'fijo') return <ProyectosFijos data={data} onProyecto={id => alternar('proyectoId', id)} />;

    return (
        <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <Tooltip content="TPI ponderado: suma de horas estimadas / suma de consumidas, de los proyectos con horas cargadas. Más de 1: rinde mejor que lo estimado. La flecha compara el último mes con el anterior.">
                    <IndicadorCabecera
                        rotulo="TPI"
                        valor={tpi(kpis.avgIPT)}
                        estado={kpis.avgIPT === 0 ? null : kpis.avgIPT < 0.95 ? 'No Cumple' : 'Cumple'}
                        variacion={varTpi}
                        textoVariacion={varTpi !== null ? conSigno(varTpi, 2) : undefined}
                        tendencia={tendencia.length > 1 ? tendencia.map(t => t.ipt) : undefined}
                        objetivo={1}
                    />
                </Tooltip>
                <Tooltip content="Horas estimadas menos consumidas de los proyectos con horas cargadas. Positivo: ahorro.">
                    <IndicadorCabecera
                        rotulo="Balance de horas"
                        valor={conSigno(kpis.totalSavings)}
                        unidad="h"
                        detalle={kpis.totalSavings >= 0 ? 'de ahorro' : 'de exceso'}
                        estado={kpis.totalSavings === 0 ? null : kpis.totalSavings > 0 ? 'Cumple' : 'No Cumple'}
                    />
                </Tooltip>
                <Tooltip content="Cuánto se pasaron (o no llegaron) las horas consumidas respecto de las estimadas, en todos los proyectos filtrados.">
                    <IndicadorCabecera rotulo="Desvío de horas" valor={`${conSigno(kpis.variation, 1)} %`} detalle="vs. estimadas" estado={kpis.variation > 5 ? 'No Cumple' : null} />
                </Tooltip>
                <IndicadorCabecera rotulo="Proyectos" valor={num(kpis.totalProjects)} detalle={`${num(kpis.activeProjects)} en curso`} />
                <IndicadorCabecera
                    rotulo="En riesgo o atrasados"
                    valor={num(enRiesgo)}
                    estado={enRiesgo > 0 ? 'No Cumple' : null}
                    detalle={enRiesgo > 0 ? `${data.statusDistribution.atrasado} atrasados` : 'ninguno'}
                    onClick={data.statusDistribution.atrasado > 0 ? () => alternarEstado('atrasado') : undefined}
                />
                {indicadores ? (
                    <IndicadorCabecera
                        rotulo="Indicadores"
                        valor={num(indicadores.noCumplen)}
                        detalle={indicadores.noCumplen === 1 ? 'no cumple' : 'no cumplen'}
                        estado={indicadores.noCumplen > 0 ? 'No Cumple' : indicadores.total > 0 ? 'Cumple' : null}
                        onClick={onIrIndicadores}
                    />
                ) : (
                    <IndicadorCabecera rotulo="Personas activas" valor={num(kpis.activeOperatorsCount)} />
                )}
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <PanelGrafico
                    className="lg:col-span-7"
                    titulo="TPI por proyecto"
                    subtitulo={porTpi.length > MAXIMO_BARRAS ? `Los ${MAXIMO_BARRAS} de menor TPI de ${porTpi.length}` : `${porTpi.length} ${porTpi.length === 1 ? 'proyecto' : 'proyectos'} con horas cargadas`}
                    ayuda="Horas estimadas / consumidas de cada proyecto. Rojo: con desvío (menos de 0,95); azul: exacto; verde: eficiente (más de 1,05). Tocá una barra para filtrar por ese proyecto."
                    alto="M"
                    opcion={opcionTpi}
                    vacio={porTpi.length === 0}
                    mensajeVacio="Ningún proyecto tiene horas estimadas y consumidas."
                    onEvents={{ click: (p: { data?: { clave?: string } }) => p.data?.clave && alternar('proyectoId', p.data.clave) }}
                />
                <PanelGrafico
                    className="lg:col-span-5"
                    titulo="Tendencia de TPI"
                    subtitulo="Por mes de alta del proyecto · banda 0,95–1,05"
                    ayuda="TPI ponderado de los proyectos creados cada mes (últimos 6). Tocá un mes para filtrar por ese período."
                    alto="M"
                    opcion={opcionTrend}
                    vacio={tendencia.length === 0}
                    mensajeVacio="Sin meses con proyectos medidos."
                    onEvents={{ click: (p: { data?: { clave?: string } }) => p.data?.clave && alternarMes(p.data.clave) }}
                />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                <PanelGrafico
                    titulo="Clasificación"
                    ayuda="Eficiente: TPI mayor a 1,05. Exacto: entre 0,95 y 1,05. Con desvío: menor a 0,95. Tocá una barra para filtrar."
                    alto="S"
                    opcion={opcionClasif}
                    vacio={porTpi.length === 0}
                    onEvents={{ click: (p: { data?: { clave?: string } }) => p.data?.clave && alternar('clasificacion', p.data.clave) }}
                />
                <ListaRanking
                    titulo="Estado de los proyectos"
                    ayuda="Tocá un estado para filtrar"
                    vacio="Sin proyectos."
                    filas={ESTADOS_PROYECTO.map(e => ({
                        clave: e.id,
                        texto: e.etiqueta,
                        punto: e.punto,
                        contenido: <BarraValor valor={data.statusDistribution[e.id]} maximo={Math.max(1, ...ESTADOS_PROYECTO.map(x => data.statusDistribution[x.id]))} texto={`${data.statusDistribution[e.id]}`} />,
                        activa: filtros.estado === e.id,
                    }))}
                    onFila={alternarEstado}
                    maximo={ESTADOS_PROYECTO.length}
                />
                <ListaRanking
                    titulo="Consumo crítico"
                    ayuda="Horas consumidas / estimadas"
                    vacio="Ningún proyecto en curso con horas estimadas."
                    filas={data.criticalProjects.map(p => ({
                        clave: p.id,
                        texto: p.codigoProyecto ? `${p.codigoProyecto} · ${p.nombre}` : p.nombre,
                        contenido: <BarraAvance porcentaje={p.percentage} tono={p.percentage >= 100 ? 'danger' : p.percentage >= 85 ? 'warning' : 'info'} />,
                        activa: filtros.proyectoId === p.id,
                    }))}
                    onFila={id => alternar('proyectoId', id)}
                />
            </div>

            <DataTable
                etiqueta="Balance de horas por proyecto"
                datos={performance.porProyecto}
                columnas={columnas}
                idFila={p => p.id}
                nombreFila={p => p.nombre}
                unidad={['proyecto', 'proyectos']}
                claveVista="tablero-balance-horas"
                ordenInicial={{ id: 'balance', desc: false }}
                onFila={p => alternar('proyectoId', p.id)}
                filaActiva={filtros.proyectoId || undefined}
                exportar="balance-de-horas"
                vacio={<EmptyState compact title="Sin proyectos medidos" description="Ningún proyecto filtrado tiene horas estimadas y consumidas." />}
            />

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <ListaRanking
                    titulo="Clientes con más proyectos"
                    vacio="Sin proyectos."
                    filas={data.topClients.map(c => ({
                        clave: c.id ?? '',
                        texto: c.name,
                        contenido: <BarraValor valor={c.count} maximo={data.topClients[0]?.count ?? 1} texto={`${c.count}`} />,
                        activa: !!c.id && filtros.clienteId === c.id,
                    }))}
                    onFila={id => id && alternar('clienteId', id)}
                />
                <ListaRanking
                    titulo="Mayor actividad"
                    ayuda="Asignaciones en las planificaciones de los proyectos filtrados."
                    vacio="Sin planificaciones."
                    filas={data.topOperators.map(o => ({
                        clave: o.name,
                        texto: o.name,
                        contenido: <BarraValor valor={o.count} maximo={data.topOperators[0]?.count ?? 1} texto={`${o.count}`} />,
                        activa: filtros.operador === o.name,
                    }))}
                    onFila={n => alternar('operador', n)}
                />
            </div>

            <section className="space-y-3 pt-2" aria-labelledby="demoras-cliente">
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                    <h2 id="demoras-cliente" className="shrink-0 text-sm font-semibold text-foreground">Demoras del cliente</h2>
                    <span className="text-xs text-muted-foreground">Tiempo detenido por causas del cliente, en los proyectos filtrados</span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <IndicadorCabecera rotulo="Horas perdidas" valor={num(delays.totalHours, 1)} unidad="h" estado={delays.totalHours > 0 ? 'En Riesgo' : null} />
                    <Tooltip content="Horas de demora / (horas consumidas + horas de demora).">
                        <IndicadorCabecera rotulo="Impacto en la ejecución" valor={`${num(delays.impactPercent)} %`} />
                    </Tooltip>
                    <IndicadorCabecera rotulo="Eventos registrados" valor={num(delays.totalEvents)} />
                </div>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <PanelGrafico
                        titulo="Demoras por área del cliente"
                        ayuda="Horas de demora por área responsable del cliente. Tocá una barra para filtrar."
                        alto="S"
                        opcion={opcionAreas}
                        vacio={delays.topAreas.length === 0}
                        mensajeVacio="Sin demoras registradas."
                        onEvents={{ click: (p: { data?: { clave?: string } }) => p.data?.clave && alternar('area', p.data.clave) }}
                    />
                    <PanelGrafico
                        titulo="Evolución de las demoras"
                        subtitulo="Horas por mes"
                        alto="S"
                        opcion={opcionDemoras}
                        vacio={delays.trend.length === 0}
                        mensajeVacio="Sin demoras registradas."
                    />
                </div>
            </section>
        </div>
    );
}

/** Proyectos fijos: solo el consumo de horas (no tienen estimación comparable). */
function ProyectosFijos({ data, onProyecto }: { data: ResumenProyectos; onProyecto: (id: string) => void }) {
    const filas = data.performance.hoursConsumption;
    const total = filas.reduce((s, p) => s + (p.horasConsumidas || 0), 0);
    const opcion = useMemo(() => opcionBarrasHorizontales(
        filas.slice(0, 15).map(p => ({ etiqueta: p.codigoProyecto || p.nombre, detalle: p.nombre, valor: p.horasConsumidas || 0, color: COLOR_SERIE, clave: p.id })),
        { sufijo: ' h', decimales: 1 }
    ), [filas]);
    return (
        <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <IndicadorCabecera rotulo="Proyectos fijos" valor={num(filas.length)} />
                <IndicadorCabecera rotulo="Horas consumidas" valor={num(total, 1)} unidad="h" />
                <IndicadorCabecera rotulo="Promedio por proyecto" valor={num(filas.length ? total / filas.length : 0, 1)} unidad="h" />
            </div>
            <PanelGrafico
                titulo="Consumo de horas por proyecto"
                subtitulo={filas.length > 15 ? `Los 15 de mayor consumo de ${filas.length}` : undefined}
                ayuda="Los proyectos fijos no se comparan contra una estimación: se muestra cuánto consumió cada uno."
                alto="L"
                opcion={opcion}
                vacio={filas.length === 0}
                mensajeVacio="No hay proyectos fijos con los filtros elegidos."
                onEvents={{ click: (p: { data?: { clave?: string } }) => p.data?.clave && onProyecto(p.data.clave) }}
            />
        </div>
    );
}

/** Barra divergente de la celda Balance: ahorro a la derecha en verde, exceso a la izquierda en rojo. */
function BarraBalance({ valor, maximo }: { valor: number; maximo: number }) {
    const ancho = `${Math.min(100, (Math.abs(valor) / maximo) * 100) / 2}%`;
    return (
        <span className="flex items-center justify-end gap-2">
            <span className="relative h-2 w-28 shrink-0 rounded-sm bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                <span className="absolute inset-y-0 left-1/2 w-px bg-slate-300 dark:bg-slate-600" />
                <span
                    className={cn('absolute inset-y-0 rounded-sm', valor >= 0 ? 'left-1/2 bg-success-500' : 'right-1/2 bg-danger-500')}
                    style={{ width: ancho }}
                />
            </span>
            <span className={cn('w-16 text-right tabular-nums', valor > 0 ? 'text-success-700 dark:text-success-300' : valor < 0 ? 'text-danger-700 dark:text-danger-300' : 'text-foreground')}>
                {conSigno(valor, 1)} h
            </span>
        </span>
    );
}

function BarraValor({ valor, maximo, texto }: { valor: number; maximo: number; texto: string }) {
    return (
        <span className="flex items-center gap-2">
            <span className="relative h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                <span className="absolute inset-y-0 left-0 rounded-full bg-brand-500" style={{ width: `${Math.min(100, (valor / Math.max(1, maximo)) * 100)}%` }} />
            </span>
            <span className="w-8 text-right text-xs tabular-nums text-foreground">{texto}</span>
        </span>
    );
}

/** Lista corta con una barra por fila; cada fila filtra el tablero. */
function ListaRanking({
    titulo,
    ayuda,
    vacio,
    filas,
    onFila,
    maximo = 5,
}: {
    titulo: string;
    ayuda?: string;
    vacio: string;
    filas: { clave: string; texto: string; contenido: React.ReactNode; activa: boolean; punto?: string }[];
    onFila: (clave: string) => void;
    /** Filas a mostrar (por defecto 5). */
    maximo?: number;
}) {
    return (
        <section className="surface flex flex-col" aria-label={titulo}>
            <header className="flex items-center gap-1.5 px-4 pt-3 pb-1">
                <h2 className="shrink-0 text-[13px] font-semibold text-foreground">{titulo}</h2>
                {ayuda && <span className="min-w-0 truncate text-xs text-muted-foreground">· {ayuda}</span>}
            </header>
            {filas.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-muted-foreground">{vacio}</p>
            ) : (
                <ul className="px-2 pb-2">
                    {filas.slice(0, maximo).map(f => (
                        <li key={f.clave || f.texto}>
                            <button
                                type="button"
                                onClick={() => onFila(f.clave)}
                                aria-pressed={f.activa}
                                className={cn('grid w-full grid-cols-[minmax(0,1fr)_7rem] items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm', f.activa ? 'bg-brand-50 dark:bg-brand-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60')}
                            >
                                <span className="flex min-w-0 items-center gap-1.5">
                                    {f.punto && <span className={cn('h-2 w-2 shrink-0 rounded-full', f.punto)} aria-hidden="true" />}
                                    <span className="truncate text-foreground">{f.texto}</span>
                                </span>
                                {f.contenido}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
