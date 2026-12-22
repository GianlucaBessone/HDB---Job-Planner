'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
    columnOrderingFeature,
    columnVisibilityFeature,
    createSortedRowModel,
    rowSortingFeature,
    tableFeatures,
    useTable,
    type ColumnDef,
    type Row,
    type SortingState,
    type Updater,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleHelp, Download, SearchX } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useViewState } from '@/lib/hooks/useViewState';
import { useConfigurableColumns } from '@/lib/hooks/useConfigurableColumns';
import { agruparFilas } from '@/lib/tablas/agrupar';
import { compararValores, textoValor, type ValorCelda } from '@/lib/tablas/valores';
import { descargarArchivo, generarCSV, nombreArchivoCSV } from '@/lib/tablas/csv';
import { aplicarSeleccion, rangoEntre } from '@/lib/tablas/seleccion';
import { ColumnPicker } from './ColumnPicker';
import { BarraSeleccion, type useSeleccion } from './BarraSeleccion';
import { EmptyState, ErrorState, Skeleton } from './States';
import { Tooltip } from './Tooltip';

export type { ValorCelda };

export interface ColumnaTabla<T> {
    id: string;
    /** Texto del encabezado; también nombra la columna en "Columnas" y en el CSV. */
    encabezado: string;
    /** Valor plano de la fila: ordena, se exporta y se muestra si no hay `celda`. */
    valor?: (fila: T) => ValorCelda;
    /** Contenido de la celda. Si falta, se muestra el valor formateado. */
    celda?: (fila: T) => React.ReactNode;
    alinear?: 'inicio' | 'centro' | 'fin';
    /** Ancho en px. Sin ancho, la columna toma el espacio que necesita. */
    ancho?: number;
    /** Por defecto se puede ordenar si tiene `valor`. */
    ordenable?: boolean;
    /** false = siempre visible (no aparece como opción en "Columnas"). */
    ocultable?: boolean;
    /** Oculta al entrar; el usuario la puede mostrar desde "Columnas". */
    oculta?: boolean;
    /** Por defecto se exporta si tiene `valor`. */
    exportable?: boolean;
    /** Ayuda breve del encabezado. */
    ayuda?: string;
    /** Clases extra para las celdas de esta columna. */
    clase?: string;
    /**
     * 'fin' = queda fija a la derecha cuando la tabla no entra a lo ancho (típico: la columna de acciones).
     * Usar solo en la última columna.
     */
    fija?: 'fin';
}

export interface AgrupacionTabla<T> {
    /** Clave del grupo de cada fila; vacía = "Sin grupo". */
    clave: (fila: T) => string | null | undefined;
    /** Orden explícito de los grupos (el resto va alfabético, y "Sin grupo" al final). */
    orden?: string[];
    /** Título del grupo. Por defecto, la clave. */
    etiqueta?: (clave: string, filas: T[]) => React.ReactNode;
    /** Resumen a la derecha del título (p. ej. "2 con error"). */
    resumen?: (filas: T[]) => React.ReactNode;
    /** Nombre del grupo vacío. */
    sinGrupo?: string;
}

type Seleccion = Pick<ReturnType<typeof useSeleccion>, 'ids' | 'poner' | 'limpiar' | 'recortar'>;

export interface DataTableProps<T> {
    /** Nombre accesible de la tabla ("Datasets"). */
    etiqueta: string;
    datos: T[];
    columnas: ColumnaTabla<T>[];
    idFila: (fila: T) => string;
    /** "dataset"/"datasets": contador y barra de selección. */
    unidad?: [singular: string, plural: string];
    /** Género de la unidad ("seleccionados"/"seleccionadas"). Por defecto, masculino. */
    genero?: 'f' | 'm';
    /** Nombre de la fila para lectores de pantalla ("Seleccionar DS-001"). */
    nombreFila?: (fila: T) => string;
    /**
     * Clave para recordar, por usuario, el orden y las columnas visibles. Con clave aparece
     * el botón "Columnas".
     */
    claveVista?: string;
    ordenInicial?: { id: string; desc?: boolean };
    agrupar?: AgrupacionTabla<T> | null;
    /** Selección múltiple (de `useSeleccion`). Con selección aparece la casilla de cada fila. */
    seleccion?: Seleccion;
    /** Filas que se pueden seleccionar (por defecto, todas). Las demás muestran la casilla deshabilitada. */
    seleccionable?: (fila: T) => boolean;
    /** Motivo que se muestra en la casilla deshabilitada. */
    motivoNoSeleccionable?: (fila: T) => string | undefined;
    /**
     * Conserva las filas elegidas aunque dejen de verse por un filtro (para armar una selección
     * buscando de a una). La pantalla limpia la selección cuando cambia de contexto.
     */
    conservarSeleccion?: boolean;
    /** Acciones masivas que se muestran con filas seleccionadas. */
    accionesSeleccion?: React.ReactNode;
    /** Clic o Enter en la fila. Los clics en botones, enlaces y campos de la fila no lo disparan. */
    onFila?: (fila: T) => void;
    /**
     * Detalle desplegable debajo de la fila (null = la fila no se despliega). Agrega una columna con el botón para
     * desplegar; sin `onFila`, el clic en la fila también lo despliega.
     */
    detalle?: (fila: T) => React.ReactNode | null;
    /** Nombre del detalle para el botón ("indicadores de OKR-001"). */
    nombreDetalle?: (fila: T) => string;
    /** Fila resaltada (la abierta en el panel de detalle). */
    filaActiva?: string | null;
    claseFila?: (fila: T) => string | undefined;
    cargando?: boolean;
    error?: string | null;
    onReintentar?: () => void;
    /** Estado vacío propio (sin datos o sin resultados por filtros). */
    vacio?: React.ReactNode;
    /** Nombre base del CSV. Con nombre aparece el botón "Exportar". */
    exportar?: string;
    /** Contenido a la izquierda de la barra de la tabla (reemplaza el contador). */
    resumen?: React.ReactNode;
    /** Botones a la derecha de la barra de la tabla. */
    acciones?: React.ReactNode;
    /** Alto máximo del área con scroll; el encabezado queda fijo. */
    altoMaximo?: string;
    className?: string;
}

const features = tableFeatures({
    columnVisibilityFeature,
    columnOrderingFeature,
    rowSortingFeature,
    sortedRowModel: createSortedRowModel(),
});

type Columna<T> = ColumnDef<typeof features, T, any>;

/**
 * Celda de una columna fija a la derecha: fondo opaco (la fila de abajo pasa por detrás al desplazarse) y,
 * encima, el mismo tono translúcido que la fila tiene al pasar el mouse o estar activa. La capa va con
 * z-index negativo dentro del contexto de la celda: queda sobre el fondo y debajo del contenido.
 */
function claseFija(desborda: boolean, resaltada: boolean): string {
    return cn(
        'sticky right-0 z-[1] bg-card before:pointer-events-none before:absolute before:inset-0 before:-z-[1] before:content-[""]',
        resaltada ? 'before:bg-brand-50 dark:before:bg-brand-950/40' : 'group-hover/fila:before:bg-slate-50',
        // En oscuro, globals.css redefine el hover de la fila (.dark .hover\:bg-slate-50:hover); acá se replica.
        'dark:group-hover/fila:before:bg-[rgb(var(--neutral-700)/0.5)]',
        desborda && 'shadow-[inset_1px_0_0_rgb(var(--border))]',
    );
}

const ALINEAR = { inicio: 'text-left', centro: 'text-center', fin: 'text-right' } as const;
const JUSTIFICAR = { inicio: 'justify-start', centro: 'justify-center', fin: 'justify-end' } as const;
const INTERACTIVO = 'button, a, input, select, textarea, label, [role="menuitem"], [data-sin-clic-fila]';

function Casilla({ checked, indeterminate, onChange, etiqueta, disabled, title }: { checked: boolean; indeterminate?: boolean; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; etiqueta: string; disabled?: boolean; title?: string }) {
    const ref = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (ref.current) ref.current.indeterminate = !!indeterminate && !checked;
    }, [indeterminate, checked]);
    return (
        <input
            ref={ref}
            type="checkbox"
            className="w-4 h-4 align-middle accent-primary disabled:opacity-40 disabled:cursor-not-allowed"
            checked={checked}
            onChange={onChange}
            aria-label={etiqueta}
            disabled={disabled}
            title={title}
        />
    );
}

/**
 * Tabla de datos del sistema (DESIGN_SYSTEM §2.13): filas de 36 px, orden por columna,
 * columnas visibles por usuario, agrupación plegable, selección múltiple, encabezado fijo,
 * exportación a CSV y estados de carga, vacío y error. Sobre TanStack Table (sin estilos propios).
 */
export function DataTable<T>({
    etiqueta,
    datos,
    columnas,
    idFila,
    unidad = ['fila', 'filas'],
    genero,
    nombreFila,
    claveVista,
    ordenInicial,
    agrupar,
    seleccion,
    seleccionable,
    motivoNoSeleccionable,
    conservarSeleccion = false,
    accionesSeleccion,
    onFila,
    detalle,
    nombreDetalle,
    filaActiva,
    claseFila,
    cargando = false,
    error,
    onReintentar,
    vacio,
    exportar,
    resumen,
    acciones,
    altoMaximo,
    className,
}: DataTableProps<T>) {
    const porId = useMemo(() => new Map(columnas.map(c => [c.id, c])), [columnas]);

    // ¿La tabla es más ancha que su contenedor? Solo entonces la columna fija marca su borde.
    const contenedor = useRef<HTMLDivElement>(null);
    const idBase = useId();
    const [desborda, setDesborda] = useState(false);
    const hayFija = columnas.some(c => c.fija);
    useEffect(() => {
        const caja = contenedor.current;
        if (!hayFija || !caja || typeof ResizeObserver === 'undefined') return;
        const medir = () => setDesborda(caja.scrollWidth > caja.clientWidth + 1);
        const observador = new ResizeObserver(medir);
        observador.observe(caja);
        const tabla = caja.querySelector('table');
        if (tabla) observador.observe(tabla);
        medir();
        return () => observador.disconnect();
    }, [hayFija]);

    // Columnas visibles y su orden: mismas preferencias por usuario que el resto de las grillas.
    const firma = columnas.map(c => `${c.id}:${c.oculta ? 0 : 1}`).join('|');
    const ordenPorDefecto = useMemo(() => columnas.map(c => ({ key: c.id, visible: !c.oculta })), [firma]); // eslint-disable-line react-hooks/exhaustive-deps
    const sinAnchos = useMemo(() => ({}), []);
    const cols = useConfigurableColumns({ moduleKey: claveVista ? `tabla_${claveVista}` : '', defaultOrder: ordenPorDefecto, defaultWidths: sinAnchos });
    const fijas = useMemo(() => new Set(columnas.filter(c => c.ocultable === false).map(c => c.id)), [columnas]);
    const columnasElegibles = cols.columnOrder.filter(c => !fijas.has(c.key));
    const etiquetas = useMemo(() => Object.fromEntries(columnas.map(c => [c.id, c.encabezado])), [columnas]);
    const columnVisibility = useMemo(
        () => Object.fromEntries(cols.columnOrder.map(c => [c.key, fijas.has(c.key) ? true : c.visible])),
        [cols.columnOrder, fijas]
    );
    const columnOrder = useMemo(() => cols.columnOrder.map(c => c.key), [cols.columnOrder]);

    // El orden elegido se recuerda en la sesión solo si la tabla tiene clave.
    const ordenBase: SortingState = ordenInicial ? [{ id: ordenInicial.id, desc: !!ordenInicial.desc }] : [];
    const [vista, setVista] = useViewState<{ orden: SortingState }>(`tabla:${claveVista ?? 'sin-clave'}`, { orden: ordenBase });
    const [ordenLocal, setOrdenLocal] = useState<SortingState>(ordenBase);
    const ordenActual = claveVista ? vista.orden : ordenLocal;
    const sorting = ordenActual.filter(s => porId.has(s.id));
    const onSortingChange = (u: Updater<SortingState>) => {
        const siguiente = typeof u === 'function' ? u(sorting) : u;
        if (claveVista) setVista({ orden: siguiente });
        else setOrdenLocal(siguiente);
    };

    const defs = useMemo<Columna<T>[]>(
        () =>
            columnas.map(c => ({
                id: c.id,
                header: c.encabezado,
                accessorFn: (fila: T) => {
                    const v = c.valor?.(fila);
                    return v === null || v === '' ? undefined : v;
                },
                enableSorting: c.ordenable ?? !!c.valor,
                enableHiding: c.ocultable ?? true,
                sortUndefined: 'last' as const,
                // Primer clic siempre ascendente, también en números y fechas (como en una planilla).
                sortDescFirst: false,
                sortFn: (a: Row<typeof features, T>, b: Row<typeof features, T>, id: string) => compararValores(a.getValue(id), b.getValue(id)),
            })),
        [columnas]
    );

    const table = useTable({
        features,
        columns: defs,
        data: datos,
        getRowId: (fila: T) => idFila(fila),
        state: { sorting, columnVisibility, columnOrder },
        onSortingChange,
        enableSortingRemoval: true,
        enableMultiSort: false,
    });

    // La selección no guarda filas que ya no están (al filtrar o recargar).
    const seleccionRef = useRef(seleccion);
    seleccionRef.current = seleccion;
    useEffect(() => {
        if (!conservarSeleccion) seleccionRef.current?.recortar(datos.map(idFila));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [datos, conservarSeleccion]);

    const filas = table.getRowModel().rows;
    const visibles = table.getVisibleLeafColumns();
    const totalColumnas = visibles.length + (seleccion ? 1 : 0) + (detalle ? 1 : 0);

    const [desplegadas, setDesplegadas] = useState<Set<string>>(new Set());
    const alternarDetalle = (id: string) =>
        setDesplegadas(prev => {
            const n = new Set(prev);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
        });

    const [plegados, setPlegados] = useState<Set<string>>(new Set());
    const grupos = useMemo(
        () => (agrupar ? agruparFilas(filas, r => agrupar.clave(r.original), agrupar.orden) : null),
        [filas, agrupar]
    );
    const alternarGrupo = (clave: string) =>
        setPlegados(prev => {
            const n = new Set(prev);
            if (n.has(clave)) n.delete(clave);
            else n.add(clave);
            return n;
        });
    const todosPlegados = !!grupos && grupos.length > 0 && grupos.every(g => plegados.has(g.clave));

    // Orden de las filas en pantalla. El CSV lleva todas (también las de grupos plegados);
    // Shift + clic solo marca las que se ven.
    const ordenAgrupado = useMemo(() => (grupos ? grupos.reduce<typeof filas>((acc, g) => acc.concat(g.filas), []) : filas), [grupos, filas]);
    const ordenVisible = useMemo(
        () => (grupos ? grupos.reduce<typeof filas>((acc, g) => (plegados.has(g.clave) ? acc : acc.concat(g.filas)), []) : filas),
        [grupos, filas, plegados]
    );

    // Selección: casilla por fila, Shift + clic marca el rango visible y la del encabezado, todo.
    const ancla = useRef<string | null>(null);
    const idsDatos = useMemo(
        () => (seleccionable ? datos.filter(seleccionable) : datos).map(idFila),
        [datos, idFila, seleccionable]
    );
    const alternarFila = (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
        if (!seleccion) return;
        const marcar = !seleccion.ids.has(id);
        const conShift = !!(e.nativeEvent as MouseEvent).shiftKey;
        const elegibles = new Set(idsDatos);
        const ids = conShift ? rangoEntre(ordenVisible.map(r => r.id), ancla.current, id).filter(i => elegibles.has(i)) : [id];
        seleccion.poner(aplicarSeleccion(seleccion.ids, ids, marcar));
        ancla.current = id;
    };
    const seleccionadasVisibles = seleccion ? idsDatos.filter(id => seleccion.ids.has(id)).length : 0;
    const todasMarcadas = idsDatos.length > 0 && seleccionadasVisibles === idsDatos.length;
    // Marca o desmarca las filas visibles sin tocar las elegidas que un filtro esconde.
    const marcarVisibles = (marcar: boolean) => seleccion?.poner(aplicarSeleccion(seleccion.ids, idsDatos, marcar));

    const exportarCSV = () => {
        const exportables = visibles.map(c => porId.get(c.id)!).filter(c => c && (c.exportable ?? !!c.valor));
        const contenido = generarCSV(
            exportables.map(c => c.encabezado),
            ordenAgrupado.map(r => exportables.map(c => c.valor?.(r.original)))
        );
        descargarArchivo(nombreArchivoCSV(exportar || etiqueta), contenido);
    };

    const clicFila = (e: React.MouseEvent, fila: T) => {
        if ((e.target as HTMLElement).closest(INTERACTIVO)) return;
        if (onFila) onFila(fila);
        else if (detalle && detalle(fila) !== null) alternarDetalle(idFila(fila));
    };
    const filaClicable = !!onFila || !!detalle;

    const renderFila = (row: Row<typeof features, T>) => {
        const id = row.id;
        const activa = filaActiva === id;
        const seleccionada = !!seleccion?.ids.has(id);
        const elegible = !seleccionable || seleccionable(row.original);
        const contenidoDetalle = detalle ? detalle(row.original) : null;
        const desplegada = contenidoDetalle !== null && desplegadas.has(id);
        const idDetalle = `${idBase}-detalle-${id}`;
        return (
            <React.Fragment key={id}>
            <tr
                onClick={filaClicable ? e => clicFila(e, row.original) : undefined}
                onKeyDown={onFila ? e => { if (e.key === 'Enter' && e.target === e.currentTarget) onFila(row.original); } : undefined}
                tabIndex={onFila ? 0 : undefined}
                aria-selected={seleccion ? seleccionada : undefined}
                data-activa={activa || undefined}
                className={cn(
                    'group/fila border-b border-border last:border-b-0 transition-colors duration-100',
                    (onFila || contenidoDetalle !== null) && 'cursor-pointer',
                    desplegada && 'border-b-0',
                    activa || seleccionada ? 'bg-brand-50 dark:bg-brand-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40',
                    claseFila?.(row.original)
                )}
            >
                {seleccion && (
                    <td className="w-10 text-center" data-sin-clic-fila>
                        <Casilla
                            checked={seleccionada}
                            onChange={e => alternarFila(id, e)}
                            etiqueta={`${elegible ? 'Seleccionar' : 'No se puede seleccionar'} ${nombreFila ? nombreFila(row.original) : 'fila'}`}
                            disabled={!elegible}
                            title={elegible ? undefined : motivoNoSeleccionable?.(row.original)}
                        />
                    </td>
                )}
                {detalle && (
                    <td className="w-8 !pr-0" data-sin-clic-fila>
                        {contenidoDetalle !== null && (
                            <button
                                type="button"
                                onClick={() => alternarDetalle(id)}
                                aria-expanded={desplegada}
                                aria-controls={desplegada ? idDetalle : undefined}
                                aria-label={`${desplegada ? 'Ocultar' : 'Ver'} ${nombreDetalle ? nombreDetalle(row.original) : 'detalle'}`}
                                className="btn-icon-inline flex items-center justify-center w-6 h-6 rounded text-muted-foreground hover:text-foreground hover:bg-surface-sunken"
                            >
                                <ChevronRight className={cn('w-4 h-4 transition-transform duration-150', desplegada && 'rotate-90')} aria-hidden="true" />
                            </button>
                        )}
                    </td>
                )}
                {row.getVisibleCells().map(cell => {
                    const c = porId.get(cell.column.id)!;
                    const contenido = c.celda ? c.celda(row.original) : textoValor(cell.getValue() as ValorCelda);
                    return (
                        <td
                            key={cell.id}
                            className={cn(
                                'text-foreground', ALINEAR[c.alinear ?? 'inicio'], c.alinear === 'fin' && 'tabular-nums', c.clase,
                                c.fija && claseFija(desborda, activa || seleccionada),
                            )}
                        >
                            {contenido ?? <span className="text-muted-foreground">—</span>}
                        </td>
                    );
                })}
            </tr>
            {desplegada && (
                <tr id={idDetalle} className="border-b border-border last:border-b-0 bg-surface-sunken/60">
                    <td colSpan={totalColumnas} className="!h-auto !py-0">
                        {contenidoDetalle}
                    </td>
                </tr>
            )}
            </React.Fragment>
        );
    };

    const cantidad = datos.length;
    const seleccionadas = seleccion?.ids.size ?? 0;
    const mostrarBarra = seleccion && seleccionadas > 0;

    let cuerpo: React.ReactNode;
    if (error) {
        cuerpo = (
            <tr>
                <td colSpan={totalColumnas} className="!h-auto">
                    <ErrorState description={error} onRetry={onReintentar} />
                </td>
            </tr>
        );
    } else if (cargando && cantidad === 0) {
        cuerpo = Array.from({ length: 6 }, (_, i) => (
            <tr key={`esqueleto-${i}`} className="border-b border-border last:border-b-0">
                {Array.from({ length: totalColumnas }, (__, j) => (
                    <td key={j}>
                        <Skeleton className={cn('h-3.5', j === 0 ? 'w-3/4' : 'w-1/2')} />
                    </td>
                ))}
            </tr>
        ));
    } else if (cantidad === 0) {
        cuerpo = (
            <tr>
                <td colSpan={totalColumnas} className="!h-auto">
                    {vacio ?? <EmptyState compact icon={<SearchX />} title="Sin resultados" description="No hay datos para mostrar." />}
                </td>
            </tr>
        );
    } else if (grupos) {
        cuerpo = grupos.map(g => {
            const plegado = plegados.has(g.clave);
            const originales = g.filas.map(r => r.original);
            return (
                <React.Fragment key={`grupo-${g.clave}`}>
                    <tr className="border-b border-border bg-surface-sunken">
                        <td colSpan={totalColumnas}>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => alternarGrupo(g.clave)}
                                    aria-expanded={!plegado}
                                    className="btn-icon-inline flex items-center gap-1.5 min-w-0 text-[13px] font-semibold text-foreground hover:text-primary"
                                >
                                    <ChevronRight className={cn('w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-150', !plegado && 'rotate-90')} aria-hidden="true" />
                                    <span className="truncate">{agrupar?.etiqueta?.(g.clave, originales) ?? (g.clave || agrupar?.sinGrupo || 'Sin grupo')}</span>
                                </button>
                                <span className="text-xs text-muted-foreground tabular-nums">{g.filas.length}</span>
                                {/* Junto a la cantidad, no a la derecha: con scroll horizontal, la derecha queda fuera de la vista. */}
                                {agrupar?.resumen && <span className="ml-2 flex min-w-0 items-center gap-2 text-xs">{agrupar.resumen(originales)}</span>}
                            </div>
                        </td>
                    </tr>
                    {!plegado && g.filas.map(renderFila)}
                </React.Fragment>
            );
        });
    } else {
        cuerpo = filas.map(renderFila);
    }

    return (
        <div className={cn('surface overflow-hidden flex flex-col', className)}>
            {mostrarBarra ? (
                <BarraSeleccion
                    total={idsDatos.length}
                    seleccionadas={seleccionadas}
                    onTodas={() => marcarVisibles(true)}
                    onNinguna={() => seleccion.limpiar()}
                    unidad={unidad}
                    genero={genero ?? (unidad[0] === 'fila' ? 'f' : 'm')}
                    className="rounded-none border-0 border-b"
                >
                    {accionesSeleccion}
                </BarraSeleccion>
            ) : (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border min-h-[44px]">
                    <div className="flex items-center gap-2 min-w-0 text-[13px] text-muted-foreground" aria-live="polite">
                        {resumen ?? (
                            <span className="tabular-nums">
                                {cargando && cantidad === 0 ? 'Cargando…' : `${cantidad.toLocaleString('es-AR')} ${cantidad === 1 ? unidad[0] : unidad[1]}`}
                            </span>
                        )}
                    </div>
                    <span className="flex-1" />
                    {acciones}
                    {grupos && grupos.length > 1 && (
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setPlegados(todosPlegados ? new Set() : new Set(grupos.map(g => g.clave)))}
                        >
                            {todosPlegados ? <ChevronsUpDown aria-hidden="true" /> : <ChevronsDownUp aria-hidden="true" />}
                            <span className="hidden sm:inline">{todosPlegados ? 'Expandir grupos' : 'Contraer grupos'}</span>
                        </button>
                    )}
                    {exportar !== undefined && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={exportarCSV} disabled={cantidad === 0} title="Exportar a CSV las filas filtradas, con las columnas visibles">
                            <Download aria-hidden="true" />
                            <span className="hidden sm:inline">Exportar</span>
                        </button>
                    )}
                    {claveVista && columnasElegibles.length > 1 && (
                        <ColumnPicker
                            columnOrder={columnasElegibles}
                            labels={etiquetas}
                            draggedIdx={cols.draggedIdx === null ? null : columnasElegibles.indexOf(cols.columnOrder[cols.draggedIdx])}
                            onToggle={cols.toggleColumn}
                            onReset={cols.resetColumns}
                            onDragStart={i => cols.onDragStart(cols.columnOrder.indexOf(columnasElegibles[i]))}
                            onDragOver={(e, i) => cols.onDragOver(e, cols.columnOrder.indexOf(columnasElegibles[i]))}
                            onDragEnd={cols.onDragEnd}
                        />
                    )}
                </div>
            )}
            {/* min-h-0 + flex-1: si la tabla ocupa un alto fijo (className="flex-1"), el scroll queda adentro. */}
            <div ref={contenedor} className="min-h-0 flex-1 overflow-auto" style={altoMaximo ? { maxHeight: altoMaximo } : undefined}>
                <table className={cn('w-full border-collapse', cargando && cantidad > 0 && 'opacity-60')} aria-label={etiqueta} aria-busy={cargando || undefined}>
                    <thead>
                        <tr>
                            {seleccion && (
                                <th className="sticky top-0 z-[1] w-10 bg-card text-center shadow-[inset_0_-1px_0_rgb(var(--border))]">
                                    <Casilla
                                        checked={todasMarcadas}
                                        indeterminate={seleccionadasVisibles > 0}
                                        onChange={() => marcarVisibles(!todasMarcadas)}
                                        etiqueta="Seleccionar todas las filas"
                                        disabled={idsDatos.length === 0}
                                    />
                                </th>
                            )}
                            {detalle && (
                                <th className="sticky top-0 z-[1] w-8 bg-card shadow-[inset_0_-1px_0_rgb(var(--border))]">
                                    <span className="sr-only">Detalle</span>
                                </th>
                            )}
                            {table.getHeaderGroups()[0]?.headers.map(header => {
                                const c = porId.get(header.column.id)!;
                                const orden = header.column.getIsSorted();
                                const ordenable = header.column.getCanSort();
                                const alinear = c.alinear ?? 'inicio';
                                const titulo = (
                                    <span className="inline-flex items-center gap-1">
                                        {c.encabezado}
                                        {ordenable &&
                                            (orden === 'asc' ? (
                                                <ArrowUp className="w-3 h-3 text-foreground" aria-hidden="true" />
                                            ) : orden === 'desc' ? (
                                                <ArrowDown className="w-3 h-3 text-foreground" aria-hidden="true" />
                                            ) : (
                                                <ChevronsUpDown className="w-3 h-3 opacity-0 group-hover/th:opacity-60" aria-hidden="true" />
                                            ))}
                                    </span>
                                );
                                return (
                                    <th
                                        key={header.id}
                                        scope="col"
                                        aria-sort={orden === 'asc' ? 'ascending' : orden === 'desc' ? 'descending' : undefined}
                                        style={c.ancho ? { width: c.ancho, minWidth: c.ancho } : undefined}
                                        className={cn(
                                            'group/th sticky top-0 z-[1] bg-card whitespace-nowrap shadow-[inset_0_-1px_0_rgb(var(--border))]', ALINEAR[alinear],
                                            c.fija && cn('right-0 z-[3]', desborda && 'shadow-[inset_0_-1px_0_rgb(var(--border)),inset_1px_0_0_rgb(var(--border))]'),
                                        )}
                                    >
                                        <div className={cn('flex items-center gap-1', JUSTIFICAR[alinear])}>
                                            {ordenable ? (
                                                <button
                                                    type="button"
                                                    onClick={header.column.getToggleSortingHandler()}
                                                    className="btn-icon-inline hover:text-foreground"
                                                    // El botón hereda el estilo del encabezado (§2.13); el preflight lo anula en <button>.
                                                    style={{ textTransform: 'inherit', letterSpacing: 'inherit', fontWeight: 'inherit' }}
                                                    title={`Ordenar por ${c.encabezado.toLowerCase()}`}
                                                >
                                                    {titulo}
                                                </button>
                                            ) : (
                                                titulo
                                            )}
                                            {c.ayuda && (
                                                <Tooltip content={<span className="normal-case tracking-normal font-normal">{c.ayuda}</span>} side="bottom">
                                                    <span tabIndex={0} className="inline-flex text-muted-foreground cursor-help" aria-label={c.ayuda}>
                                                        <CircleHelp className="w-3.5 h-3.5" aria-hidden="true" />
                                                    </span>
                                                </Tooltip>
                                            )}
                                        </div>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody>{cuerpo}</tbody>
                </table>
            </div>
        </div>
    );
}

export default DataTable;
