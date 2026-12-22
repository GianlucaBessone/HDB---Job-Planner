'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, ArchiveRestore, Building2, Layers, ListTree, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { showToast } from '@/components/Toast';
import {
    BarraAvance, Button, DataTable, EmptyState, EstadoCumplimiento, FilterBar, MenuAcciones, Tooltip, useFiltros,
    type AccionMenu, type ColumnaTabla, type DefinicionFiltro, type PersonaOpcion,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { useViewState } from '@/lib/hooks/useViewState';
import { useAcceso } from '@/lib/store/useAccessStore';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { ETIQUETA_TIPO_OKR, TIPOS_OKR, type TipoOkr } from '@/lib/okr/objetivos';
import type { AreaFila, OkrFila } from '@/lib/okr/tipos';
import OkrFormulario from './okr/OkrFormulario';
import AreasSectores from './okr/AreasSectores';
import DetalleKpisOkr from './okr/DetalleKpisOkr';
import OkrEliminados from './okr/OkrEliminados';
import { BajaElemento, type ElementoBaja } from './okr/BajaElemento';
import { fechaCorta } from './okr/formato';

interface OkrTabProps {
    user?: unknown;
    isActive?: boolean;
    /** Abre Indicadores filtrado por el objetivo. */
    onNavigateToKpi?: (okrId?: string) => void;
}

const ATENCION = 'atencion';

/** Objetivos (OKR): tabla compacta con filtros, agrupada por área, con sus indicadores desplegables. */
export default function OkrTab({ isActive = true, onNavigateToKpi }: OkrTabProps) {
    const { puede } = useAcceso();
    const puedeGestionar = puede('okr.gestionar');
    const puedeEliminar = puede('okr.eliminar');

    const [okrs, setOkrs] = useState<OkrFila[]>([]);
    const [areas, setAreas] = useState<AreaFila[]>([]);
    const [personas, setPersonas] = useState<PersonaOpcion[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [cargado, setCargado] = useState(false);

    const [vista, setVista] = useViewState<{ agrupar: boolean; eliminados: boolean }>('okr-vista', { agrupar: true, eliminados: false });
    const filtros = useFiltros('okr-lista');

    const [formulario, setFormulario] = useState<{ okr: OkrFila | null } | null>(null);
    const [verAreas, setVerAreas] = useState(false);
    const [baja, setBaja] = useState<ElementoBaja | null>(null);
    const [version, setVersion] = useState(0);

    // ?areas=1 (desde Configuración) abre el catálogo de áreas.
    const params = useSearchParams();
    useEffect(() => {
        if (params.get('areas') === '1' && puedeGestionar) setVerAreas(true);
    }, [params, puedeGestionar]);

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(null);
        try {
            const [rOkr, rAreas, rPersonas] = await Promise.all([
                fetch('/api/okr-kpi/okr'),
                fetch('/api/okr-kpi/areas'),
                fetch('/api/operators'),
            ]);
            if (!rOkr.ok) throw new Error((await rOkr.json().catch(() => null))?.error || 'No se pudieron leer los objetivos');
            setOkrs(await rOkr.json());
            if (rAreas.ok) setAreas(await rAreas.json());
            if (rPersonas.ok) {
                const lista = await rPersonas.json();
                if (Array.isArray(lista)) setPersonas(lista.filter((p: { activo?: boolean }) => p.activo !== false));
            }
            setCargado(true);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudieron leer los objetivos');
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        if (isActive && !cargado) cargar();
    }, [isActive, cargado, cargar]);

    const recargar = () => {
        setVersion(v => v + 1);
        cargar();
    };

    // ── Filtros ────────────────────────────────────────────────────────────
    const definiciones: DefinicionFiltro[] = useMemo(() => {
        const nombreArea = new Map<string, string>();
        areas.forEach(a => {
            nombreArea.set(a.id, a.nombre);
            a.sectores.forEach(s => nombreArea.set(s.id, `${s.nombre} (${a.nombre})`));
        });
        const nombrePersona = new Map(okrs.filter(o => o.responsable).map(o => [o.responsable!.id, o.responsable!.nombreCompleto]));
        const areasElegidas = filtros.valores.area ?? [];
        const paraSector = areasElegidas.length > 0 ? okrs.filter(o => areasElegidas.includes(o.area?.id ?? '')) : okrs;
        return [
            { id: 'tipo', etiqueta: 'Tipo', opciones: opcionesDesde(okrs, o => o.tipo, t => ETIQUETA_TIPO_OKR[t as TipoOkr] ?? t).sort((a, b) => TIPOS_OKR.indexOf(a.valor as TipoOkr) - TIPOS_OKR.indexOf(b.valor as TipoOkr)) },
            { id: 'area', etiqueta: 'Área', opciones: opcionesDesde(okrs, o => o.area?.id ?? '', id => (id ? nombreArea.get(id) ?? 'Área' : 'Sin área')) },
            { id: 'sector', etiqueta: 'Sector', opciones: opcionesDesde(paraSector, o => o.sector?.id ?? '', id => (id ? nombreArea.get(id) ?? 'Sector' : 'Sin sector')) },
            { id: 'cumplimiento', etiqueta: 'Cumplimiento', opciones: opcionesDesde(okrs, o => o.estadoCumplimiento, c => ({ Verde: 'Cumple', Amarillo: 'En riesgo', Rojo: 'No cumple', 'Sin datos': 'Sin datos' } as Record<string, string>)[c] ?? c) },
            { id: 'estado', etiqueta: 'Estado', opciones: opcionesDesde(okrs, o => o.estado) },
            { id: 'responsable', etiqueta: 'Responsable', opciones: opcionesDesde(okrs, o => o.responsable?.id ?? '', id => (id ? nombrePersona.get(id) ?? id : 'Sin responsable')) },
            { id: ATENCION, etiqueta: 'Atención', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Requieren atención', cantidad: okrs.filter(o => o.motivos.length > 0).length }] },
        ];
    }, [okrs, areas, filtros.valores.area]);

    const filtrados = useMemo(() => {
        const v = filtros.valores;
        return okrs.filter(o =>
            coincideBusqueda(filtros.busqueda, [o.codigoOkr, o.nombre, o.area?.nombre, o.sector?.nombre, o.responsable?.nombreCompleto, ...o.kpis.map(k => `${k.codigoKpi} ${k.nombre}`)]) &&
            coincideFiltro(v.tipo, o.tipo) &&
            coincideFiltro(v.area, o.area?.id ?? '') &&
            coincideFiltro(v.sector, o.sector?.id ?? '') &&
            coincideFiltro(v.cumplimiento, o.estadoCumplimiento) &&
            coincideFiltro(v.estado, o.estado) &&
            coincideFiltro(v.responsable, o.responsable?.id ?? '') &&
            (!(v[ATENCION]?.length) || o.motivos.length > 0)
        );
    }, [okrs, filtros.busqueda, filtros.valores]);

    const resumen = useMemo(() => {
        const activos = okrs.filter(o => o.estado === 'Activo');
        return {
            activos: activos.length,
            atencion: activos.filter(o => o.motivos.length > 0).length,
            pendientes: activos.reduce((n, o) => n + o.kpis.filter(k => k.pendiente).length, 0),
        };
    }, [okrs]);

    // ── Acciones ───────────────────────────────────────────────────────────
    const accionesFila = useCallback((o: OkrFila): AccionMenu[] => [
        ...(puedeGestionar ? [{ id: 'editar', etiqueta: 'Editar', icono: <Pencil />, onClick: () => setFormulario({ okr: o }) }] : []),
        ...(onNavigateToKpi ? [{ id: 'kpi', etiqueta: 'Ver sus indicadores', icono: <ListTree />, onClick: () => onNavigateToKpi(o.id) }] : []),
        ...(puedeEliminar ? [{ id: 'eliminar', etiqueta: 'Eliminar objetivo', icono: <Trash2 />, peligro: true, onClick: () => setBaja({ tipo: 'okr', id: o.id, codigo: o.codigoOkr, nombre: o.nombre }) }] : []),
    ], [puedeGestionar, puedeEliminar, onNavigateToKpi]);

    const columnas: ColumnaTabla<OkrFila>[] = useMemo(() => [
        {
            id: 'codigo', encabezado: 'Código', ancho: 96, ocultable: false,
            valor: o => o.codigoOkr,
            celda: o => <span className="font-mono text-xs text-muted-foreground">{o.codigoOkr}</span>,
        },
        {
            id: 'objetivo', encabezado: 'Objetivo', ocultable: false,
            valor: o => o.nombre,
            celda: o => (
                <div className="min-w-[12rem] max-w-[24rem]">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-foreground truncate" title={o.nombre}>{o.nombre}</span>
                        {o.motivos.length > 0 && (
                            <Tooltip content={<ul className="text-left space-y-0.5">{o.motivos.map(m => <li key={m.tipo}>{m.texto}</li>)}</ul>}>
                                <span tabIndex={0} className="inline-flex shrink-0 text-warning-700 dark:text-warning-300 cursor-help" aria-label={`Requiere atención: ${o.motivos.map(m => m.texto).join('; ')}`}>
                                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                </span>
                            </Tooltip>
                        )}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                        {ETIQUETA_TIPO_OKR[o.tipo] ?? o.tipo}
                        {o.estado !== 'Activo' && <> · <span className="font-medium">{o.estado}</span></>}
                        {o.metaGlobal && <> · {o.metaGlobal}</>}
                    </div>
                </div>
            ),
        },
        {
            id: 'area', encabezado: 'Área / sector',
            valor: o => [o.area?.nombre, o.sector?.nombre].filter(Boolean).join(' / ') || null,
            celda: o => o.area ? (
                <div className="max-w-[10rem]">
                    <div className="truncate" title={o.area.nombre}>{o.area.nombre}</div>
                    {o.sector && <div className="text-xs text-muted-foreground truncate">{o.sector.nombre}</div>}
                </div>
            ) : null,
        },
        {
            id: 'responsable', encabezado: 'Responsable',
            valor: o => o.responsable?.nombreCompleto ?? null,
            celda: o => o.responsable ? <span className="block max-w-[9rem] truncate" title={o.responsable.nombreCompleto}>{o.responsable.nombreCompleto}</span> : null,
        },
        {
            id: 'vigencia', encabezado: 'Vigencia', ayuda: 'Inicio y fin del objetivo; entre paréntesis, la frecuencia de revisión.',
            valor: o => o.fechaFin ?? o.fechaInicio,
            celda: o => (o.fechaInicio || o.fechaFin) ? (
                <div className="whitespace-nowrap tabular-nums">
                    <div>{fechaCorta(o.fechaInicio)} – {fechaCorta(o.fechaFin)}</div>
                    {o.frecuenciaRevision && <div className="text-xs text-muted-foreground">Revisión {o.frecuenciaRevision.toLowerCase()}</div>}
                </div>
            ) : null,
        },
        {
            id: 'avance', encabezado: 'Avance', ancho: 168,
            ayuda: 'Promedio del cumplimiento de los indicadores activos que tienen datos (hasta 100 % cada uno). Verde desde 100 %, amarillo desde 70 %.',
            valor: o => (o.conDatos > 0 ? o.porcentajeAvance : null),
            celda: o => o.conDatos > 0 ? (
                <div>
                    <BarraAvance porcentaje={o.porcentajeAvance} estado={o.estadoCumplimiento} etiqueta={`Avance de ${o.codigoOkr}`} />
                    <div className="flex flex-wrap items-center gap-x-2 mt-0.5 text-xs">
                        <EstadoCumplimiento estado={o.estadoCumplimiento} variante="punto" className="text-xs" />
                        {o.conDatos < o.totalKpis && <span className="text-muted-foreground whitespace-nowrap">{o.conDatos} de {o.totalKpis} con datos</span>}
                    </div>
                </div>
            ) : (
                <span className="text-xs text-muted-foreground">{o.totalKpis === 0 ? 'Sin indicadores' : 'Sin datos todavía'}</span>
            ),
        },
        {
            id: 'cumplimiento', encabezado: 'Cumplimiento', oculta: true,
            valor: o => ({ Verde: 'Cumple', Amarillo: 'En riesgo', Rojo: 'No cumple' } as Record<string, string>)[o.estadoCumplimiento] ?? 'Sin datos',
        },
        {
            id: 'kpis', encabezado: 'KPI', alinear: 'fin', ayuda: 'Indicadores activos del objetivo; debajo, los que no cumplen y los que no se registraron en su último período.',
            valor: o => o.totalKpis,
            celda: o => {
                const noCumplen = o.kpis.filter(k => k.estado === 'Activo' && k.estadoCumplimiento === 'No Cumple').length;
                const pendientes = o.kpis.filter(k => k.pendiente).length;
                return (
                    <div className="flex flex-col items-end leading-tight">
                        <span>{o.totalKpis}</span>
                        {noCumplen > 0 && <span className="text-xs whitespace-nowrap text-danger-700 dark:text-danger-400">{noCumplen} no cumple{noCumplen === 1 ? '' : 'n'}</span>}
                        {pendientes > 0 && <span className="text-xs whitespace-nowrap text-info-700 dark:text-info-300">{pendientes} sin registrar</span>}
                    </div>
                );
            },
        },
        {
            id: 'atencion', encabezado: 'Atención', alinear: 'fin', oculta: true,
            ayuda: 'Cantidad de motivos: vigencia vencida, avance en rojo, indicadores que no cumplen o sin registrar, planes vencidos.',
            valor: o => o.motivos.length,
        },
        {
            id: 'acciones', encabezado: 'Acciones', ocultable: false, ordenable: false, exportable: false, alinear: 'fin', ancho: 56, fija: 'fin',
            celda: o => {
                const acciones = accionesFila(o);
                return acciones.length > 0 ? <MenuAcciones etiqueta={`Acciones de ${o.codigoOkr}`} acciones={acciones} /> : null;
            },
        },
    ], [accionesFila]);

    const ordenAreas = useMemo(() => areas.map(a => a.nombre), [areas]);

    // ── Vista ──────────────────────────────────────────────────────────────
    if (vista.eliminados && puedeEliminar) {
        return (
            <div className="space-y-3">
                <BarraVista
                    eliminados
                    puedeEliminar={puedeEliminar}
                    onEliminados={v => setVista({ eliminados: v })}
                />
                <OkrEliminados version={version} onRestaurado={recargar} />
            </div>
        );
    }

    const sinObjetivos = cargado && okrs.length === 0;

    return (
        <div className="space-y-3">
            <BarraVista
                eliminados={false}
                puedeEliminar={puedeEliminar}
                onEliminados={v => setVista({ eliminados: v })}
                resumen={cargado && okrs.length > 0 ? (
                    <>
                        {resumen.activos} {resumen.activos === 1 ? 'objetivo activo' : 'objetivos activos'}
                        {resumen.atencion > 0 && (
                            <> · <button type="button" className="btn-icon-inline text-warning-700 dark:text-warning-300 hover:underline" onClick={() => filtros.setValor(ATENCION, ['si'])}>
                                {resumen.atencion} {resumen.atencion === 1 ? 'requiere' : 'requieren'} atención
                            </button></>
                        )}
                        {resumen.pendientes > 0 && <> · {resumen.pendientes} {resumen.pendientes === 1 ? 'indicador sin registrar' : 'indicadores sin registrar'} en su último período</>}
                    </>
                ) : null}
                acciones={puedeGestionar ? (
                    <>
                        <Button variant="secondary" size="sm" icon={<Building2 />} onClick={() => setVerAreas(true)}>Áreas y sectores</Button>
                        <Button size="sm" icon={<Plus />} onClick={() => setFormulario({ okr: null })}>Nuevo objetivo</Button>
                    </>
                ) : null}
            />

            {!sinObjetivos && (
                <FilterBar
                    busqueda={filtros.busqueda}
                    onBusqueda={filtros.setBusqueda}
                    placeholder="Buscar por código, objetivo, área, responsable o indicador…"
                    filtros={definiciones}
                    valores={filtros.valores}
                    onCambio={(id, valores) => {
                        filtros.setValor(id, valores);
                        // El sector depende del área: al cambiar el área se limpia.
                        if (id === 'area') filtros.setValor('sector', []);
                    }}
                    onLimpiar={filtros.limpiar}
                    extra={
                        <button
                            type="button"
                            className={cn('btn btn-sm', vista.agrupar ? 'btn-tonal' : 'btn-ghost')}
                            aria-pressed={vista.agrupar}
                            onClick={() => setVista({ agrupar: !vista.agrupar })}
                        >
                            <Layers aria-hidden="true" /> Agrupar por área
                        </button>
                    }
                />
            )}

            <DataTable
                etiqueta="Objetivos"
                datos={filtrados}
                columnas={columnas}
                idFila={o => o.id}
                nombreFila={o => `${o.codigoOkr} ${o.nombre}`}
                unidad={['objetivo', 'objetivos']}
                claveVista="okr"
                ordenInicial={{ id: 'codigo' }}
                agrupar={vista.agrupar ? {
                    clave: o => o.area?.nombre ?? null,
                    orden: ordenAreas,
                    sinGrupo: 'Sin área',
                    resumen: filas => {
                        const atencion = filas.filter(f => f.motivos.length > 0).length;
                        return atencion > 0 ? <span className="text-warning-700 dark:text-warning-300">{atencion} {atencion === 1 ? 'requiere' : 'requieren'} atención</span> : null;
                    },
                } : null}
                detalle={o => (
                    <DetalleKpisOkr
                        okr={o}
                        puedeEliminar={puedeEliminar}
                        onIrAIndicadores={onNavigateToKpi ? () => onNavigateToKpi(o.id) : undefined}
                        onEliminarKpi={k => setBaja({ tipo: 'kpi', id: k.id, codigo: k.codigoKpi, nombre: k.nombre })}
                    />
                )}
                nombreDetalle={o => `indicadores de ${o.codigoOkr}`}
                claseFila={o => (o.estado !== 'Activo' ? 'opacity-70' : undefined)}
                exportar="objetivos"
                cargando={cargando}
                error={error}
                onReintentar={cargar}
                vacio={sinObjetivos ? (
                    <EmptyState
                        icon={<Target className="w-6 h-6" />}
                        title="Todavía no hay objetivos"
                        description="Un objetivo agrupa los indicadores que miden su cumplimiento."
                        action={puedeGestionar ? <Button icon={<Plus />} onClick={() => setFormulario({ okr: null })}>Nuevo objetivo</Button> : undefined}
                    />
                ) : (
                    <EmptyState title="Ningún objetivo coincide con los filtros" action={<Button variant="secondary" onClick={filtros.limpiar}>Limpiar filtros</Button>} />
                )}
            />

            <OkrFormulario
                abierto={!!formulario}
                okr={formulario?.okr ?? null}
                areas={areas}
                personas={personas}
                onCerrar={() => setFormulario(null)}
                onGuardado={o => {
                    setFormulario(null);
                    showToast(formulario?.okr ? `Objetivo ${o.codigoOkr} guardado` : `Objetivo ${o.codigoOkr} creado`);
                    recargar();
                }}
                onGestionarAreas={() => setVerAreas(true)}
            />

            <AreasSectores
                abierto={verAreas}
                onCerrar={() => setVerAreas(false)}
                onCambio={lista => {
                    setAreas(lista);
                    // Un cambio de nombre se ve en la tabla.
                    cargar();
                }}
            />

            <BajaElemento
                elemento={baja}
                onCancelar={() => setBaja(null)}
                onHecho={mensaje => {
                    setBaja(null);
                    showToast(mensaje);
                    recargar();
                }}
            />
        </div>
    );
}

/** Resumen a la izquierda; acciones y "Dados de baja" a la derecha. */
function BarraVista({
    resumen,
    acciones,
    eliminados,
    puedeEliminar,
    onEliminados,
}: {
    resumen?: React.ReactNode;
    acciones?: React.ReactNode;
    eliminados: boolean;
    puedeEliminar: boolean;
    onEliminados: (v: boolean) => void;
}) {
    return (
        <div className="flex flex-wrap items-center gap-2 min-h-8">
            <p className="text-sm text-muted-foreground mr-auto">
                {eliminados ? 'Objetivos e indicadores dados de baja. Sus registros, planes y la auditoría se conservan.' : resumen}
            </p>
            {puedeEliminar && (
                <button
                    type="button"
                    className={cn('btn btn-sm', eliminados ? 'btn-tonal' : 'btn-ghost')}
                    aria-pressed={eliminados}
                    onClick={() => onEliminados(!eliminados)}
                >
                    <ArchiveRestore aria-hidden="true" /> {eliminados ? 'Volver a los objetivos' : 'Dados de baja'}
                </button>
            )}
            {!eliminados && acciones}
        </div>
    );
}
