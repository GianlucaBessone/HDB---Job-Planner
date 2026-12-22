'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { Award, Briefcase, ClipboardList, LayoutDashboard, Star } from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { safeApiRequest } from '@/lib/offline';
import { useViewState } from '@/lib/hooks/useViewState';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { useAcceso } from '@/lib/store/useAccessStore';
import { FILTROS_TABLERO_INICIALES, type FiltrosTablero as Filtros, type OpcionesTablero, type ResumenOrdenes, type ResumenProyectos } from '@/lib/dashboard/agregacion';
import type { ResumenIndicadores } from '@/lib/okr/resumen';
import { hoyLocal } from '@/app/okr-kpi/components/planes/formatoPlan';
import { FiltrosTablero } from './FiltrosTablero';
import ProyectosTab from './ProyectosTab';
import OrdenesServicioTab from './OrdenesServicioTab';
import ServiciosTab from './ServiciosTab';
import OperadoresTab from './OperadoresTab';

type Pestania = 'proyectos' | 'ordenes' | 'servicios' | 'operadores';

interface RespuestaTablero {
    filtros: Filtros;
    proyectos: ResumenProyectos;
    ordenes: ResumenOrdenes;
    opciones: OpcionesTablero;
    actualizado: string;
}

async function pedir<T>(url: string): Promise<T> {
    const res = await safeApiRequest(url);
    const cuerpo = await res.json().catch(() => null);
    if (!res.ok) throw new Error(cuerpo?.error || 'No se pudo cargar el tablero.');
    return cuerpo as T;
}

/** Parámetros de la API: solo los filtros con valor. */
function parametros(f: Filtros): string {
    const p = new URLSearchParams();
    if (f.estado && f.estado !== 'active') p.set('estado', f.estado);
    if (f.clienteId) p.set('cliente', f.clienteId);
    if (f.desde) p.set('desde', f.desde);
    if (f.hasta) p.set('hasta', f.hasta);
    if (f.proyectoId) p.set('proyecto', f.proyectoId);
    if (f.clasificacion) p.set('clasificacion', f.clasificacion);
    if (f.operador) p.set('operador', f.operador);
    if (f.area) p.set('area', f.area);
    return p.toString();
}

const ESTADO_INICIAL = { pestania: 'proyectos' as Pestania, ...FILTROS_TABLERO_INICIALES };

export default function DashboardPage() {
    const router = useRouter();
    const { cargado, puede } = useAcceso();
    const [estado, setEstado] = useViewState('tablero-general', ESTADO_INICIAL);
    const { pestania, ...resto } = estado;
    const filtros: Filtros = useMemo(() => ({ ...FILTROS_TABLERO_INICIALES, ...resto }), [JSON.stringify(resto)]); // eslint-disable-line react-hooks/exhaustive-deps
    const cambiar = (c: Partial<Filtros>) => setEstado(c);
    const limpiar = () => setEstado({ ...FILTROS_TABLERO_INICIALES });
    const hoy = hoyLocal();

    const conAcceso = cargado && puede('dashboard.ver');
    const conTablero = conAcceso && (pestania === 'proyectos' || pestania === 'ordenes');
    const { data, error, isLoading, isValidating, mutate } = useSWR<RespuestaTablero>(
        conTablero ? `/api/dashboard/resumen?${parametros(filtros)}` : null,
        pedir,
        { keepPreviousData: true, revalidateOnFocus: false }
    );
    const { data: clientes = [] } = useSWR<{ id: string; nombre: string }[]>(conAcceso ? '/api/clients' : null, pedir, { revalidateOnFocus: false });
    const verIndicadores = cargado && puede('okr.ver');
    const { data: indicadores } = useSWR<ResumenIndicadores>(verIndicadores && pestania === 'proyectos' ? '/api/okr-kpi/resumen' : null, pedir, { revalidateOnFocus: false });

    const registrar = useCommandStore(s => s.registerCommand);
    const quitar = useCommandStore(s => s.unregisterCommand);
    const acciones = useRef({ limpiar });
    useEffect(() => { acciones.current = { limpiar }; });
    useEffect(() => {
        registrar({ id: 'dash-clear', label: 'Limpiar filtros del tablero', category: 'Contextual', keys: ['ctrl', 'l'], action: () => acciones.current.limpiar() });
        return () => quitar('dash-clear');
    }, [registrar, quitar]);

    const resumenIndicadores = indicadores
        ? { noCumplen: indicadores.indicadores.noCumple, total: indicadores.indicadores.total, desvios: indicadores.desviosSinTratar }
        : null;

    return (
        <div className="w-full space-y-4 pb-8">
            <ModuleHeader
                title="Tablero general"
                helpSlug="panel-analisis"
                description="Rendimiento de proyectos, órdenes, servicio al cliente y personas"
                icon={<LayoutDashboard />}
                tabs={[
                    { id: 'proyectos', label: 'Proyectos', icon: <Briefcase /> },
                    { id: 'ordenes', label: 'Órdenes de servicio', icon: <ClipboardList /> },
                    { id: 'servicios', label: 'Servicio al cliente', icon: <Star /> },
                    { id: 'operadores', label: 'Personas', icon: <Award /> },
                ]}
                activeTabId={pestania}
                onTabChange={id => setEstado({ pestania: id as Pestania })}
                className="!mb-0"
            />

            {conTablero && (
                <>
                    <FiltrosTablero
                        filtros={filtros}
                        onCambio={cambiar}
                        clientes={clientes}
                        opciones={data?.opciones ?? null}
                        hoy={hoy}
                        actualizado={data?.actualizado ?? null}
                        actualizando={isValidating}
                        onActualizar={() => mutate()}
                        ocultar={pestania === 'ordenes' ? ['clasificacion', 'area'] : []}
                    />
                    {error && !data ? (
                        <ErrorState title="No se pudo cargar el tablero" description={error.message} onRetry={() => mutate()} />
                    ) : !data || (isLoading && !data) ? (
                        <CargandoTablero />
                    ) : (
                        <div className={isValidating ? 'opacity-70 transition-opacity' : 'transition-opacity'} aria-busy={isValidating}>
                            {pestania === 'proyectos' ? (
                                <ProyectosTab
                                    data={data.proyectos}
                                    filtros={filtros}
                                    onCambio={cambiar}
                                    indicadores={verIndicadores ? resumenIndicadores : null}
                                    onIrIndicadores={() => router.push('/okr-kpi?tab=resumen')}
                                />
                            ) : (
                                <OrdenesServicioTab data={data.ordenes} />
                            )}
                        </div>
                    )}
                </>
            )}

            {conAcceso && pestania === 'servicios' && <ServiciosTab clientes={clientes} hoy={hoy} />}
            {conAcceso && pestania === 'operadores' && <OperadoresTab />}
            {!cargado && <CargandoTablero />}
            {/* La vista ya la bloquea el layout por rol; esto cubre a quien la ve sin la función dashboard.ver. */}
            {cargado && !conAcceso && (
                <EmptyState icon={<LayoutDashboard />} title="No tenés permiso para ver el tablero" description="Pedí que te habiliten la función «Ver panel de análisis» desde Gestión de Usuarios." />
            )}
        </div>
    );
}

function CargandoTablero() {
    return (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando el tablero">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <Skeleton className="h-[290px] rounded-2xl lg:col-span-7" />
                <Skeleton className="h-[290px] rounded-2xl lg:col-span-5" />
            </div>
        </div>
    );
}
