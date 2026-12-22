'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { ClipboardCheck, PenLine } from 'lucide-react';
import { Actualizado, Button, DataTable, EmptyState, ErrorState, IndicadorCabecera, Skeleton, type ColumnaTabla, type PersonaOpcion } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { cn } from '@/lib/cn';
import { useAcceso } from '@/lib/store/useAccessStore';
import type { FilaMatriz, ResumenIndicadores } from '@/lib/okr/resumen';
import type { KpiFila, PlanFila } from '@/lib/okr/tipos';
import { textoDesvioKpi } from './planes/formatoPlan';
import PlanFormulario from './planes/PlanFormulario';
import { FILTROS_KPI } from './KpiTab';

type Respuesta = ResumenIndicadores & { actualizado: string };

async function pedir<T>(url: string): Promise<T> {
    const res = await fetch(url);
    const cuerpo = await res.json().catch(() => null);
    if (!res.ok) throw new Error(cuerpo?.error || 'No se pudo cargar el resumen.');
    return cuerpo as T;
}

const ESTADOS = [
    { id: 'cumple', valor: 'Cumple', etiqueta: 'Cumple', barra: 'bg-success-500', texto: 'text-success-700 dark:text-success-300' },
    { id: 'enRiesgo', valor: 'En Riesgo', etiqueta: 'En riesgo', barra: 'bg-warning-500', texto: 'text-warning-700 dark:text-warning-300' },
    { id: 'noCumple', valor: 'No Cumple', etiqueta: 'No cumple', barra: 'bg-danger-500', texto: 'text-danger-700 dark:text-danger-300' },
    { id: 'sinDatos', valor: '', etiqueta: 'Sin datos', barra: 'bg-slate-300 dark:bg-slate-600', texto: 'text-muted-foreground' },
] as const;

/**
 * Resumen de Objetivos e indicadores: qué está fuera de objetivo, qué falta registrar y qué planes
 * vencieron, con el acceso directo a cada cosa. Reemplaza al Tablero estratégico.
 */
export default function ResumenTab({
    isActive,
    onIrA,
    onIrAIndicadores,
    onIrAPlanes,
}: {
    isActive: boolean;
    onIrA: (tab: 'okr' | 'planes') => void;
    /** Abre Indicadores con estos filtros (ids de filtro de la pestaña). */
    onIrAIndicadores: (valores: Record<string, string[]>) => void;
    onIrAPlanes: (planId?: string) => void;
}) {
    const router = useRouter();
    const { puede } = useAcceso();
    const puedeGestionar = puede('okr.gestionar');
    const { data, error, isLoading, isValidating, mutate } = useSWR<Respuesta>(isActive ? '/api/okr-kpi/resumen' : null, pedir, { revalidateOnFocus: false, keepPreviousData: true });
    const { data: personasCrudas } = useSWR<(PersonaOpcion & { activo?: boolean })[]>(isActive && puedeGestionar ? '/api/operators' : null, pedir, { revalidateOnFocus: false });
    const personas = useMemo(() => (Array.isArray(personasCrudas) ? personasCrudas : []).filter(p => p.activo !== false), [personasCrudas]);
    const [nuevoPlan, setNuevoPlan] = useState<KpiFila | null>(null);

    const activos = { estado: ['Activo'] };
    const columnas: ColumnaTabla<FilaMatriz>[] = useMemo(() => {
        const celda = (f: FilaMatriz, e: (typeof ESTADOS)[number]) => {
            const n = f[e.id];
            if (n === 0) return <span className="text-muted-foreground">0</span>;
            return (
                <button
                    type="button"
                    className={cn('tabular-nums font-medium hover:underline', e.texto)}
                    onClick={() => onIrAIndicadores({ ...activos, area: [f.area?.id ?? ''], cumplimiento: [e.valor] })}
                    aria-label={`${n} ${e.etiqueta.toLowerCase()} en ${f.area?.nombre ?? 'Sin área'}`}
                >
                    {n}
                </button>
            );
        };
        return [
            { id: 'area', encabezado: 'Área', ocultable: false, valor: f => f.area?.nombre ?? 'Sin área' },
            ...ESTADOS.map(e => ({ id: e.id, encabezado: e.etiqueta, alinear: 'fin' as const, ancho: 96, valor: (f: FilaMatriz) => f[e.id], celda: (f: FilaMatriz) => celda(f, e) })),
            { id: 'total', encabezado: 'Total', alinear: 'fin', ancho: 72, valor: f => f.total },
            {
                id: 'distribucion', encabezado: 'Distribución', ancho: 180, ordenable: false, exportable: false,
                celda: f => (
                    <span className="flex h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                        {ESTADOS.map(e => (f[e.id] > 0 ? <span key={e.id} className={e.barra} style={{ width: `${(f[e.id] / Math.max(1, f.total)) * 100}%` }} /> : null))}
                    </span>
                ),
            },
        ];
    }, [onIrAIndicadores]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!isActive && !data) return null;
    if (error && !data) return <ErrorState title="No se pudo cargar el resumen" description={error.message} onRetry={() => mutate()} />;
    if (!data || isLoading) {
        return (
            <div className="space-y-3" aria-busy="true" aria-label="Cargando el resumen">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                    {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
                </div>
                <Skeleton className="h-48 rounded-2xl" />
            </div>
        );
    }

    const r = data;
    const ind = r.indicadores;
    return (
        <div className={cn('space-y-3 transition-opacity', isValidating && 'opacity-70')}>
            <div className="flex items-center justify-end">
                <Actualizado actualizado={r.actualizado} actualizando={isValidating} onActualizar={() => mutate()} />
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <IndicadorCabecera
                    rotulo="Objetivos activos"
                    valor={r.objetivos.activos}
                    detalle={r.objetivos.avancePromedio !== null ? `avance prom. ${r.objetivos.avancePromedio} %` : 'sin avance medido'}
                    estado={r.objetivos.requierenAtencion > 0 ? 'En Riesgo' : null}
                    onClick={() => onIrA('okr')}
                />
                <IndicadorCabecera
                    rotulo="Indicadores que cumplen"
                    valor={`${ind.cumple}`}
                    unidad={`de ${ind.total}`}
                    detalle={ind.noCumple > 0 ? `${ind.noCumple} no ${ind.noCumple === 1 ? 'cumple' : 'cumplen'}` : undefined}
                    estado={ind.total === 0 ? null : ind.noCumple > 0 ? 'No Cumple' : ind.enRiesgo > 0 ? 'En Riesgo' : 'Cumple'}
                    onClick={() => onIrAIndicadores(ind.noCumple > 0 ? { ...activos, cumplimiento: ['No Cumple'] } : activos)}
                />
                <IndicadorCabecera
                    rotulo="Pendientes de registrar"
                    valor={r.pendientes}
                    detalle={r.pendientes === 1 ? 'indicador manual' : 'indicadores manuales'}
                    estado={r.pendientes > 0 ? 'En Riesgo' : null}
                    onClick={() => onIrAIndicadores({ [FILTROS_KPI.pendientes]: ['si'] })}
                />
                <IndicadorCabecera
                    rotulo="Desvíos sin tratar"
                    valor={r.desviosSinTratar}
                    detalle="sin plan de acción"
                    estado={r.desviosSinTratar > 0 ? 'No Cumple' : null}
                    onClick={() => onIrAIndicadores({ [FILTROS_KPI.desvio]: ['si'] })}
                />
                <IndicadorCabecera
                    rotulo="Planes vencidos"
                    valor={r.planesVencidos}
                    detalle={`${r.planesAbiertos} abiertos${r.planesPorVerificar > 0 ? ` · ${r.planesPorVerificar} por verificar` : ''}`}
                    estado={r.planesVencidos > 0 ? 'No Cumple' : null}
                    onClick={() => onIrA('planes')}
                />
                <IndicadorCabecera
                    rotulo="Automáticos con error"
                    valor={r.conError}
                    detalle={r.desactualizados > 0 ? `${r.desactualizados} sin actualizar` : 'al día'}
                    estado={r.conError > 0 ? 'No Cumple' : null}
                    onClick={() => onIrAIndicadores({ [FILTROS_KPI.fallas]: ['si'] })}
                />
            </div>

            <DataTable
                etiqueta="Indicadores por área"
                datos={r.matriz}
                columnas={columnas}
                idFila={f => f.area?.id ?? 'sin-area'}
                nombreFila={f => f.area?.nombre ?? 'Sin área'}
                unidad={['área', 'áreas']}
                genero="f"
                onFila={f => onIrAIndicadores({ ...activos, area: [f.area?.id ?? ''] })}
                exportar="indicadores-por-area"
                resumen={<span className="text-xs text-muted-foreground">Indicadores activos por área y cumplimiento del último período. Tocá un número para ver esos indicadores.</span>}
                vacio={<EmptyState compact title="Sin indicadores activos" description="Cuando haya indicadores activos, acá se ve cuántos cumplen en cada área." />}
            />

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <Lista
                    titulo="Desvíos sin tratar"
                    total={r.totales.desvios}
                    vacio="Todos los desvíos tienen un plan de acción."
                    onVerTodos={() => onIrAIndicadores({ [FILTROS_KPI.desvio]: ['si'] })}
                    filas={r.listas.desvios.map(k => ({
                        id: k.id,
                        codigo: k.codigoKpi,
                        texto: k.nombre,
                        detalle: k.desvio ? textoDesvioKpi(k.desvio, k) : '',
                        tono: 'danger' as const,
                        accion: puedeGestionar ? (
                            <Button size="sm" variant="secondary" icon={<ClipboardCheck />} onClick={() => setNuevoPlan(k)} aria-label={`Crear plan de acción para ${k.codigoKpi}`}>Crear plan</Button>
                        ) : null,
                        onAbrir: () => router.push(`/okr-kpi?tab=kpi&kpi=${k.id}`),
                    }))}
                />
                <Lista
                    titulo="Pendientes de registrar"
                    total={r.totales.pendientes}
                    vacio="Todos los indicadores manuales están al día."
                    onVerTodos={() => onIrAIndicadores({ [FILTROS_KPI.pendientes]: ['si'] })}
                    accionTitulo={puedeGestionar && r.totales.pendientes > 0 ? (
                        <Button size="sm" variant="tonal" icon={<PenLine />} onClick={() => router.push('/okr-kpi/registrar')}>Registrar valores</Button>
                    ) : null}
                    filas={r.listas.pendientes.map(k => ({
                        id: k.id,
                        codigo: k.codigoKpi,
                        texto: k.nombre,
                        detalle: `Falta ${k.pendiente?.etiqueta ?? ''}${k.faltantes > 1 ? ` y ${k.faltantes - 1} ${k.faltantes - 1 === 1 ? 'período anterior' : 'períodos anteriores'}` : ''}${k.responsableCarga ? ` · ${k.responsableCarga.nombreCompleto}` : ''}`,
                        tono: 'warning' as const,
                        onAbrir: () => router.push(`/okr-kpi?tab=kpi&kpi=${k.id}`),
                    }))}
                />
                <Lista
                    titulo="Planes vencidos"
                    total={r.totales.planesVencidos}
                    vacio="Ningún plan abierto pasó su fecha de compromiso."
                    onVerTodos={() => onIrA('planes')}
                    filas={r.listas.planesVencidos.map((p: PlanFila) => ({
                        id: p.id,
                        codigo: p.kpi.codigoKpi,
                        texto: p.accion,
                        detalle: `${p.vencimiento.texto} · avance ${p.avance} %${p.responsable ? ` · ${p.responsable.nombreCompleto}` : ''}`,
                        tono: 'danger' as const,
                        accion: <Button size="sm" variant="ghost" onClick={() => onIrAPlanes(p.id)} aria-label={`Actualizar el avance del plan de ${p.kpi.codigoKpi}`}>Actualizar avance</Button>,
                        onAbrir: () => onIrAPlanes(p.id),
                    }))}
                />
                <Lista
                    titulo="Automáticos con error"
                    total={r.totales.conError}
                    vacio="Todos los indicadores automáticos se actualizaron bien."
                    onVerTodos={() => onIrAIndicadores({ [FILTROS_KPI.fallas]: ['si'] })}
                    filas={r.listas.conError.map(k => ({
                        id: k.id,
                        codigo: k.codigoKpi,
                        texto: k.nombre,
                        detalle: k.actualizacion?.error ?? 'La última actualización falló.',
                        tono: 'danger' as const,
                        accion: <Button size="sm" variant="ghost" onClick={() => router.push(`/okr-kpi?tab=kpi&kpi=${k.id}`)} aria-label={`Ver el error de ${k.codigoKpi}`}>Ver error</Button>,
                        onAbrir: () => router.push(`/okr-kpi?tab=kpi&kpi=${k.id}`),
                    }))}
                />
            </div>

            {puedeGestionar && (
                <PlanFormulario
                    abierto={!!nuevoPlan}
                    kpi={nuevoPlan}
                    personas={personas}
                    onCerrar={() => setNuevoPlan(null)}
                    onGuardado={p => {
                        setNuevoPlan(null);
                        showToast(`Plan de acción de ${p.kpi.codigoKpi} creado${p.responsable ? `: responsable ${p.responsable.nombreCompleto}` : ''}`);
                        mutate();
                    }}
                />
            )}
        </div>
    );
}

const PUNTO = { danger: 'bg-danger-500', warning: 'bg-warning-500' } as const;

/** Lista corta con acción por fila; "Ver todos" cuando hay más de los que se muestran. */
function Lista({
    titulo,
    total,
    vacio,
    filas,
    onVerTodos,
    accionTitulo,
}: {
    titulo: string;
    total: number;
    vacio: string;
    filas: { id: string; codigo: string; texto: string; detalle: string; tono: keyof typeof PUNTO; accion?: React.ReactNode; onAbrir: () => void }[];
    onVerTodos: () => void;
    accionTitulo?: React.ReactNode;
}) {
    return (
        <section className="surface flex flex-col" aria-label={titulo}>
            <header className="flex items-center gap-2 border-b border-border px-4 py-2">
                <h2 className="text-[13px] font-semibold text-foreground">{titulo}</h2>
                <span className="text-xs tabular-nums text-muted-foreground">{total}</span>
                <span className="ml-auto flex items-center gap-1">
                    {accionTitulo}
                    {total > filas.length && (
                        <button type="button" onClick={onVerTodos} className="btn btn-ghost btn-sm">Ver los {total}</button>
                    )}
                </span>
            </header>
            {filas.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-muted-foreground">{vacio}</p>
            ) : (
                <ul className="divide-y divide-border">
                    {filas.map(f => (
                        <li key={f.id} className="flex items-center gap-3 px-4 py-2">
                            <span className={cn('h-2 w-2 shrink-0 rounded-full', PUNTO[f.tono])} aria-hidden="true" />
                            <button type="button" onClick={f.onAbrir} className="min-w-0 flex-1 text-left">
                                <span className="flex min-w-0 items-baseline gap-1.5">
                                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{f.codigo}</span>
                                    <span className="truncate text-sm text-foreground hover:underline">{f.texto}</span>
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">{f.detalle}</span>
                            </button>
                            {f.accion}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
