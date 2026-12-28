'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { CircleDollarSign, FileSpreadsheet, SlidersHorizontal } from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import {
    Actualizado, Badge, BarraAvance, DataTable, EmptyState, ErrorState, FilterBar, IndicadorCabecera, Skeleton, Tooltip, useFiltros,
    type BadgeTone, type ColumnaTabla, type DefinicionFiltro,
} from '@/components/ui';
import { PanelGrafico } from '@/components/ui/PanelGrafico';
import { showToast } from '@/components/Toast';
import ProjectCostModal from '@/components/projects/ProjectCostModal';
import { pesos } from '@/components/presupuestosServicio/cliente';
import { SelectorPeriodo } from '@/app/dashboard/FiltrosTablero';
import { hoyLocal } from '@/app/okr-kpi/components/planes/formatoPlan';
import { safeApiRequest } from '@/lib/offline';
import { useViewState } from '@/lib/hooks/useViewState';
import { useAcceso } from '@/lib/store/useAccessStore';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { TIPO_PROYECTO_INFO, esTipoProyecto } from '@/lib/proyectos/tipos';
import { ALERTAS, ALERTA_INFO, CONFIANZA_LABEL, enPeriodo, margenPorCliente, totalesPanel, type Confianza, type FilaPanel, type RespuestaPanel } from '@/lib/costos/panel';
import { REFERENCIA_LABEL, estadoLabel, importeCorto } from './etiquetas';
import { exportarExcel } from './excel';
import { clientesMenorMargen, menoresMargenes, opcionClientes, opcionMargenes } from './graficos';
import MargenMinimoDialog from './MargenMinimoDialog';

async function pedir(url: string): Promise<RespuestaPanel> {
    const res = await safeApiRequest(url);
    const cuerpo = await res.json().catch(() => null);
    if (!res.ok) throw new Error(cuerpo?.error || 'No se pudo cargar la rentabilidad.');
    return cuerpo;
}

const pct = (n: number | null) => (n === null ? '—' : `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`);
const plata = (n: number) => (n < 0 ? `-${pesos(-n, 0)}` : pesos(n, 0));
const horas = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })} h`;

const TONO_CONFIANZA: Record<Confianza, BadgeTone> = { completo: 'success', aproximado: 'info', incompleto: 'warning', sin_movimiento: 'neutral' };
const METODO: Record<string, string> = {
    tareas: 'Proyectado según el avance de las tareas',
    horas: 'Proyectado según las horas estimadas. Materiales y otros costos, solo lo cargado',
    previsto: 'Sin avance de tareas: toma lo previsto en el presupuesto, o lo gastado si ya lo pasó',
};
const PERIODO_INICIAL = { desde: '', hasta: '' };

export default function RentabilidadPage() {
    const { cargado, puede } = useAcceso();
    const conAcceso = cargado && puede('proyectos.costos') && (puede('mano_obra.costos_ver') || puede('mano_obra.costos_gestionar'));
    const { data, error, isValidating, mutate } = useSWR<RespuestaPanel>(conAcceso ? '/api/costos/panel' : null, pedir, { keepPreviousData: true, revalidateOnFocus: false });
    const filtros = useFiltros('rentabilidad');
    const [periodo, setPeriodo] = useViewState('rentabilidad-periodo', PERIODO_INICIAL);
    const [abierto, setAbierto] = useState<string | null>(null);
    const [ajustando, setAjustando] = useState(false);
    const hoy = hoyLocal();

    const todas = useMemo(() => data?.filas ?? [], [data]);
    const minimo = data?.margenMinimo ?? 0;
    const { busqueda, valores } = filtros;
    const filas = useMemo(() => todas.filter((f) =>
        enPeriodo(f, periodo.desde, periodo.hasta)
        && coincideBusqueda(busqueda, [f.codigo, f.nombre, f.cliente, f.presupuesto])
        && coincideFiltro(valores.cliente, f.clienteId ?? f.cliente)
        && coincideFiltro(valores.estado, f.estado)
        && coincideFiltro(valores.tipo, f.tipo)
        && coincideFiltro(valores.alerta, f.alertas)
        && coincideFiltro(valores.datos, f.confianza)
    ), [todas, periodo, busqueda, valores]);

    const definiciones: DefinicionFiltro[] = useMemo(() => {
        const clientes = new Map(todas.map((f) => [f.clienteId ?? f.cliente, f.cliente]));
        return [
            { id: 'cliente', etiqueta: 'Cliente', opciones: opcionesDesde(todas, (f) => f.clienteId ?? f.cliente, (v) => clientes.get(v) || 'Sin cliente') },
            { id: 'estado', etiqueta: 'Estado', opciones: opcionesDesde(todas, (f) => f.estado, estadoLabel) },
            { id: 'tipo', etiqueta: 'Tipo', opciones: opcionesDesde(todas, (f) => f.tipo, (v) => (esTipoProyecto(v) ? TIPO_PROYECTO_INFO[v].label : v)) },
            { id: 'alerta', etiqueta: 'Alerta', opciones: ALERTAS.map((a) => ({ valor: a, etiqueta: ALERTA_INFO[a].label, cantidad: todas.filter((f) => f.alertas.includes(a)).length })) },
            { id: 'datos', etiqueta: 'Datos', opciones: opcionesDesde(todas, (f) => f.confianza, (v) => CONFIANZA_LABEL[v as Confianza]) },
        ];
    }, [todas]);

    const t = useMemo(() => totalesPanel(filas), [filas]);
    const barrasProyecto = useMemo(() => menoresMargenes(filas, minimo), [filas, minimo]);
    const barrasCliente = useMemo(() => clientesMenorMargen(margenPorCliente(filas)), [filas]);
    const opcionProyecto = useMemo(() => opcionMargenes(barrasProyecto, minimo), [barrasProyecto, minimo]);
    const opcionCliente = useMemo(() => opcionClientes(barrasCliente), [barrasCliente]);

    const columnas = useMemo(() => columnasPanel(minimo), [minimo]);
    const cerrar = useCallback(() => { setAbierto(null); mutate(); }, [mutate]);
    const limpiar = () => { filtros.limpiar(); setPeriodo(PERIODO_INICIAL); };
    const exportar = () => exportarExcel(filas, hoy).catch(() => showToast('No se pudo generar el Excel', 'error'));

    return (
        <div className="w-full space-y-4 pb-8">
            <ModuleHeader
                title="Rentabilidad de proyectos"
                description="Lo que se cobra, lo que cuesta y lo que deja cada proyecto, sin IVA"
                icon={<CircleDollarSign />}
                actions={data ? [
                    ...(data.puedeConfigurar ? [{ id: 'minimo', label: 'Margen mínimo', icon: <SlidersHorizontal />, onClick: () => setAjustando(true), variant: 'ghost' as const, hideLabelOnMobile: true }] : []),
                    { id: 'excel', label: 'Exportar a Excel', icon: <FileSpreadsheet />, onClick: exportar, variant: 'secondary' as const, disabled: filas.length === 0, hideLabelOnMobile: true },
                ] : []}
                className="!mb-0"
            />

            {cargado && !conAcceso && (
                <EmptyState icon={<CircleDollarSign />} title="No tenés permiso para ver la rentabilidad" description="Hacen falta las funciones «Ver y ajustar costos de proyecto» y «Ver el costo de mano de obra». Se habilitan en Accesos." />
            )}
            {conAcceso && error && !data && <ErrorState title="No se pudo cargar la rentabilidad" description={error.message} onRetry={() => mutate()} />}
            {(!cargado || (conAcceso && !data && !error)) && <Cargando />}

            {conAcceso && data && (
                <>
                    <div className="flex flex-wrap items-start gap-2">
                        <Tooltip content="Proyectos en los que se trabajó durante el período. Los importes son los del proyecto completo.">
                            <SelectorPeriodo desde={periodo.desde} hasta={periodo.hasta} hoy={hoy} onCambio={setPeriodo} />
                        </Tooltip>
                        <FilterBar
                            className="w-full min-w-0 sm:w-auto sm:flex-1"
                            busqueda={busqueda}
                            onBusqueda={filtros.setBusqueda}
                            placeholder="Buscar proyecto o cliente…"
                            filtros={definiciones}
                            valores={valores}
                            onCambio={filtros.setValor}
                            onLimpiar={limpiar}
                            extra={<Actualizado actualizado={data.actualizado} actualizando={isValidating} onActualizar={() => mutate()} />}
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                        <IndicadorCabecera rotulo="Cotizado o a cobrar" valor={importeCorto(t.venta)} />
                        <IndicadorCabecera rotulo="Costo real a la fecha" valor={importeCorto(t.costo)} />
                        <Tooltip content={`Venta menos costo de los proyectos de la lista. ${t.proyectados ? `En ${t.proyectados} en curso con presupuesto se usa el costo proyectado al cierre.` : ''}`}>
                            <IndicadorCabecera
                                rotulo="Margen"
                                valor={pct(t.porcentaje)}
                                estado={t.porcentaje === null ? null : t.porcentaje < 0 ? 'No Cumple' : t.porcentaje * 100 < minimo ? 'En Riesgo' : 'Cumple'}
                                detalle={importeCorto(t.margen)}
                            />
                        </Tooltip>
                        <Tooltip content="Costo final o proyectado al cierre contra el costo previsto al cotizar. Solo proyectos que vienen de un presupuesto.">
                            <IndicadorCabecera
                                rotulo="Desvío del costo previsto"
                                valor={t.desvio ? `${t.desvio.importe > 0 ? '+' : ''}${importeCorto(t.desvio.importe)}` : '—'}
                                estado={t.desvio && t.desvio.importe > 0 ? 'No Cumple' : null}
                                detalle={t.desvio ? `en ${t.desvio.proyectos}` : 'Sin presupuestos'}
                            />
                        </Tooltip>
                        <IndicadorCabecera
                            rotulo="Con alertas"
                            valor={t.conAlertas}
                            estado={t.conAlertas ? 'En Riesgo' : null}
                            detalle={`de ${t.proyectos}`}
                            onClick={() => filtros.setValor('alerta', valores.alerta?.length ? [] : [...ALERTAS])}
                        />
                        <IndicadorCabecera
                            rotulo="Con datos completos"
                            valor={t.completos}
                            detalle={`de ${t.conDatos}`}
                            onClick={() => filtros.setValor('datos', valores.datos?.length ? [] : ['completo'])}
                        />
                    </div>

                    {t.incompletos > 0 && (
                        <p role="status" className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-2.5 text-sm text-warning-800 dark:border-warning-900 dark:bg-warning-950 dark:text-warning-200">
                            {t.incompletos === 1 ? 'A 1 proyecto le faltan costos' : `A ${t.incompletos} proyectos les faltan costos`}: el margen real es menor que el que se ve. La columna Datos dice qué falta en cada uno.
                        </p>
                    )}

                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        <PanelGrafico
                            titulo="Proyectos con menor margen"
                            subtitulo="% de lo cotizado o a cobrar"
                            ayuda="Final en los terminados, proyectado al cierre en los que vienen de un presupuesto y a la fecha en el resto. Tocá una barra para ver los costos."
                            opcion={opcionProyecto}
                            vacio={barrasProyecto.length === 0}
                            onEvents={{ click: (p) => p.data?.clave && setAbierto(p.data.clave) }}
                        />
                        <PanelGrafico
                            titulo="Clientes que menos margen dejan"
                            subtitulo="En pesos, sin IVA"
                            ayuda="Suma del margen de los proyectos de la lista. Tocá una barra para filtrar por ese cliente."
                            opcion={opcionCliente}
                            vacio={barrasCliente.length === 0}
                            onEvents={{ click: (p) => p.data?.clave && filtros.setValor('cliente', [p.data.clave]) }}
                        />
                    </div>

                    {data.facturasPendientes && data.facturasPendientes.cantidad > 0 && (
                        <p className="text-sm text-muted-foreground">
                            {data.facturasPendientes.cantidad === 1 ? 'Hay 1 factura' : `Hay ${data.facturasPendientes.cantidad.toLocaleString('es-AR')} facturas`} de proveedores sin asignar, por {plata(data.facturasPendientes.importe)} sin IVA. Si alguna es de un proyecto, su costo puede estar incompleto.{' '}
                            <Link href="/administracion/gastos?tab=proyectos" className="text-primary hover:underline">Asignar facturas</Link>
                        </p>
                    )}

                    <DataTable
                        etiqueta="Rentabilidad por proyecto"
                        datos={filas}
                        columnas={columnas}
                        idFila={(f) => f.id}
                        unidad={['proyecto', 'proyectos']}
                        claveVista="rentabilidad"
                        altoMaximo="75vh"
                        ordenInicial={{ id: 'margenPct' }}
                        onFila={(f) => setAbierto(f.id)}
                        filaActiva={abierto}
                        detalle={(f) => <DetalleRubros fila={f} />}
                        nombreDetalle={(f) => `detalle por rubro de ${f.nombre}`}
                        nombreFila={(f) => f.nombre}
                    />
                </>
            )}

            {abierto && <ProjectCostModal projectId={abierto} onClose={cerrar} />}
            {ajustando && data && <MargenMinimoDialog actual={data.margenMinimo} onClose={() => setAjustando(false)} onGuardado={() => mutate()} />}
        </div>
    );
}

const sinDato = <span className="text-muted-foreground">—</span>;
const importe = (n: number | null) => (n === null ? sinDato : <span className="whitespace-nowrap">{plata(n)}</span>);

function columnasPanel(minimo: number): ColumnaTabla<FilaPanel>[] {
    const sinMov = (f: FilaPanel) => f.confianza === 'sin_movimiento';
    // Primero la conclusión (margen, alertas y qué tan confiable es); después, de dónde sale
    return [
        {
            id: 'proyecto', encabezado: 'Proyecto', ocultable: false,
            valor: (f) => `${f.codigo ?? ''} ${f.nombre}`.trim(),
            celda: (f) => (
                <span className="flex min-w-0 max-w-[170px] items-baseline sm:max-w-[260px] gap-1.5" title={f.nombre}>
                    {f.codigo && <span className="shrink-0 font-mono text-xs text-muted-foreground">{f.codigo}</span>}
                    <span className="truncate">{f.nombre}</span>
                </span>
            ),
        },
        {
            id: 'margenPct', encabezado: 'Margen', alinear: 'fin', ayuda: 'Final en los terminados, proyectado al cierre con presupuesto, a la fecha en el resto.',
            valor: (f) => (sinMov(f) ? null : f.referencia.porcentaje),
            celda: (f) => {
                const p = f.referencia.porcentaje;
                if (sinMov(f) || p === null) return sinDato;
                const tono = p < 0 ? 'text-danger-700 dark:text-danger-300' : p * 100 < minimo ? 'text-warning-700 dark:text-warning-300' : '';
                return (
                    <span className="whitespace-nowrap">
                        <span className={`font-medium ${tono}`}>{pct(p)}</span>
                        <span className="block text-[11px] leading-3 text-muted-foreground">{REFERENCIA_LABEL[f.referencia.tipo]}</span>
                    </span>
                );
            },
        },
        {
            id: 'alertas', encabezado: 'Alertas', valor: (f) => f.alertas.length || null, ayuda: 'La más grave primero.',
            celda: (f) => (f.alertas.length ? (
                <span className="flex items-center gap-1 whitespace-nowrap" title={f.alertas.map((a) => ALERTA_INFO[a].label).join(', ')}>
                    <Badge tone={ALERTA_INFO[f.alertas[0]].tono}>{ALERTA_INFO[f.alertas[0]].label}</Badge>
                    {f.alertas.length > 1 && <span className="text-xs text-muted-foreground">+{f.alertas.length - 1}</span>}
                </span>
            ) : sinDato),
        },
        {
            id: 'datos', encabezado: 'Datos', valor: (f) => CONFIANZA_LABEL[f.confianza], ayuda: 'Si faltan costos, el margen real es menor. El detalle está en la flecha de la fila.',
            celda: (f) => <span title={f.motivos.join('. ') || undefined}><Badge tone={TONO_CONFIANZA[f.confianza]}>{CONFIANZA_LABEL[f.confianza]}</Badge></span>,
        },
        { id: 'cliente', encabezado: 'Cliente', valor: (f) => f.cliente, celda: (f) => <span className="block max-w-[140px] truncate" title={f.cliente}>{f.cliente || sinDato}</span> },
        { id: 'venta', encabezado: 'A cobrar', alinear: 'fin', ayuda: 'Lo cotizado o, sin presupuesto, las horas y materiales a precio de venta.', valor: (f) => f.venta, celda: (f) => importe(f.venta) },
        {
            id: 'costo', encabezado: 'Costo real', alinear: 'fin', valor: (f) => f.costo,
            celda: (f) => <span className={f.alertas.includes('supera_previsto') ? 'whitespace-nowrap text-danger-700 dark:text-danger-300' : 'whitespace-nowrap'}>{plata(f.costo)}</span>,
        },
        { id: 'previsto', encabezado: 'Costo previsto', alinear: 'fin', ayuda: 'Costo que se esperaba al cotizar.', valor: (f) => f.previsto, celda: (f) => importe(f.previsto) },
        {
            id: 'proyectado', encabezado: 'Al cierre', alinear: 'fin', ayuda: 'Costo proyectado al terminar, en las obras en curso.', valor: (f) => f.proyeccion?.costo,
            celda: (f) => (f.proyeccion ? <span title={METODO[f.proyeccion.metodo]}>{importe(f.proyeccion.costo)}</span> : sinDato),
        },
        { id: 'margen', encabezado: 'Margen $', alinear: 'fin', valor: (f) => (sinMov(f) ? null : f.referencia.margen), celda: (f) => (sinMov(f) ? sinDato : importe(f.referencia.margen)) },
        {
            id: 'horas', encabezado: 'Horas', alinear: 'fin', ayuda: 'Reales y, si hay, previstas.', valor: (f) => f.horas,
            celda: (f) => (
                <span className="whitespace-nowrap">
                    <span className={f.alertas.includes('horas_excedidas') ? 'text-warning-700 dark:text-warning-300' : undefined}>{horas(f.horas)}</span>
                    {f.horasPrevistas > 0 && <span className="text-xs text-muted-foreground"> de {horas(f.horasPrevistas)}</span>}
                </span>
            ),
        },
        { id: 'avance', encabezado: 'Avance', ayuda: 'Tareas completadas, pesadas por sus horas.', valor: (f) => f.avance, celda: (f) => (f.avance === null ? sinDato : <BarraAvance porcentaje={f.avance * 100} tono="info" />) },
        { id: 'estado', encabezado: 'Estado', valor: (f) => estadoLabel(f.estado) },
        { id: 'margenPrevisto', encabezado: 'Margen previsto', alinear: 'fin', oculta: true, valor: (f) => f.margenPrevisto, celda: (f) => pct(f.margenPrevisto) },
    ];
}

/** Detalle de la fila: la cuenta por rubro, todas las alertas y qué datos faltan. */
function DetalleRubros({ fila: f }: { fila: FilaPanel }) {
    return (
        <div className="flex flex-col gap-4 px-4 py-3 md:flex-row md:gap-8">
            {f.rubros.length > 0 && (
                <table className="w-full max-w-xl text-[13px]">
                    <thead>
                        <tr className="text-left text-xs text-muted-foreground">
                            <th className="py-1 font-medium">Rubro</th>
                            <th className="py-1 text-right font-medium">A cobrar</th>
                            {f.previsto !== null && <th className="py-1 text-right font-medium">Costo previsto</th>}
                            <th className="py-1 text-right font-medium">Costo real</th>
                        </tr>
                    </thead>
                    <tbody>
                        {f.rubros.map((r) => (
                            <tr key={r.id} className="border-t border-border tabular-nums">
                                <td className="py-1.5">{r.label}</td>
                                <td className="py-1.5 text-right">{importe(r.venta)}</td>
                                {f.previsto !== null && <td className="py-1.5 text-right">{importe(r.previsto)}</td>}
                                <td className="py-1.5 text-right">{importe(r.costo)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <div className="space-y-2 text-[13px]">
                {f.alertas.length > 0 && <p className="flex flex-wrap gap-1">{f.alertas.map((a) => <Badge key={a} tone={ALERTA_INFO[a].tono}>{ALERTA_INFO[a].label}</Badge>)}</p>}
                {f.proyeccion && <p className="text-muted-foreground">Costo al cierre: <span className="font-medium text-foreground">{plata(f.proyeccion.costo)}</span>. {METODO[f.proyeccion.metodo]}.</p>}
                {f.motivos.length > 0 ? (
                    <ul className="list-disc space-y-0.5 pl-4">{f.motivos.map((m) => <li key={m}>{m}</li>)}</ul>
                ) : <p className="text-muted-foreground">No falta ningún dato que el sistema pueda detectar.</p>}
            </div>
        </div>
    );
}

function Cargando() {
    return (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando la rentabilidad">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
            </div>
            <Skeleton className="h-[290px] rounded-2xl" />
        </div>
    );
}
