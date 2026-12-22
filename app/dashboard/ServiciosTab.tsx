'use client';

import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import useSWR from 'swr';
import { Star } from 'lucide-react';
import { Actualizado, DataTable, EmptyState, ErrorState, FilterBar, IndicadorCabecera, Skeleton, Tooltip, type ColumnaTabla, type DefinicionFiltro } from '@/components/ui';
import { cn } from '@/lib/cn';
import { safeApiRequest } from '@/lib/offline';
import { useViewState } from '@/lib/hooks/useViewState';
import { etiquetaMes } from '@/lib/dashboard/periodo';
import { COLOR_ESTADO, PALETA_SERIES } from '@/lib/graficos/tema';
import { SelectorPeriodo } from './FiltrosTablero';
import { opcionBarrasHorizontales, opcionLineas } from './graficos';

const PanelGrafico = dynamic(() => import('@/components/ui/PanelGrafico').then(m => m.PanelGrafico), {
    ssr: false,
    loading: () => <Skeleton className="h-[220px] w-full rounded-2xl" />,
});

/** Objetivos de la encuesta: NPS mayor a 50 y promedio de satisfacción (1 a 10) de 8 o más. */
const OBJETIVO_NPS = 50;
const OBJETIVO_CSAT = 8;

interface MetricasServicio {
    total: number;
    nps: { score: number | null; promotores: number; pasivos: number; detractores: number; pctPromo: number; pctDetrac: number; pctPasivos: number };
    promedios: { atencion: number | null; calidad: number | null; tiempo: number | null };
    porMes: { label: string; atencion: number; calidad: number; tiempo: number; nps: number; count: number }[];
    porOperador: FilaOperador[];
}

interface FilaOperador { id: string; nombre: string; atencion: number | null; calidad: number | null; tiempo: number | null; nps: number | null; count: number }

async function pedir<T>(url: string): Promise<T> {
    const res = await safeApiRequest(url);
    const cuerpo = await res.json().catch(() => null);
    if (!res.ok) throw new Error(cuerpo?.error || 'No se pudieron cargar las métricas de servicio.');
    return cuerpo as T;
}

const signo = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v}`);
const nota = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toLocaleString('es-AR', { maximumFractionDigits: 1 }));
const estadoCsat = (v: number | null) => (v === null ? null : v >= OBJETIVO_CSAT ? 'Cumple' : v >= 6 ? 'En Riesgo' : 'No Cumple');
const estadoNps = (v: number | null | undefined) => (v === null || v === undefined ? null : v >= OBJETIVO_NPS ? 'Cumple' : v >= 0 ? 'En Riesgo' : 'No Cumple');
const TEXTO_ESTADO: Record<string, string> = {
    Cumple: 'text-success-700 dark:text-success-300',
    'En Riesgo': 'text-warning-700 dark:text-warning-300',
    'No Cumple': 'text-danger-700 dark:text-danger-300',
};

const FILTROS_INICIALES = { desde: '', hasta: '', clienteId: '', proyectoId: '', operadorId: '' };

/** Servicio al cliente: NPS y satisfacción de la encuesta posterior a la firma de la orden. */
export default function ServiciosTab({ clientes, hoy }: { clientes: { id: string; nombre: string }[]; hoy: string }) {
    const [f, setF] = useViewState('tablero-servicios', FILTROS_INICIALES);
    const { data: operadores = [] } = useSWR<{ id: string; nombreCompleto: string }[]>('/api/operators', pedir, { revalidateOnFocus: false });
    const { data: proyectosCrudos } = useSWR<any>('/api/projects', pedir, { revalidateOnFocus: false });
    const proyectos: { id: string; nombre: string; codigoProyecto?: string | null }[] = Array.isArray(proyectosCrudos) ? proyectosCrudos : proyectosCrudos?.projects ?? [];

    const params = new URLSearchParams();
    if (f.desde) params.set('from', f.desde);
    if (f.hasta) params.set('to', f.hasta);
    if (f.clienteId) params.set('clientId', f.clienteId);
    if (f.proyectoId) params.set('proyectoId', f.proyectoId);
    if (f.operadorId) params.set('operadorId', f.operadorId);
    const { data: m, error, isLoading, isValidating, mutate } = useSWR<MetricasServicio & { actualizado?: string }>(
        `/api/metricas-servicio?${params.toString()}`,
        async (url: string) => ({ ...(await pedir<MetricasServicio>(url)), actualizado: new Date().toISOString() }),
        { keepPreviousData: true, revalidateOnFocus: false }
    );

    const definiciones: DefinicionFiltro[] = useMemo(() => [
        { id: 'cliente', etiqueta: 'Cliente', multiple: false, opciones: clientes.map(c => ({ valor: c.id, etiqueta: c.nombre })) },
        { id: 'proyecto', etiqueta: 'Proyecto', multiple: false, opciones: proyectos.map(p => ({ valor: p.id, etiqueta: p.codigoProyecto ? `${p.codigoProyecto} · ${p.nombre}` : p.nombre })) },
        { id: 'operador', etiqueta: 'Persona', multiple: false, opciones: operadores.map(o => ({ valor: o.id, etiqueta: o.nombreCompleto })) },
    ], [clientes, proyectos, operadores]);
    const valores = { cliente: f.clienteId ? [f.clienteId] : [], proyecto: f.proyectoId ? [f.proyectoId] : [], operador: f.operadorId ? [f.operadorId] : [] };
    const cambiar = (id: string, v: string[]) => {
        const valor = v[0] ?? '';
        if (id === 'cliente') setF({ clienteId: valor });
        else if (id === 'proyecto') setF({ proyectoId: valor });
        else if (id === 'operador') setF({ operadorId: valor });
    };

    const porMes = m?.porMes ?? [];
    const etiquetas = porMes.map(p => etiquetaMes(p.label));
    const opcionDistribucion = useMemo(() => (m ? opcionBarrasHorizontales([
        { etiqueta: 'Promotores (9–10)', valor: m.nps.promotores, color: COLOR_ESTADO.cumple, detalle: `Promotores · ${m.nps.pctPromo} %` },
        { etiqueta: 'Pasivos (7–8)', valor: m.nps.pasivos, color: COLOR_ESTADO.sin_datos, detalle: `Pasivos · ${m.nps.pctPasivos} %` },
        { etiqueta: 'Detractores (0–6)', valor: m.nps.detractores, color: COLOR_ESTADO.no_cumple, detalle: `Detractores · ${m.nps.pctDetrac} %` },
    ]) : undefined), [m]);
    const opcionNps = useMemo(() => opcionLineas(etiquetas, [{ nombre: 'NPS', valores: porMes.map(p => p.nps), color: PALETA_SERIES[0] }], { decimales: 0, referencia: { valor: OBJETIVO_NPS, texto: `Objetivo ${OBJETIVO_NPS}` } }), [porMes]); // eslint-disable-line react-hooks/exhaustive-deps
    const opcionCsat = useMemo(() => opcionLineas(etiquetas, [
        { nombre: 'Atención', valores: porMes.map(p => p.atencion), color: PALETA_SERIES[0] },
        { nombre: 'Calidad', valores: porMes.map(p => p.calidad), color: PALETA_SERIES[4] },
        { nombre: 'Tiempo', valores: porMes.map(p => p.tiempo), color: PALETA_SERIES[6] },
    ], { referencia: { valor: OBJETIVO_CSAT, texto: `Objetivo ${OBJETIVO_CSAT}` }, min: 0, max: 10 }), [porMes]); // eslint-disable-line react-hooks/exhaustive-deps

    const columnas: ColumnaTabla<FilaOperador>[] = useMemo(() => {
        const celdaCsat = (v: number | null) => <span className={cn('tabular-nums', v !== null && TEXTO_ESTADO[estadoCsat(v) as string])}>{nota(v)}</span>;
        return [
            { id: 'nombre', encabezado: 'Persona', ocultable: false, valor: o => o.nombre },
            { id: 'atencion', encabezado: 'Atención', alinear: 'fin', valor: o => o.atencion, celda: o => celdaCsat(o.atencion) },
            { id: 'calidad', encabezado: 'Calidad', alinear: 'fin', valor: o => o.calidad, celda: o => celdaCsat(o.calidad) },
            { id: 'tiempo', encabezado: 'Tiempo', alinear: 'fin', valor: o => o.tiempo, celda: o => celdaCsat(o.tiempo) },
            { id: 'nps', encabezado: 'NPS', alinear: 'fin', ayuda: '% de promotores menos % de detractores.', valor: o => o.nps, celda: o => <span className={cn('tabular-nums font-medium', o.nps !== null && TEXTO_ESTADO[estadoNps(o.nps) as string])}>{signo(o.nps)}</span> },
            { id: 'encuestas', encabezado: 'Encuestas', alinear: 'fin', valor: o => o.count },
        ];
    }, []);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-start gap-2">
                <SelectorPeriodo desde={f.desde} hasta={f.hasta} hoy={hoy} onCambio={r => setF(r)} />
                <FilterBar
                    className="flex-1 min-w-0"
                    filtros={definiciones}
                    valores={valores}
                    onCambio={cambiar}
                    onLimpiar={() => setF({ clienteId: '', proyectoId: '', operadorId: '' })}
                    extra={<Actualizado actualizado={m?.actualizado ?? null} actualizando={isValidating} onActualizar={() => mutate()} />}
                />
            </div>

            {error && !m ? (
                <ErrorState title="No se pudieron cargar las métricas" description={error.message} onRetry={() => mutate()} />
            ) : !m || isLoading ? (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                    {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
                </div>
            ) : m.total === 0 ? (
                <div className="surface">
                    <EmptyState
                        icon={<Star />}
                        title="Sin encuestas en el período"
                        description="Las métricas aparecen cuando los clientes responden la encuesta que reciben al firmar una orden de servicio."
                    />
                </div>
            ) : (
                <div className={cn('space-y-3 transition-opacity', isValidating && 'opacity-70')}>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                        <Tooltip content={`% de promotores (9–10) menos % de detractores (0–6). Objetivo: más de ${OBJETIVO_NPS}.`}>
                            <IndicadorCabecera rotulo="NPS" valor={signo(m.nps.score)} estado={estadoNps(m.nps.score)} detalle={`objetivo ${OBJETIVO_NPS}`} tendencia={porMes.length > 1 ? porMes.map(p => p.nps) : undefined} objetivo={OBJETIVO_NPS} />
                        </Tooltip>
                        <IndicadorCabecera rotulo="Atención" valor={nota(m.promedios.atencion)} unidad="/ 10" estado={estadoCsat(m.promedios.atencion)} />
                        <IndicadorCabecera rotulo="Calidad" valor={nota(m.promedios.calidad)} unidad="/ 10" estado={estadoCsat(m.promedios.calidad)} />
                        <IndicadorCabecera rotulo="Tiempo de respuesta" valor={nota(m.promedios.tiempo)} unidad="/ 10" estado={estadoCsat(m.promedios.tiempo)} />
                        <IndicadorCabecera rotulo="Encuestas" valor={m.total.toLocaleString('es-AR')} detalle="respondidas" />
                    </div>

                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                        <PanelGrafico
                            className="lg:col-span-4"
                            titulo="Distribución del NPS"
                            subtitulo={`${m.total} ${m.total === 1 ? 'respuesta' : 'respuestas'}`}
                            ayuda="Cuántos clientes recomendarían el servicio (promotores), son neutrales (pasivos) o no lo recomendarían (detractores)."
                            alto="M"
                            opcion={opcionDistribucion}
                        />
                        <PanelGrafico
                            className="lg:col-span-4"
                            titulo="Evolución del NPS"
                            subtitulo="Por mes"
                            alto="M"
                            opcion={opcionNps}
                            vacio={porMes.length < 2}
                            mensajeVacio="Hace falta más de un mes con encuestas."
                        />
                        <PanelGrafico
                            className="lg:col-span-4"
                            titulo="Evolución de la satisfacción"
                            subtitulo="Promedio mensual, de 1 a 10"
                            alto="M"
                            opcion={opcionCsat}
                            vacio={porMes.length < 2}
                            mensajeVacio="Hace falta más de un mes con encuestas."
                        />
                    </div>

                    <DataTable
                        etiqueta="Satisfacción por persona"
                        datos={m.porOperador}
                        columnas={columnas}
                        idFila={o => o.id}
                        nombreFila={o => o.nombre}
                        unidad={['persona', 'personas']} genero="f"
                        claveVista="tablero-servicio-personas"
                        ordenInicial={{ id: 'encuestas', desc: true }}
                        onFila={o => setF({ operadorId: f.operadorId === o.id ? '' : o.id })}
                        filaActiva={f.operadorId || undefined}
                        exportar="satisfaccion-por-persona"
                        vacio={<EmptyState compact title="Sin encuestas por persona" />}
                    />
                </div>
            )}
        </div>
    );
}
