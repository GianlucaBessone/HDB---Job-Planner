'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Bell, BellOff, BellRing, Copy, Database, Eye, FolderTree, History, Layers, Pause, Pencil, Play, Plus, Trash2,
} from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import { showToast } from '@/components/Toast';
import {
    Button, ConfirmarEliminacion, DataTable, Dialog, Drawer, EmptyState, FilterBar, MenuAcciones, Spinner, useFiltros,
} from '@/components/ui';
import type { AccionMenu, ColumnaTabla, DefinicionFiltro } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDateTimeInline } from '@/lib/formatDate';
import { useViewState } from '@/lib/hooks/useViewState';
import { useAcceso } from '@/lib/store/useAccessStore';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { tomarBorradorDataset } from '@/lib/datos/borradorDataset';
import { ESTADOS_DATASET, duracionLegible, estadoDataset, haceCuanto, resumenListado, textoUsos } from '@/lib/datos/listadoDatasets';
import DatasetFormModal from './DatasetFormModal';
import DatasetPreviewModal from './DatasetPreviewModal';
import { PanelDataset } from './PanelDataset';
import { ListaEjecuciones } from './ListaEjecuciones';
import { DetalleEjecucion } from './DetalleEjecucion';
import { CategoriasDialog } from './CategoriasDialog';
import { AvisosDialog } from './AvisosDialog';
import { EstadoDatasetCelda } from './Distintivos';
import { errorDeRespuesta, type CategoriaDataset, type DatasetFila, type Operador } from './tipos';

type Pestana = 'datasets' | 'ejecuciones';

interface Bloqueo {
    dataset: DatasetFila;
    usos: { tipo: 'kpi' | 'grafico'; codigo: string; nombre: string }[];
}

/**
 * Motor de datasets: listado compacto con filtros y agrupación por categoría, historial de ejecuciones
 * (por dataset y global), avisos de falla y categorías. El editor de la consulta sigue en DatasetFormModal.
 */
export default function DatasetsCliente({ usuarioId }: { usuarioId: string }) {
    const acceso = useAcceso();
    const puedeGestionar = acceso.puede('datasets.gestionar');

    const [datasets, setDatasets] = useState<DatasetFila[]>([]);
    const [categorias, setCategorias] = useState<CategoriaDataset[]>([]);
    const [operadores, setOperadores] = useState<Operador[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [vista, setVista] = useViewState<{ pestana: Pestana; agrupar: boolean }>('datasets-vista', { pestana: 'datasets', agrupar: true });
    const filtros = useFiltros('datasets-lista');

    const [panel, setPanel] = useState<{ datasetId: string; ejecucionId: string | null } | null>(null);
    const [detalleGlobal, setDetalleGlobal] = useState<{ datasetId: string; ejecucionId: string; titulo: string } | null>(null);
    const [estadoInicialEjecuciones, setEstadoInicialEjecuciones] = useState<string | null>(null);
    const [ejecutando, setEjecutando] = useState<Set<string>>(new Set());
    const [version, setVersion] = useState(0);

    const [formulario, setFormulario] = useState<{ dataset: any } | null>(null);
    const [abriendo, setAbriendo] = useState<string | null>(null);
    const [vistaPrevia, setVistaPrevia] = useState<DatasetFila | null>(null);
    const [aEliminar, setAEliminar] = useState<DatasetFila | null>(null);
    const [eliminando, setEliminando] = useState(false);
    const [bloqueo, setBloqueo] = useState<Bloqueo | null>(null);
    const [dialogo, setDialogo] = useState<'categorias' | 'avisos' | null>(null);

    // ── Datos ──────────────────────────────────────────────────────────────
    const pedido = useRef(0);
    const cargar = useCallback(async (silencioso = false) => {
        const id = ++pedido.current;
        if (!silencioso) setCargando(true);
        setError(null);
        try {
            const [ds, cats] = await Promise.all([fetch('/api/datasets'), fetch('/api/datasets/categorias')]);
            if (!ds.ok) throw new Error(await errorDeRespuesta(ds, 'No se pudieron cargar los datasets'));
            const [lista, listaCats] = await Promise.all([ds.json(), cats.ok ? cats.json() : Promise.resolve([])]);
            if (id !== pedido.current) return;
            setDatasets(lista);
            setCategorias(listaCats);
        } catch (e: any) {
            if (id === pedido.current) setError(e.message || 'No se pudieron cargar los datasets');
        } finally {
            if (id === pedido.current) setCargando(false);
        }
    }, []);

    const cargarCategorias = useCallback(async () => {
        const res = await fetch('/api/datasets/categorias');
        if (res.ok) setCategorias(await res.json());
        await cargar(true);
    }, [cargar]);

    useEffect(() => { cargar(); }, [cargar]);

    useEffect(() => {
        fetch('/api/operators')
            .then(r => (r.ok ? r.json() : []))
            .then((lista: Operador[]) => setOperadores(lista.filter(o => o.activo !== false)))
            .catch(() => setOperadores([]));
    }, []);

    // Enlaces que llegan por la URL: borrador del diccionario, aviso de falla (dataset + ejecución) o
    // ejecuciones fallidas. Se leen una vez y se limpia la URL.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const borrador = params.get('borrador') === '1';
        const datasetId = params.get('dataset');
        const ejecucionId = params.get('ejecucion');
        const pestana = params.get('tab');
        const estado = params.get('estado');
        if (!borrador && !datasetId && !pestana) return;
        window.history.replaceState(null, '', window.location.pathname);

        if (borrador) {
            const b = tomarBorradorDataset();
            if (b) setFormulario({ dataset: b });
        }
        if (datasetId) setPanel({ datasetId, ejecucionId });
        if (pestana === 'ejecuciones') {
            setVista({ pestana: 'ejecuciones' });
            if (estado) setEstadoInicialEjecuciones(estado);
        }
    }, [setVista]);

    // ── Acciones ───────────────────────────────────────────────────────────
    const ejecutar = useCallback(async (ds: DatasetFila) => {
        setEjecutando(prev => new Set(prev).add(ds.id));
        try {
            const res = await fetch(`/api/datasets/${ds.id}/ejecutar`, { method: 'POST' });
            const cuerpo = await res.json().catch(() => ({}));
            if (res.ok) {
                const filas = Number(cuerpo.cantidadRegistros ?? 0);
                showToast(`${ds.codigoDataset}: ${filas.toLocaleString('es-AR')} ${filas === 1 ? 'fila' : 'filas'} en ${duracionLegible(cuerpo.duracionMs)}`, 'success');
            } else {
                showToast(`${ds.codigoDataset} falló: ${cuerpo.error || 'error al ejecutar'}`, 'error');
            }
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
        } finally {
            setEjecutando(prev => { const s = new Set(prev); s.delete(ds.id); return s; });
            setVersion(v => v + 1);
            cargar(true);
        }
    }, [cargar]);

    /** Trae el dataset completo (con la consulta) para editar o duplicar. */
    const traerCompleto = async (ds: DatasetFila) => {
        setAbriendo(ds.id);
        try {
            const res = await fetch(`/api/datasets/${ds.id}`);
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudo abrir el dataset'));
            return await res.json();
        } catch (e: any) {
            showToast(e.message, 'error');
            return null;
        } finally {
            setAbriendo(null);
        }
    };

    const editar = async (ds: DatasetFila) => {
        const completo = await traerCompleto(ds);
        if (completo) setFormulario({ dataset: completo });
    };

    const duplicar = async (ds: DatasetFila) => {
        const completo = await traerCompleto(ds);
        if (!completo) return;
        setFormulario({
            dataset: {
                ...completo,
                id: undefined,
                codigoDataset: undefined,
                estado: 'Activo',
                nombre: `${completo.nombre} (copia)`,
            },
        });
    };

    const guardar = async (datos: any) => {
        const id = formulario?.dataset?.id as string | undefined;
        try {
            const res = await fetch(id ? `/api/datasets/${id}` : '/api/datasets', {
                method: id ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(datos),
            });
            if (!res.ok) {
                showToast(await errorDeRespuesta(res, 'No se pudo guardar el dataset'), 'error');
                return;
            }
            const guardado = await res.json();
            setFormulario(null);
            showToast(id ? 'Dataset actualizado' : `Dataset ${guardado.codigoDataset} creado`, 'success');
            cargar(true);
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
        }
    };

    const cambiarHabilitado = async (ds: DatasetFila) => {
        const res = await fetch(`/api/datasets/${ds.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ habilitado: !ds.habilitado }),
        });
        if (res.ok) {
            showToast(ds.habilitado ? `${ds.codigoDataset} desactivado: no se ejecuta hasta reactivarlo` : `${ds.codigoDataset} activado`, 'success');
            cargar(true);
        } else {
            showToast(await errorDeRespuesta(res, 'No se pudo cambiar el estado'), 'error');
        }
    };

    const seguir = async (ds: DatasetFila) => {
        const res = ds.siguiendo
            ? await fetch(`/api/datasets/suscripciones?datasetId=${ds.id}`, { method: 'DELETE' })
            : await fetch('/api/datasets/suscripciones', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ datasetId: ds.id }),
            });
        if (res.ok) {
            showToast(ds.siguiendo ? `Dejaste de seguir ${ds.codigoDataset}` : `Te vamos a avisar si ${ds.codigoDataset} falla`, 'success');
            cargar(true);
        } else {
            showToast(await errorDeRespuesta(res, 'No se pudo guardar'), 'error');
        }
    };

    const pedirEliminar = async (ds: DatasetFila) => {
        if (ds._count.kpisAsociados + ds._count.graficosAsociados > 0) {
            const completo = await traerCompleto(ds);
            if (!completo) return;
            setBloqueo({
                dataset: ds,
                usos: [
                    ...(completo.kpisAsociados ?? []).map((k: any) => ({ tipo: 'kpi' as const, codigo: k.codigoKpi, nombre: k.nombre })),
                    ...(completo.graficosAsociados ?? []).map((g: any) => ({ tipo: 'grafico' as const, codigo: g.codigoGrafico, nombre: g.nombre })),
                ],
            });
            return;
        }
        setAEliminar(ds);
    };

    const eliminar = async (motivo: string) => {
        if (!aEliminar) return;
        setEliminando(true);
        try {
            const res = await fetch(`/api/datasets/${aEliminar.id}`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ motivo }),
            });
            if (res.status === 409) {
                const cuerpo = await res.json();
                setBloqueo({ dataset: aEliminar, usos: cuerpo.usos ?? [] });
                setAEliminar(null);
                return;
            }
            if (!res.ok) {
                showToast(await errorDeRespuesta(res, 'No se pudo eliminar'), 'error');
                return;
            }
            showToast(`${aEliminar.codigoDataset} eliminado. Su historial queda guardado.`, 'success');
            if (panel?.datasetId === aEliminar.id) setPanel(null);
            setAEliminar(null);
            cargar(true);
        } finally {
            setEliminando(false);
        }
    };

    // ── Atajos del buscador global ─────────────────────────────────────────
    const registerCommand = useCommandStore(s => s.registerCommand);
    const unregisterCommand = useCommandStore(s => s.unregisterCommand);
    const ultimas = useRef({ cargar, puedeGestionar });
    ultimas.current = { cargar, puedeGestionar };
    useEffect(() => {
        registerCommand({ id: 'datasets-refresh', label: 'Actualizar datasets', category: 'Contextual', action: () => ultimas.current.cargar() });
        registerCommand({
            id: 'datasets-nuevo',
            label: 'Nuevo dataset',
            category: 'Contextual',
            keywords: ['consulta', 'sql'],
            action: () => { if (ultimas.current.puedeGestionar) setFormulario({ dataset: null }); },
        });
        return () => { unregisterCommand('datasets-refresh'); unregisterCommand('datasets-nuevo'); };
    }, [registerCommand, unregisterCommand]);

    // ── Filtros y columnas ─────────────────────────────────────────────────
    const v = filtros.valores;
    const filtrados = useMemo(() => datasets.filter(d =>
        coincideBusqueda(filtros.busqueda, [d.codigoDataset, d.nombre, d.descripcion, d.categoria?.nombre, d.responsable?.nombreCompleto])
        && coincideFiltro(v.categoria, d.categoriaId ?? '')
        && coincideFiltro(v.estado, estadoDataset(d).clave)
        && coincideFiltro(v.programacion, d.tipoEjecucion === 'Programada' ? 'programada' : 'manual')
        && coincideFiltro(v.responsable, d.responsableId ?? '')
        && (!v.seguimiento?.length || d.siguiendo || d.siguiendoPorCategoria)
    ), [datasets, filtros.busqueda, v]);

    const definiciones: DefinicionFiltro[] = useMemo(() => {
        const nombreCategoria = new Map(categorias.map(c => [c.id, c.nombre]));
        const nombreResponsable = new Map(datasets.filter(d => d.responsable).map(d => [d.responsableId!, d.responsable!.nombreCompleto]));
        return [
            { id: 'categoria', etiqueta: 'Categoría', opciones: opcionesDesde(datasets, d => d.categoriaId ?? '', id => (id ? nombreCategoria.get(id) ?? 'Sin categoría' : 'Sin categoría')) },
            { id: 'estado', etiqueta: 'Estado', opciones: opcionesDesde(datasets, d => estadoDataset(d).clave, c => ESTADOS_DATASET[c as keyof typeof ESTADOS_DATASET]?.etiqueta ?? c) },
            { id: 'programacion', etiqueta: 'Programación', opciones: opcionesDesde(datasets, d => (d.tipoEjecucion === 'Programada' ? 'programada' : 'manual'), x => (x === 'programada' ? 'Programados' : 'Manuales')) },
            { id: 'responsable', etiqueta: 'Responsable', opciones: opcionesDesde(datasets, d => d.responsableId ?? '', id => (id ? nombreResponsable.get(id) ?? id : 'Sin responsable')) },
            { id: 'seguimiento', etiqueta: 'Seguimiento', multiple: false, opciones: [{ valor: 'sigo', etiqueta: 'Los que sigo', cantidad: datasets.filter(d => d.siguiendo || d.siguiendoPorCategoria).length }] },
        ];
    }, [datasets, categorias]);

    const accionesFila = useCallback((ds: DatasetFila): AccionMenu[] => [
        { id: 'historial', etiqueta: 'Historial de ejecuciones', icono: <History />, onClick: () => setPanel({ datasetId: ds.id, ejecucionId: null }) },
        { id: 'previa', etiqueta: 'Vista previa (10 filas)', icono: <Eye />, onClick: () => setVistaPrevia(ds) },
        ...(puedeGestionar ? [
            { id: 'editar', etiqueta: 'Editar', icono: <Pencil />, onClick: () => editar(ds) },
            { id: 'duplicar', etiqueta: 'Duplicar', icono: <Copy />, onClick: () => duplicar(ds) },
        ] : []),
        {
            id: 'seguir',
            etiqueta: ds.siguiendo ? 'Dejar de seguir' : 'Seguir (avisarme si falla)',
            icono: ds.siguiendo ? <BellOff /> : <BellRing />,
            onClick: () => seguir(ds),
        },
        ...(puedeGestionar ? [
            { id: 'habilitar', etiqueta: ds.habilitado ? 'Desactivar' : 'Activar', icono: ds.habilitado ? <Pause /> : <Play />, onClick: () => cambiarHabilitado(ds) },
            { id: 'eliminar', etiqueta: 'Eliminar', icono: <Trash2 />, peligro: true, onClick: () => pedirEliminar(ds) },
        ] : []),
    ], [puedeGestionar]);

    const columnas: ColumnaTabla<DatasetFila>[] = useMemo(() => [
        { id: 'estado', encabezado: 'Estado', ancho: 104, valor: d => estadoDataset(d).etiqueta, celda: d => <EstadoDatasetCelda dataset={d} /> },
        { id: 'codigo', encabezado: 'Código', ancho: 80, ocultable: false, valor: d => d.codigoDataset, clase: 'tabular-nums text-muted-foreground' },
        {
            id: 'nombre', encabezado: 'Nombre', ocultable: false, valor: d => d.nombre,
            celda: d => (
                <span className="flex min-w-0 items-center gap-1.5" title={d.descripcion ?? undefined}>
                    <span className="truncate font-medium text-foreground">{d.nombre}</span>
                    {(d.siguiendo || d.siguiendoPorCategoria) && <Bell className="w-3 h-3 shrink-0 text-muted-foreground" aria-label="Lo seguís" />}
                </span>
            ),
        },
        { id: 'categoria', encabezado: 'Categoría', ancho: 132, valor: d => d.categoria?.nombre ?? '', oculta: vista.agrupar },
        {
            id: 'programacion', encabezado: 'Programación', ancho: 150, valor: d => d.programacion,
            celda: d => <span className={cn('whitespace-nowrap', d.tipoEjecucion !== 'Programada' && 'text-muted-foreground')}>{d.programacion}{d.tipoEjecucion === 'Programada' && !d.habilitado && ' (pausado)'}</span>,
        },
        {
            id: 'ultima', encabezado: 'Última ejecución', ancho: 124, valor: d => (d.ultima ? new Date(d.ultima.fechaEjecucion) : null),
            celda: d => d.ultima ? (
                <span className="whitespace-nowrap" title={`${formatDateTimeInline(d.ultima.fechaEjecucion)} · ${d.ultima.usuarioNombre ?? 'proceso automático'}${d.ultima.mensajeError ? `\n${d.ultima.mensajeError}` : ''}`}>
                    {haceCuanto(d.ultima.fechaEjecucion)}
                </span>
            ) : <span className="text-muted-foreground">Nunca</span>,
        },
        {
            id: 'duracion', encabezado: 'Duración', alinear: 'fin', ancho: 76,
            valor: d => (d.ultima && d.ultima.estado !== 'EnCurso' ? d.ultima.duracionMs : null),
            celda: d => <span className="tabular-nums">{d.ultima && d.ultima.estado !== 'EnCurso' ? duracionLegible(d.ultima.duracionMs) : '—'}</span>,
        },
        { id: 'filas', encabezado: 'Filas', alinear: 'fin', ancho: 68, valor: d => (d.ultima?.estado === 'Exitosa' ? d.ultima.cantidadRegistros : null) },
        { id: 'usos', encabezado: 'Usos', ancho: 96, valor: d => textoUsos(d._count), ayuda: 'KPI y gráficos que usan este dataset', clase: 'text-muted-foreground whitespace-nowrap' },
        { id: 'responsable', encabezado: 'Responsable', ancho: 140, valor: d => d.responsable?.nombreCompleto ?? '' },
        {
            id: 'proxima', encabezado: 'Próxima', ancho: 120, oculta: true,
            valor: d => (d.tipoEjecucion === 'Programada' && d.habilitado && d.proximaEjecucion ? new Date(d.proximaEjecucion) : null),
            celda: d => (d.tipoEjecucion === 'Programada' && d.habilitado && d.proximaEjecucion ? <span className="whitespace-nowrap">{haceCuanto(d.proximaEjecucion)}</span> : null),
        },
        {
            id: 'acciones', encabezado: '', ancho: 76, alinear: 'fin', ordenable: false, ocultable: false, exportable: false, fija: 'fin',
            celda: d => (
                <span className="inline-flex items-center gap-0.5">
                    <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-sm btn-icon-inline"
                        aria-label={`Ejecutar ${d.codigoDataset}`}
                        title={d.habilitado ? 'Ejecutar ahora' : 'Activalo para ejecutarlo'}
                        disabled={ejecutando.has(d.id) || !d.habilitado}
                        onClick={() => ejecutar(d)}
                    >
                        {ejecutando.has(d.id) ? <Spinner className="w-3.5 h-3.5" /> : <Play aria-hidden="true" />}
                    </button>
                    {abriendo === d.id ? <Spinner className="w-3.5 h-3.5 mx-2" /> : <MenuAcciones etiqueta={`Acciones de ${d.codigoDataset}`} acciones={accionesFila(d)} />}
                </span>
            ),
        },
    ], [vista.agrupar, ejecutando, abriendo, ejecutar, accionesFila]);

    // ── Resumen ────────────────────────────────────────────────────────────
    const resumen = useMemo(() => resumenListado(datasets), [datasets]);
    const filtrarEstado = (clave: string) => filtros.setValor('estado', [clave]);

    const panelDataset = panel ? datasets.find(d => d.id === panel.datasetId) ?? null : null;
    // Un enlace a un dataset que no está (dado de baja o sin acceso) no deja el panel abierto en blanco.
    useEffect(() => {
        if (panel && !cargando && datasets.length > 0 && !panelDataset) {
            showToast('Ese dataset ya no está disponible', 'info');
            setPanel(null);
        }
    }, [panel, panelDataset, cargando, datasets.length]);

    const sinDatasets = !cargando && !error && datasets.length === 0;
    const pestana = vista.pestana;

    const accionesEncabezado = [
        { id: 'avisos', label: 'Mis avisos', icon: <Bell className="w-4 h-4" />, onClick: () => setDialogo('avisos'), variant: 'ghost' as const, hideLabelOnMobile: true },
        ...(puedeGestionar ? [
            { id: 'categorias', label: 'Categorías', icon: <FolderTree className="w-4 h-4" />, onClick: () => setDialogo('categorias'), variant: 'outline' as const, hideLabelOnMobile: true },
            { id: 'nuevo', label: 'Nuevo dataset', icon: <Plus className="w-4 h-4" />, onClick: () => setFormulario({ dataset: null }), variant: 'primary' as const },
        ] : []),
    ];

    return (
        <div className="flex flex-col gap-4">
            <ModuleHeader
                title="Datasets"
                description="Consultas que alimentan indicadores, gráficos y tableros."
                icon={<Database className="w-5 h-5" />}
                tabs={[
                    { id: 'datasets', label: 'Datasets', count: datasets.length || undefined },
                    { id: 'ejecuciones', label: 'Ejecuciones' },
                ]}
                activeTabId={pestana}
                onTabChange={id => setVista({ pestana: id as Pestana })}
                actions={accionesEncabezado}
            />

            {pestana === 'datasets' ? (
                <>
                    {!cargando && datasets.length > 0 && (
                        <p className="text-[13px] text-muted-foreground" aria-live="polite">
                            {resumen.total} {resumen.total === 1 ? 'dataset' : 'datasets'}
                            {resumen.conError > 0 && (
                                <> · <button type="button" className="text-danger-700 dark:text-danger-400 hover:underline" onClick={() => filtrarEstado('error')}>
                                    {resumen.conError} con error
                                </button></>
                            )}
                            {resumen.programados > 0 && <> · {resumen.programados} {resumen.programados === 1 ? 'programado' : 'programados'}</>}
                            {resumen.proxima && <> · próxima ejecución {haceCuanto(resumen.proxima)}</>}
                        </p>
                    )}
                    {!sinDatasets && (
                        <FilterBar
                            busqueda={filtros.busqueda}
                            onBusqueda={filtros.setBusqueda}
                            placeholder="Buscar por código, nombre o responsable…"
                            filtros={definiciones}
                            valores={filtros.valores}
                            onCambio={filtros.setValor}
                            onLimpiar={filtros.limpiar}
                            extra={
                                <button
                                    type="button"
                                    className={cn('btn btn-sm', vista.agrupar ? 'btn-tonal' : 'btn-ghost')}
                                    aria-pressed={vista.agrupar}
                                    onClick={() => setVista({ agrupar: !vista.agrupar })}
                                >
                                    <Layers aria-hidden="true" /> Agrupar por categoría
                                </button>
                            }
                        />
                    )}
                    <DataTable
                        etiqueta="Datasets"
                        datos={filtrados}
                        columnas={columnas}
                        idFila={d => d.id}
                        nombreFila={d => `${d.codigoDataset} ${d.nombre}`}
                        unidad={['dataset', 'datasets']}
                        claveVista="datasets"
                        ordenInicial={{ id: 'codigo' }}
                        agrupar={vista.agrupar ? {
                            clave: d => d.categoria?.nombre ?? null,
                            orden: categorias.map(c => c.nombre),
                            sinGrupo: 'Sin categoría',
                            resumen: filas => {
                                const errores = filas.filter(f => estadoDataset(f).clave === 'error').length;
                                return errores > 0 ? <span className="text-danger-700 dark:text-danger-400">{errores} con error</span> : null;
                            },
                        } : null}
                        exportar="datasets"
                        onFila={d => setPanel({ datasetId: d.id, ejecucionId: null })}
                        filaActiva={panel?.datasetId}
                        claseFila={d => (!d.habilitado ? 'opacity-60' : undefined)}
                        cargando={cargando}
                        error={error}
                        onReintentar={() => cargar()}
                        vacio={sinDatasets ? (
                            <EmptyState
                                icon={<Database className="w-6 h-6" />}
                                title="Todavía no hay datasets"
                                description="Un dataset es una consulta guardada que alimenta indicadores y gráficos."
                                action={puedeGestionar ? <Button icon={<Plus />} onClick={() => setFormulario({ dataset: null })}>Nuevo dataset</Button> : undefined}
                            />
                        ) : (
                            <EmptyState title="Ningún dataset coincide con los filtros" action={<Button variant="secondary" onClick={filtros.limpiar}>Limpiar filtros</Button>} />
                        )}
                    />
                </>
            ) : (
                <ListaEjecuciones
                    categorias={categorias}
                    datasets={datasets}
                    estadoInicial={estadoInicialEjecuciones}
                    version={version}
                    filaActiva={detalleGlobal?.ejecucionId}
                    onAbrir={e => setDetalleGlobal({ datasetId: e.datasetId, ejecucionId: e.id, titulo: `${e.dataset.codigoDataset} · ${e.dataset.nombre}` })}
                />
            )}

            <PanelDataset
                dataset={panelDataset}
                ejecucionInicial={panel?.ejecucionId}
                usuarioId={usuarioId}
                puedeGestionar={puedeGestionar}
                operadores={operadores}
                ejecutando={!!panelDataset && ejecutando.has(panelDataset.id)}
                version={version}
                onCerrar={() => setPanel(null)}
                onEjecutar={ejecutar}
                onEditar={editar}
                onCambio={() => cargar(true)}
            />

            <Drawer
                isOpen={!!detalleGlobal}
                onClose={() => setDetalleGlobal(null)}
                size="md"
                title={detalleGlobal?.titulo}
                subtitle="Detalle de la ejecución"
                actions={detalleGlobal && datasets.some(d => d.id === detalleGlobal.datasetId) ? (
                    <Button variant="ghost" size="sm" onClick={() => { const d = detalleGlobal; setDetalleGlobal(null); setPanel({ datasetId: d.datasetId, ejecucionId: null }); }}>
                        Ver dataset
                    </Button>
                ) : undefined}
            >
                {detalleGlobal && <div className="p-4 sm:p-5"><DetalleEjecucion datasetId={detalleGlobal.datasetId} ejecucionId={detalleGlobal.ejecucionId} /></div>}
            </Drawer>

            {formulario && (
                <DatasetFormModal
                    dataset={formulario.dataset}
                    operators={operadores}
                    categorias={categorias}
                    onClose={() => setFormulario(null)}
                    onSave={guardar}
                />
            )}
            {vistaPrevia && <DatasetPreviewModal dataset={vistaPrevia} onClose={() => setVistaPrevia(null)} />}

            <ConfirmarEliminacion
                open={!!aEliminar}
                onCancel={() => setAEliminar(null)}
                onConfirm={eliminar}
                tipo="dataset"
                nombre={aEliminar?.nombre ?? ''}
                codigo={aEliminar?.codigoDataset}
                afectados={aEliminar ? [
                    ...(aEliminar._count.historico > 0 ? [`${aEliminar._count.historico.toLocaleString('es-AR')} ejecuciones en el historial (se conservan)`] : []),
                    ...(aEliminar._count.suscripciones > 0 ? [`${aEliminar._count.suscripciones} ${aEliminar._count.suscripciones === 1 ? 'persona deja' : 'personas dejan'} de recibir sus avisos`] : []),
                ] : []}
                consecuencia="Deja de aparecer en el listado y no se vuelve a ejecutar. Su historial queda guardado y la eliminación se registra en la auditoría."
                exigirCodigo={(aEliminar?._count.historico ?? 0) > 0}
                cargando={eliminando}
            />

            <Dialog
                open={!!bloqueo}
                onClose={() => setBloqueo(null)}
                title={bloqueo ? `No se puede eliminar ${bloqueo.dataset.codigoDataset}` : ''}
                description="Lo usan estos indicadores o gráficos. Quitalo de ahí antes de eliminarlo, o desactivalo para que no se ejecute."
                size="md"
                footer={bloqueo && (
                    <>
                        <Button variant="secondary" onClick={() => setBloqueo(null)}>Cerrar</Button>
                        {bloqueo.dataset.habilitado && (
                            <Button variant="primary" icon={<Pause />} onClick={() => { const ds = bloqueo.dataset; setBloqueo(null); cambiarHabilitado(ds); }}>
                                Desactivar
                            </Button>
                        )}
                    </>
                )}
            >
                <ul className="divide-y divide-border rounded-lg border border-border">
                    {bloqueo?.usos.map(u => (
                        <li key={`${u.tipo}-${u.codigo}`} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                            <span className="text-muted-foreground w-14 shrink-0">{u.tipo === 'kpi' ? 'KPI' : 'Gráfico'}</span>
                            <span className="tabular-nums text-muted-foreground">{u.codigo}</span>
                            <span className="truncate text-foreground">{u.nombre}</span>
                        </li>
                    ))}
                </ul>
            </Dialog>

            {puedeGestionar && (
                <CategoriasDialog open={dialogo === 'categorias'} categorias={categorias} onClose={() => setDialogo(null)} onCambio={cargarCategorias} />
            )}
            <AvisosDialog open={dialogo === 'avisos'} categorias={categorias} onClose={() => setDialogo(null)} onCambio={() => cargar(true)} />
        </div>
    );
}
