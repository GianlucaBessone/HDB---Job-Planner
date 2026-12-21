'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DataTable, FilterBar, Pagination, SegmentedControl, useFiltros, EmptyState } from '@/components/ui';
import type { ColumnaTabla, DefinicionFiltro } from '@/components/ui';
import { formatDateTimeInline } from '@/lib/formatDate';
import { duracionLegible } from '@/lib/datos/listadoDatasets';
import { ETIQUETA_ORIGEN } from '@/lib/datos/filtrosEjecuciones';
import { EstadoEjecucionBadge, iniciadoPor, origenLegible } from './Distintivos';
import { errorDeRespuesta, type CategoriaDataset, type DatasetFila, type EjecucionFila } from './tipos';

const POR_PAGINA = 50;

type FiltroEstado = 'todas' | 'exitosas' | 'fallidas';

/**
 * Historial de ejecuciones paginado en el servidor. Con `datasetId` es el de un dataset (filtro de estado
 * simple); sin él, el de todos, con filtros por estado, origen, categoría, dataset y fechas.
 */
export function ListaEjecuciones({
    datasetId,
    categorias = [],
    datasets = [],
    estadoInicial,
    onAbrir,
    filaActiva,
    version = 0,
}: {
    datasetId?: string;
    categorias?: CategoriaDataset[];
    datasets?: DatasetFila[];
    estadoInicial?: string | null;
    onAbrir: (e: EjecucionFila) => void;
    filaActiva?: string | null;
    /** Cambiarlo vuelve a pedir la página (después de ejecutar). */
    version?: number;
}) {
    const global = !datasetId;
    const filtros = useFiltros('datasets-ejecuciones', estadoInicial ? { estado: [estadoInicial] } : {});
    const [estadoLocal, setEstadoLocal] = useState<FiltroEstado>('todas');
    const [desde, setDesde] = useState('');
    const [hasta, setHasta] = useState('');
    const [pagina, setPagina] = useState(1);
    const [datos, setDatos] = useState<{ items: EjecucionFila[]; total: number }>({ items: [], total: 0 });
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const pedido = useRef(0);

    // Un filtro de la URL (aviso de falla) se aplica una vez al entrar.
    const aplicado = useRef(false);
    useEffect(() => {
        if (aplicado.current || !global || !estadoInicial) return;
        aplicado.current = true;
        filtros.setValor('estado', [estadoInicial]);
    }, [global, estadoInicial, filtros]);

    const consulta = useMemo(() => {
        const p = new URLSearchParams({ pagina: String(pagina), porPagina: String(POR_PAGINA) });
        if (datasetId) {
            p.set('datasetId', datasetId);
            if (estadoLocal !== 'todas') p.set('estado', estadoLocal);
        } else {
            const v = filtros.valores;
            if (v.estado?.[0]) p.set('estado', v.estado[0]);
            if (v.origen?.[0]) p.set('origen', v.origen[0]);
            if (v.categoria?.[0]) p.set('categoriaId', v.categoria[0]);
            if (v.dataset?.[0]) p.set('datasetId', v.dataset[0]);
            if (desde) p.set('desde', desde);
            if (hasta) p.set('hasta', hasta);
        }
        return p.toString();
    }, [datasetId, estadoLocal, filtros.valores, desde, hasta, pagina]);

    // Al cambiar un filtro se vuelve a la primera página.
    const filtrosClave = consulta.replace(/(^|&)pagina=\d+/, '');
    const filtrosPrevios = useRef(filtrosClave);
    useEffect(() => {
        if (filtrosPrevios.current !== filtrosClave) {
            filtrosPrevios.current = filtrosClave;
            if (pagina !== 1) setPagina(1);
        }
    }, [filtrosClave, pagina]);

    const cargar = useCallback(async () => {
        const id = ++pedido.current;
        setCargando(true);
        setError(null);
        try {
            const res = await fetch(`/api/datasets/ejecuciones?${consulta}`);
            if (id !== pedido.current) return;
            if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudo cargar el historial'));
            const cuerpo = await res.json();
            if (id === pedido.current) setDatos({ items: cuerpo.items, total: cuerpo.total });
        } catch (e: any) {
            if (id === pedido.current) setError(e.message || 'No se pudo cargar el historial');
        } finally {
            if (id === pedido.current) setCargando(false);
        }
    }, [consulta]);

    useEffect(() => { cargar(); }, [cargar, version]);

    const definiciones: DefinicionFiltro[] = useMemo(() => global ? [
        {
            id: 'estado', etiqueta: 'Estado', multiple: false,
            opciones: [
                { valor: 'fallidas', etiqueta: 'Con error' },
                { valor: 'exitosas', etiqueta: 'Exitosas' },
                { valor: 'en_curso', etiqueta: 'En curso' },
            ],
        },
        {
            id: 'origen', etiqueta: 'Origen', multiple: false,
            opciones: Object.entries(ETIQUETA_ORIGEN).map(([valor, etiqueta]) => ({ valor, etiqueta })),
        },
        {
            id: 'categoria', etiqueta: 'Categoría', multiple: false,
            opciones: [...categorias.map(c => ({ valor: c.id, etiqueta: c.nombre })), { valor: 'sin', etiqueta: 'Sin categoría' }],
        },
        {
            id: 'dataset', etiqueta: 'Dataset', multiple: false,
            opciones: datasets.map(d => ({ valor: d.id, etiqueta: `${d.codigoDataset} · ${d.nombre}` })),
        },
    ] : [], [global, categorias, datasets]);

    const columnas: ColumnaTabla<EjecucionFila>[] = useMemo(() => [
        {
            id: 'fecha', encabezado: 'Fecha y hora', ancho: 136, ocultable: false, ordenable: false,
            valor: e => new Date(e.fechaEjecucion),
            celda: e => <span className="tabular-nums whitespace-nowrap">{formatDateTimeInline(e.fechaEjecucion)}</span>,
        },
        ...(global ? [{
            id: 'dataset', encabezado: 'Dataset', ancho: 200, ordenable: false,
            valor: (e: EjecucionFila) => `${e.dataset.codigoDataset} ${e.dataset.nombre}`,
            celda: (e: EjecucionFila) => (
                <span className="flex min-w-0 items-baseline gap-1.5">
                    <span className="text-muted-foreground tabular-nums shrink-0">{e.dataset.codigoDataset}</span>
                    <span className="truncate">{e.dataset.nombre}</span>
                    {e.dataset.eliminadoEn && <span className="text-[11px] text-muted-foreground shrink-0">(eliminado)</span>}
                </span>
            ),
        } as ColumnaTabla<EjecucionFila>] : []),
        { id: 'estado', encabezado: 'Estado', ancho: 120, ordenable: false, valor: e => e.estado, celda: e => <EstadoEjecucionBadge estado={e.estado} /> },
        { id: 'origen', encabezado: 'Origen', ancho: 92, ordenable: false, valor: e => origenLegible(e.origen) },
        {
            id: 'usuario', encabezado: 'Iniciada por', ancho: 148, ordenable: false, valor: e => iniciadoPor(e),
            celda: e => <span className="block truncate text-muted-foreground" title={iniciadoPor(e)}>{iniciadoPor(e)}</span>,
        },
        {
            id: 'duracion', encabezado: 'Duración', alinear: 'fin', ancho: 76, ordenable: false,
            valor: e => (e.estado === 'EnCurso' ? null : e.duracionMs),
            celda: e => <span className="tabular-nums">{e.estado === 'EnCurso' ? '…' : duracionLegible(e.duracionMs)}</span>,
        },
        {
            id: 'filas', encabezado: 'Filas', alinear: 'fin', ancho: 68, ordenable: false,
            valor: e => (e.estado === 'Exitosa' ? e.cantidadRegistros : null),
        },
        {
            id: 'error', encabezado: 'Mensaje', ordenable: false, oculta: !global,
            valor: e => e.mensajeError ?? '',
            celda: e => e.mensajeError ? <span className="block truncate max-w-[220px] xl:max-w-[250px] 2xl:max-w-[440px] text-danger-700 dark:text-danger-400" title={e.mensajeError}>{e.mensajeError}</span> : null,
        },
    ], [global]);

    const vacio = (
        <EmptyState
            title={filtros.activos > 0 || estadoLocal !== 'todas' || desde || hasta ? 'Ninguna ejecución coincide con los filtros' : 'Todavía no hay ejecuciones'}
            description={global ? 'Las ejecuciones manuales, programadas y de KPI quedan registradas acá.' : 'Ejecutá el dataset para ver el resultado acá.'}
        />
    );

    return (
        <div className="flex flex-col gap-3 min-h-0">
            {global ? (
                <FilterBar
                    filtros={definiciones}
                    valores={filtros.valores}
                    onCambio={filtros.setValor}
                    onLimpiar={() => { filtros.limpiar(); setDesde(''); setHasta(''); }}
                    extra={
                        <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                            <label htmlFor="ejec-desde">Desde</label>
                            <input id="ejec-desde" type="date" value={desde} max={hasta || undefined} onChange={e => setDesde(e.target.value)} className="input h-8 min-h-0 w-[136px] text-sm" />
                            <label htmlFor="ejec-hasta">hasta</label>
                            <input id="ejec-hasta" type="date" value={hasta} min={desde || undefined} onChange={e => setHasta(e.target.value)} className="input h-8 min-h-0 w-[136px] text-sm" />
                        </div>
                    }
                />
            ) : (
                <SegmentedControl<FiltroEstado>
                    label="Estado de las ejecuciones"
                    value={estadoLocal}
                    onChange={setEstadoLocal}
                    options={[{ value: 'todas', label: 'Todas' }, { value: 'exitosas', label: 'Exitosas' }, { value: 'fallidas', label: 'Con error' }]}
                    className="self-start"
                />
            )}
            <DataTable
                etiqueta={global ? 'Ejecuciones de datasets' : 'Ejecuciones del dataset'}
                datos={datos.items}
                columnas={columnas}
                idFila={e => e.id}
                unidad={['ejecución', 'ejecuciones']}
                genero="f"
                claveVista={global ? 'datasets-ejecuciones' : undefined}
                onFila={onAbrir}
                filaActiva={filaActiva}
                cargando={cargando}
                error={error}
                onReintentar={cargar}
                vacio={vacio}
                resumen={cargando && datos.total === 0 ? undefined : (
                    <span className="tabular-nums">
                        {datos.total.toLocaleString('es-AR')} {datos.total === 1 ? 'ejecución' : 'ejecuciones'}
                        {datos.total > POR_PAGINA && ` · página ${pagina} de ${Math.ceil(datos.total / POR_PAGINA)}`}
                    </span>
                )}
            />
            {datos.total > POR_PAGINA && (
                <Pagination page={pagina} pageSize={POR_PAGINA} total={datos.total} onPageChange={setPagina} />
            )}
        </div>
    );
}

export default ListaEjecuciones;
