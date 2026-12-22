'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, ClipboardCheck, ClipboardList, Eye, Gauge, Pencil, Plus, RotateCcw, TrendingUp } from 'lucide-react';
import {
    Badge, BarraAvance, Button, DataTable, Dialog, EmptyState, FilterBar, MenuAcciones, useFiltros,
    type AccionMenu, type ColumnaTabla, type DefinicionFiltro, type PersonaOpcion,
} from '@/components/ui';
import { showToast } from '@/components/Toast';
import { cn } from '@/lib/cn';
import { useAcceso } from '@/lib/store/useAccessStore';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { ETIQUETA_PRIORIDAD as PRIORIDAD, type PrioridadPlan } from '@/lib/okr/planes';
import type { KpiFila, PlanFila } from '@/lib/okr/tipos';
import { fechaCorta, fechaHora } from './okr/formato';
import PlanFormulario from './planes/PlanFormulario';
import DetallePlan from './planes/DetallePlan';
import { AvanceDialog, CierreDialog, EficaciaDialog } from './planes/AccionesPlan';
import { CLASE_VENCIMIENTO, ETIQUETA_VENCIMIENTO, TONO_ESTADO_PLAN, TONO_PRIORIDAD, eficaciaDe, textoDesvioKpi, textoRegistro } from './planes/formatoPlan';

const MIOS = 'mios';
const ETIQUETA_EFICACIA: Record<string, string> = { Pendiente: 'Por verificar', Eficaz: 'Eficaz', Ineficaz: 'No eficaz' };

/**
 * Planes de acción de indicadores: el seguimiento de los desvíos. Cada plan nace de un indicador que no cumple, tiene
 * responsable y compromiso, registra su avance, se cierra con un resultado y después se verifica su eficacia con los
 * períodos siguientes. Son tareas (P31): el responsable también los ve en Mis tareas.
 */
export default function PlanesAccionTab({ user, isActive = true }: { user?: { id?: string } | null; isActive?: boolean }) {
    const { puede } = useAcceso();
    const puedeGestionar = puede('okr.gestionar');
    const router = useRouter();

    const [planes, setPlanes] = useState<PlanFila[]>([]);
    const [kpis, setKpis] = useState<KpiFila[]>([]);
    const [personas, setPersonas] = useState<PersonaOpcion[]>([]);
    const [cargando, setCargando] = useState(true);
    const [cargado, setCargado] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const filtros = useFiltros('planes-lista', { estado: ['Pendiente', 'En Curso'] });
    const [detalle, setDetalle] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const [formulario, setFormulario] = useState<{ plan: PlanFila | null; kpi: KpiFila | null } | null>(null);
    const [avance, setAvance] = useState<PlanFila | null>(null);
    const [cierre, setCierre] = useState<PlanFila | null>(null);
    const [eficacia, setEficacia] = useState<PlanFila | null>(null);
    const [verDesvios, setVerDesvios] = useState(false);

    const cargarKpis = useCallback(async () => {
        const r = await fetch('/api/okr-kpi/kpi');
        if (r.ok) setKpis(await r.json());
    }, []);

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(null);
        try {
            const [rPlanes, rKpi, rPersonas] = await Promise.all([fetch('/api/okr-kpi/planes-accion'), fetch('/api/okr-kpi/kpi'), fetch('/api/operators')]);
            if (!rPlanes.ok) throw new Error((await rPlanes.json().catch(() => null))?.error || 'No se pudieron leer los planes de acción');
            setPlanes(await rPlanes.json());
            if (rKpi.ok) setKpis(await rKpi.json());
            if (rPersonas.ok) {
                const lista = await rPersonas.json();
                if (Array.isArray(lista)) setPersonas(lista.filter((p: { activo?: boolean }) => p.activo !== false));
            }
            setCargado(true);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudieron leer los planes de acción');
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        if (isActive && !cargado) cargar();
    }, [isActive, cargado, cargar]);

    // ?plan=<id> (desde un aviso, Mis tareas o el detalle de un indicador) abre el detalle.
    const planParam = useSearchParams().get('plan');
    useEffect(() => {
        if (planParam) setDetalle(planParam);
    }, [planParam]);

    /** Reemplaza la fila del plan y refresca el detalle; los desvíos sin tratar pueden cambiar. */
    const ponerPlan = (p: PlanFila, mensaje?: string) => {
        setPlanes(lista => (lista.some(x => x.id === p.id) ? lista.map(x => (x.id === p.id ? p : x)) : [p, ...lista]));
        setVersion(v => v + 1);
        if (mensaje) showToast(mensaje);
        cargarKpis();
    };

    const esResponsable = (p: PlanFila) => !!user?.id && p.responsable?.id === user.id;
    const puedeAvanzar = (p: PlanFila) => p.estado !== 'Cerrado' && (puedeGestionar || esResponsable(p));

    const reabrir = async (p: PlanFila) => {
        try {
            const r = await fetch(`/api/okr-kpi/planes-accion/${p.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reabrir: true }) });
            const json = await r.json().catch(() => null);
            if (!r.ok) return showToast(json?.error || 'No se pudo reabrir el plan', 'error');
            ponerPlan(json, 'Plan reabierto');
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
        }
    };

    const kpiDe = (p: PlanFila) => kpis.find(k => k.id === p.kpi.id) ?? null;
    const verIndicador = (kpiId: string) => router.push(`/okr-kpi?tab=kpi&kpi=${kpiId}`);
    const nuevoPara = (k: KpiFila | null) => setFormulario({ plan: null, kpi: k });

    // ── Filtros ────────────────────────────────────────────────────────────
    const situacion = (p: PlanFila) => (p.estado === 'Cerrado' ? '' : p.vencimiento.estado);
    const definiciones: DefinicionFiltro[] = useMemo(() => {
        const areasN = new Map(planes.filter(p => p.kpi.area).map(p => [p.kpi.area!.id, p.kpi.area!.nombre]));
        const kpiN = new Map(planes.map(p => [p.kpi.id, `${p.kpi.codigoKpi} · ${p.kpi.nombre}`]));
        const personasN = new Map(planes.filter(p => p.responsable).map(p => [p.responsable!.id, p.responsable!.nombreCompleto]));
        const abiertos = planes.filter(p => p.estado !== 'Cerrado');
        return [
            { id: 'estado', etiqueta: 'Estado', opciones: opcionesDesde(planes, p => p.estado) },
            { id: 'vencimiento', etiqueta: 'Compromiso', opciones: opcionesDesde(abiertos, situacion, e => ETIQUETA_VENCIMIENTO[e] ?? e) },
            { id: 'eficacia', etiqueta: 'Eficacia', opciones: opcionesDesde(planes.filter(p => p.eficacia), p => p.eficacia ?? '', e => ETIQUETA_EFICACIA[e] ?? e) },
            { id: 'area', etiqueta: 'Área', opciones: opcionesDesde(planes, p => p.kpi.area?.id ?? '', id => (id ? areasN.get(id) ?? 'Área' : 'Sin área')) },
            { id: 'responsable', etiqueta: 'Responsable', opciones: opcionesDesde(planes, p => p.responsable?.id ?? '', id => (id ? personasN.get(id) ?? id : 'Sin responsable')) },
            { id: 'kpi', etiqueta: 'Indicador', opciones: opcionesDesde(planes, p => p.kpi.id, id => kpiN.get(id) ?? id) },
            { id: 'prioridad', etiqueta: 'Prioridad', opciones: opcionesDesde(planes, p => p.prioridad, x => PRIORIDAD[x as PrioridadPlan] ?? x) },
            ...(user?.id ? [{ id: MIOS, etiqueta: 'Míos', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Soy responsable', cantidad: planes.filter(esResponsable).length }] }] : []),
        ];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planes, user?.id]);

    const filtrados = useMemo(() => {
        const v = filtros.valores;
        return planes.filter(p =>
            coincideBusqueda(filtros.busqueda, [p.accion, p.causa, p.resultado, p.kpi.codigoKpi, p.kpi.nombre, p.kpi.area?.nombre, p.responsable?.nombreCompleto]) &&
            coincideFiltro(v.estado, p.estado) &&
            coincideFiltro(v.vencimiento, situacion(p)) &&
            coincideFiltro(v.eficacia, p.eficacia ?? '') &&
            coincideFiltro(v.area, p.kpi.area?.id ?? '') &&
            coincideFiltro(v.responsable, p.responsable?.id ?? '') &&
            coincideFiltro(v.kpi, p.kpi.id) &&
            coincideFiltro(v.prioridad, p.prioridad) &&
            (!(v[MIOS]?.length) || esResponsable(p))
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planes, filtros.busqueda, filtros.valores, user?.id]);

    const desviosSinTratar = useMemo(() => kpis.filter(k => k.desvioSinTratar), [kpis]);
    const resumen = useMemo(() => {
        const abiertos = planes.filter(p => p.estado !== 'Cerrado');
        return {
            abiertos: abiertos.length,
            vencidos: abiertos.filter(p => p.vencimiento.estado === 'vencido').length,
            porVencer: abiertos.filter(p => p.vencimiento.estado === 'por_vencer').length,
            porVerificar: planes.filter(p => p.eficacia === 'Pendiente').length,
        };
    }, [planes]);

    const mostrar = (cambios: Record<string, string[]>) => {
        filtros.limpiar();
        Object.entries(cambios).forEach(([id, valores]) => filtros.setValor(id, valores));
    };

    // ── Tabla ──────────────────────────────────────────────────────────────
    const accionesFila = (p: PlanFila): AccionMenu[] => {
        const cerrado = p.estado === 'Cerrado';
        return [
            { id: 'ver', etiqueta: 'Ver detalle', icono: <Eye />, onClick: () => setDetalle(p.id) },
            ...(puedeAvanzar(p) ? [{ id: 'cerrar', etiqueta: 'Cerrar plan', icono: <CheckCircle2 />, onClick: () => setCierre(p) }] : []),
            ...(puedeGestionar && !cerrado ? [{ id: 'editar', etiqueta: 'Editar', icono: <Pencil />, onClick: () => setFormulario({ plan: p, kpi: null }) }] : []),
            ...(puedeGestionar && cerrado ? [{ id: 'reabrir', etiqueta: 'Reabrir', icono: <RotateCcw />, onClick: () => reabrir(p) }] : []),
            { id: 'indicador', etiqueta: 'Ver indicador', icono: <Gauge />, onClick: () => verIndicador(p.kpi.id) },
        ];
    };

    const columnas: ColumnaTabla<PlanFila>[] = [
        {
            id: 'indicador', encabezado: 'Indicador', ocultable: false,
            valor: p => `${p.kpi.codigoKpi} ${p.kpi.nombre}`,
            celda: p => (
                <div className="min-w-[10rem] max-w-[16rem]">
                    <div className="truncate text-foreground" title={p.kpi.nombre}><span className="font-mono text-xs text-muted-foreground">{p.kpi.codigoKpi}</span> {p.kpi.nombre}</div>
                    <div className="truncate text-xs">
                        {p.desvio
                            ? <span className={p.desvio.estado === 'No Cumple' ? 'text-danger-700 dark:text-danger-400' : 'text-warning-700 dark:text-warning-300'}>{textoRegistro(p.desvio, p.kpi)}</span>
                            : <span className="text-muted-foreground">Plan de mejora</span>}
                    </div>
                </div>
            ),
        },
        {
            id: 'accion', encabezado: 'Acción', ocultable: false,
            valor: p => p.accion,
            celda: p => (
                <div className="min-w-[12rem] max-w-[22rem]">
                    <div className="line-clamp-2 text-foreground" title={p.accion}>{p.accion}</div>
                    {p.ultimoComentario && p.estado !== 'Cerrado' && (
                        <div className="truncate text-xs text-muted-foreground" title={p.ultimoComentario.mensaje}>{fechaCorta(p.ultimoComentario.fecha)}: {p.ultimoComentario.mensaje}</div>
                    )}
                </div>
            ),
        },
        {
            id: 'responsable', encabezado: 'Responsable',
            valor: p => p.responsable?.nombreCompleto ?? null,
            celda: p => p.responsable
                ? <span className="block max-w-[9rem] truncate" title={p.responsable.nombreCompleto}>{p.responsable.nombreCompleto}</span>
                : <span className="text-xs text-warning-700 dark:text-warning-300">Sin responsable</span>,
        },
        {
            id: 'compromiso', encabezado: 'Compromiso',
            ayuda: 'Fecha comprometida. Rojo: vencido; amarillo: vence en 7 días o menos.',
            valor: p => p.fechaCompromiso,
            celda: p => (
                <div className="whitespace-nowrap">
                    <div className={p.fechaCompromiso ? 'tabular-nums' : 'text-xs text-muted-foreground'}>{p.fechaCompromiso ? fechaCorta(p.fechaCompromiso) : 'Sin fecha'}</div>
                    {(p.fechaCompromiso || p.estado === 'Cerrado') && <div className={cn('text-xs', CLASE_VENCIMIENTO[p.vencimiento.estado])}>{p.vencimiento.texto}</div>}
                </div>
            ),
        },
        {
            id: 'avance', encabezado: 'Avance', ancho: 120,
            valor: p => p.avance,
            celda: p => <BarraAvance porcentaje={p.avance} tono={p.estado === 'Cerrado' ? 'success' : p.vencimiento.estado === 'vencido' ? 'danger' : 'info'} etiqueta={`Avance del plan de ${p.kpi.codigoKpi}`} />,
        },
        {
            id: 'estado', encabezado: 'Estado',
            valor: p => p.estado,
            celda: p => (
                <div className="flex flex-wrap gap-1">
                    <Badge tone={TONO_ESTADO_PLAN[p.estado]}>{p.estado}</Badge>
                    {(p.prioridad === 'alta' || p.prioridad === 'urgente') && p.estado !== 'Cerrado' && <Badge tone={TONO_PRIORIDAD[p.prioridad]}>{PRIORIDAD[p.prioridad]}</Badge>}
                </div>
            ),
        },
        {
            id: 'eficacia', encabezado: 'Eficacia',
            ayuda: 'Al cerrar, se verifica si el desvío no se repitió. El sistema sugiere con los dos períodos siguientes del indicador.',
            valor: p => (p.eficacia ? ETIQUETA_EFICACIA[p.eficacia] : null),
            celda: p => {
                const e = eficaciaDe(p);
                if (!e) return null;
                return (
                    <div>
                        <Badge tone={e.tono}>{e.texto}</Badge>
                        {p.eficacia === 'Pendiente' && p.sugerencia?.sugerencia && (
                            <div className="text-xs text-muted-foreground">sugiere {p.sugerencia.sugerencia === 'Eficaz' ? 'eficaz' : 'no eficaz'}</div>
                        )}
                    </div>
                );
            },
        },
        { id: 'prioridad', encabezado: 'Prioridad', oculta: true, valor: p => PRIORIDAD[p.prioridad] },
        { id: 'area', encabezado: 'Área', oculta: true, valor: p => p.kpi.area?.nombre ?? null },
        { id: 'causa', encabezado: 'Causa', oculta: true, valor: p => p.causa },
        { id: 'resultado', encabezado: 'Resultado', oculta: true, valor: p => p.resultado },
        { id: 'cierre', encabezado: 'Cierre', oculta: true, valor: p => p.fechaCierre, celda: p => (p.fechaCierre ? <span className="tabular-nums">{fechaCorta(p.fechaCierre)}</span> : null) },
        { id: 'creado', encabezado: 'Creado', oculta: true, valor: p => p.createdAt, celda: p => <span className="tabular-nums">{fechaHora(p.createdAt)}</span> },
        { id: 'creadoPor', encabezado: 'Creado por', oculta: true, valor: p => p.creadoPor },
        {
            id: 'acciones', encabezado: 'Acciones', ocultable: false, ordenable: false, exportable: false, alinear: 'fin', ancho: 128, fija: 'fin',
            celda: p => (
                <div className="flex items-center justify-end gap-1">
                    {puedeAvanzar(p) ? (
                        <Button size="sm" variant={p.vencimiento.estado === 'vencido' ? 'tonal' : 'ghost'} icon={<TrendingUp />} onClick={() => setAvance(p)} aria-label={`Registrar avance del plan de ${p.kpi.codigoKpi}`}>
                            Avance
                        </Button>
                    ) : puedeGestionar && p.eficacia === 'Pendiente' ? (
                        <Button size="sm" variant="tonal" icon={<ClipboardCheck />} onClick={() => setEficacia(p)} aria-label={`Verificar la eficacia del plan de ${p.kpi.codigoKpi}`}>
                            Verificar
                        </Button>
                    ) : null}
                    <MenuAcciones etiqueta={`Acciones del plan de ${p.kpi.codigoKpi}`} acciones={accionesFila(p)} />
                </div>
            ),
        },
    ];

    const sinPlanes = cargado && planes.length === 0;
    const enlace = 'btn-icon-inline hover:underline';

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 min-h-8">
                <p className="text-sm text-muted-foreground mr-auto">
                    {cargado && (
                        <>
                            {resumen.abiertos} {resumen.abiertos === 1 ? 'plan abierto' : 'planes abiertos'}
                            {resumen.vencidos > 0 && (
                                <> · <button type="button" className={cn(enlace, 'text-danger-700 dark:text-danger-400')} onClick={() => mostrar({ vencimiento: ['vencido'] })}>
                                    {resumen.vencidos} {resumen.vencidos === 1 ? 'vencido' : 'vencidos'}
                                </button></>
                            )}
                            {resumen.porVencer > 0 && (
                                <> · <button type="button" className={cn(enlace, 'text-warning-700 dark:text-warning-300')} onClick={() => mostrar({ vencimiento: ['por_vencer'] })}>
                                    {resumen.porVencer} {resumen.porVencer === 1 ? 'vence' : 'vencen'} en 7 días
                                </button></>
                            )}
                            {resumen.porVerificar > 0 && (
                                <> · <button type="button" className={cn(enlace, 'text-warning-700 dark:text-warning-300')} onClick={() => mostrar({ eficacia: ['Pendiente'] })}>
                                    {resumen.porVerificar} por verificar eficacia
                                </button></>
                            )}
                            {desviosSinTratar.length > 0 && (
                                <> · <button type="button" className={cn(enlace, 'text-danger-700 dark:text-danger-400')} onClick={() => setVerDesvios(true)}>
                                    {desviosSinTratar.length} {desviosSinTratar.length === 1 ? 'desvío sin tratar' : 'desvíos sin tratar'}
                                </button></>
                            )}
                        </>
                    )}
                </p>
                {puedeGestionar && <Button size="sm" icon={<Plus />} onClick={() => nuevoPara(null)}>Nuevo plan</Button>}
            </div>

            {!sinPlanes && (
                <FilterBar
                    busqueda={filtros.busqueda}
                    onBusqueda={filtros.setBusqueda}
                    placeholder="Buscar por acción, causa, indicador, área o responsable…"
                    filtros={definiciones}
                    valores={filtros.valores}
                    onCambio={filtros.setValor}
                    onLimpiar={filtros.limpiar}
                />
            )}

            <DataTable
                etiqueta="Planes de acción"
                datos={filtrados}
                columnas={columnas}
                idFila={p => p.id}
                nombreFila={p => `Plan de ${p.kpi.codigoKpi}: ${p.accion}`}
                unidad={['plan', 'planes']}
                claveVista="planes-accion"
                ordenInicial={{ id: 'compromiso' }}
                onFila={p => setDetalle(p.id)}
                filaActiva={detalle}
                claseFila={p => (p.estado === 'Cerrado' ? 'opacity-80' : undefined)}
                exportar="planes-de-accion"
                cargando={cargando}
                error={error}
                onReintentar={cargar}
                vacio={sinPlanes ? (
                    <EmptyState
                        icon={<ClipboardList className="w-6 h-6" />}
                        title="Todavía no hay planes de acción"
                        description={desviosSinTratar.length > 0
                            ? `${desviosSinTratar.length === 1 ? 'Hay un indicador' : `Hay ${desviosSinTratar.length} indicadores`} con un desvío sin tratar.`
                            : 'Un plan se abre cuando un indicador no cumple: desde su detalle, al registrar el valor o desde acá.'}
                        action={puedeGestionar ? (
                            desviosSinTratar.length > 0
                                ? <Button onClick={() => setVerDesvios(true)}>Ver desvíos sin tratar</Button>
                                : <Button icon={<Plus />} onClick={() => nuevoPara(null)}>Nuevo plan</Button>
                        ) : undefined}
                    />
                ) : (
                    <EmptyState title="Ningún plan coincide con los filtros" action={<Button variant="secondary" onClick={filtros.limpiar}>Ver todos</Button>} />
                )}
            />

            <Dialog
                open={verDesvios}
                onClose={() => setVerDesvios(false)}
                size="lg"
                title="Desvíos sin tratar"
                description="Indicadores cuyo último registro no cumple (o está en riesgo dos períodos seguidos) y que no tienen un plan de acción."
                footer={<Button variant="secondary" onClick={() => setVerDesvios(false)}>Cerrar</Button>}
            >
                {desviosSinTratar.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No hay desvíos sin tratar.</p>
                ) : (
                    <ul className="divide-y divide-border rounded-lg border border-border">
                        {desviosSinTratar.map(k => (
                            <li key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-foreground"><span className="font-mono text-xs text-muted-foreground">{k.codigoKpi}</span> {k.nombre}</div>
                                    <div className="text-xs text-danger-700 dark:text-danger-400">{k.desvio && textoDesvioKpi(k.desvio, k)}</div>
                                    <div className="text-xs text-muted-foreground">{[k.area?.nombre, (k.responsable ?? k.responsableCarga)?.nombreCompleto].filter(Boolean).join(' · ') || 'Sin área ni responsable'}</div>
                                </div>
                                {puedeGestionar && (
                                    <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => { setVerDesvios(false); nuevoPara(k); }}>Abrir plan</Button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </Dialog>

            <PlanFormulario
                abierto={!!formulario}
                plan={formulario?.plan ?? null}
                kpi={formulario?.kpi ?? null}
                kpis={kpis}
                personas={personas}
                onCerrar={() => setFormulario(null)}
                onGuardado={(p, nuevo) => {
                    setFormulario(null);
                    ponerPlan(p, nuevo ? `Plan de acción de ${p.kpi.codigoKpi} creado${p.responsable && p.responsable.id !== user?.id ? `: se avisó a ${p.responsable.nombreCompleto}` : ''}` : 'Plan guardado');
                    if (nuevo) setDetalle(p.id);
                }}
            />
            <AvanceDialog plan={avance} onCerrar={() => setAvance(null)} onHecho={p => { setAvance(null); ponerPlan(p, `Avance del plan de ${p.kpi.codigoKpi}: ${p.avance} %`); }} />
            <CierreDialog plan={cierre} onCerrar={() => setCierre(null)} onHecho={p => { setCierre(null); ponerPlan(p, `Plan de ${p.kpi.codigoKpi} cerrado: falta verificar la eficacia`); }} />
            <EficaciaDialog plan={eficacia} onCerrar={() => setEficacia(null)} onHecho={p => { setEficacia(null); ponerPlan(p, `Eficacia registrada: ${p.eficacia === 'Eficaz' ? 'eficaz' : 'no eficaz'}`); }} />

            <DetallePlan
                planId={detalle}
                version={version}
                puedeGestionar={puedeGestionar}
                onCerrar={() => setDetalle(null)}
                onAvance={setAvance}
                onCerrarPlan={setCierre}
                onEficacia={setEficacia}
                onEditar={p => setFormulario({ plan: p, kpi: null })}
                onReabrir={reabrir}
                onOtroPlan={p => {
                    const k = kpiDe(p);
                    setFormulario({ plan: null, kpi: k });
                    if (!k) showToast('El indicador no está activo: elegí uno en el formulario', 'info');
                }}
                onVerIndicador={verIndicador}
            />
        </div>
    );
}
