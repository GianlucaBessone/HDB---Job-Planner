'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
    ArrowLeft, ArrowUpRight, Copy, Database, DatabaseZap, Eye, EyeOff, KeyRound, Link2, Lock, Pencil, RefreshCw, Search, Table as TableIcon,
} from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import { showToast } from '@/components/Toast';
import {
    Badge, BarraAvance, Button, DataTable, EmptyState, ErrorState, FilterBar, Panel, Skeleton, Tooltip, useSeleccion,
} from '@/components/ui';
import type { ColumnaTabla, DefinicionFiltro, ValoresFiltro } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDateTimeInline } from '@/lib/formatDate';
import { useViewState } from '@/lib/hooks/useViewState';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { useAcceso } from '@/lib/store/useAccessStore';
import { coincideBusqueda, coincideFiltro, normalizarTexto, opcionesDesde } from '@/lib/tablas/filtrar';
import { CATEGORIAS_TIPO, generarSelect, ordenarComoLista, tipoLegible, type CategoriaTipo } from '@/lib/datos/diccionarioSQL';
import { guardarBorradorDataset } from '@/lib/datos/borradorDataset';

interface TablaResumen {
    id: string;
    nombreTabla: string;
    descripcion: string | null;
    cantidadRegistros: number | null;
    ultimaActualizacion: string | null;
    oculta: boolean;
    protegida: boolean;
    motivoProteccion: string | null;
    _count?: { campos: number };
    nombresCampos?: string[];
}

interface Campo {
    id: string;
    nombreCampo: string;
    tipoDato: string;
    longitud: number | null;
    permiteNulos: boolean;
    esClavePrimaria: boolean;
    esClaveForanea: boolean;
    referenciaTabla: string | null;
    referenciaCampo: string | null;
    referenciaTablaId: string | null;
    descripcion: string | null;
    ejemploValor: string | null;
    protegida: boolean;
    motivoProteccion: string | null;
}

interface Referencia {
    tablaId: string;
    tabla: string;
    tablaOculta: boolean;
    campo: string;
    referenciaCampo: string | null;
}

interface TablaDetalle extends Omit<TablaResumen, '_count' | 'nombresCampos'> {
    campos: Campo[];
    referenciadaPor: Referencia[];
}

type Progreso = { actual: number; total: number; tabla: string };

const FILTROS_CAMPOS_VACIOS = { busqueda: '', valores: {} as ValoresFiltro };
const CLAVES: Record<string, string> = { pk: 'Clave primaria', fk: 'Clave foránea', no: 'Sin clave' };
const claveDe = (c: Campo) => (c.esClavePrimaria ? 'pk' : c.esClaveForanea ? 'fk' : 'no');
const numero = (n: number | null | undefined) => (n ?? 0).toLocaleString('es-AR');

async function leerError(res: Response, porDefecto: string) {
    try {
        const data = await res.json();
        return typeof data?.error === 'string' ? data.error : porDefecto;
    } catch {
        return porDefecto;
    }
}

export default function DiccionarioCliente() {
    const router = useRouter();
    const acceso = useAcceso();
    const puedeEditar = acceso.cargado && acceso.puede('diccionario.editar');
    const puedeCrearDataset = acceso.cargado && acceso.puede('datasets.gestionar');

    const [vista, setVista] = useViewState('diccionario-datos-filters', {
        search: '',
        incluirOcultas: false,
        tablaId: null as string | null,
    });
    const { search, incluirOcultas } = vista;
    const tablaId = vista.tablaId ?? null;

    const [tablas, setTablas] = useState<TablaResumen[]>([]);
    const [cargando, setCargando] = useState(true);
    const [errorLista, setErrorLista] = useState<string | null>(null);

    const [detalle, setDetalle] = useState<TablaDetalle | null>(null);
    const [cargandoDetalle, setCargandoDetalle] = useState(false);
    const [errorDetalle, setErrorDetalle] = useState<string | null>(null);

    const [filtrosCampos, setFiltrosCampos] = useState(FILTROS_CAMPOS_VACIOS);
    const seleccion = useSeleccion();
    const [editandoCampo, setEditandoCampo] = useState<string | null>(null);
    const [descripcionTabla, setDescripcionTabla] = useState('');
    const [verTodasReferencias, setVerTodasReferencias] = useState(false);
    const [progreso, setProgreso] = useState<Progreso | null>(null);

    // ── Datos ──────────────────────────────────────────────────────────────
    const cargarTablas = useCallback(async () => {
        setCargando(true);
        setErrorLista(null);
        try {
            const res = await fetch(`/api/diccionario-datos?incluirOcultas=${incluirOcultas}&nombresCampos=true`);
            if (!res.ok) throw new Error(await leerError(res, 'No se pudo cargar el diccionario'));
            setTablas(await res.json());
        } catch (err) {
            setErrorLista(err instanceof Error ? err.message : 'No se pudo cargar el diccionario');
        } finally {
            setCargando(false);
        }
    }, [incluirOcultas]);

    // Solo vale la respuesta del último pedido: si se cambia de tabla rápido, una respuesta
    // atrasada no puede pisar la tabla abierta (ni recibir sus cambios).
    const ultimoPedido = useRef(0);
    const cargarDetalle = useCallback(async (id: string) => {
        const pedido = ++ultimoPedido.current;
        const vigente = () => pedido === ultimoPedido.current;
        setCargandoDetalle(true);
        setErrorDetalle(null);
        try {
            const res = await fetch(`/api/diccionario-datos/${id}`);
            if (!vigente()) return;
            if (res.status === 404) {
                setDetalle(null);
                setVista({ tablaId: null });
                return;
            }
            if (!res.ok) throw new Error(await leerError(res, 'No se pudo cargar la tabla'));
            const data: TablaDetalle = await res.json();
            if (!vigente()) return;
            setDetalle(data);
            setDescripcionTabla(data.descripcion ?? '');
        } catch (err) {
            if (vigente()) setErrorDetalle(err instanceof Error ? err.message : 'No se pudo cargar la tabla');
        } finally {
            if (vigente()) setCargandoDetalle(false);
        }
    }, [setVista]);

    useEffect(() => {
        cargarTablas();
    }, [cargarTablas]);

    useEffect(() => {
        if (tablaId) cargarDetalle(tablaId);
        else setDetalle(null);
    }, [tablaId, cargarDetalle]);

    // Atajo del buscador global.
    const registerCommand = useCommandStore(s => s.registerCommand);
    const unregisterCommand = useCommandStore(s => s.unregisterCommand);
    const ultimas = useRef({ cargarTablas });
    ultimas.current = { cargarTablas };
    useEffect(() => {
        registerCommand({
            id: 'diccionario-refresh',
            label: 'Actualizar diccionario',
            category: 'Contextual',
            keys: ['ctrl', 'r'],
            action: () => ultimas.current.cargarTablas(),
        });
        return () => unregisterCommand('diccionario-refresh');
    }, [registerCommand, unregisterCommand]);

    // ── Lista de tablas ────────────────────────────────────────────────────
    const consulta = normalizarTexto(search);
    // Primero las tablas cuyo nombre coincide (exacto, empieza, contiene), después por descripción
    // y al final las que solo tienen un campo con ese nombre.
    const tablasFiltradas = useMemo(() => {
        if (!consulta) return tablas.map(t => ({ tabla: t, camposCoincidentes: [] as string[] }));
        const encontradas: { tabla: TablaResumen; camposCoincidentes: string[]; rango: number }[] = [];
        for (const t of tablas) {
            const nombre = normalizarTexto(t.nombreTabla);
            const rango = nombre === consulta ? 0 : nombre.startsWith(consulta) ? 1 : nombre.includes(consulta) ? 2 : coincideBusqueda(search, [t.descripcion]) ? 3 : 4;
            const camposCoincidentes = rango < 4 ? [] : (t.nombresCampos ?? []).filter(c => normalizarTexto(c).includes(consulta));
            if (rango === 4 && camposCoincidentes.length === 0) continue;
            encontradas.push({ tabla: t, camposCoincidentes, rango });
        }
        return encontradas.sort((a, b) => a.rango - b.rango);
    }, [tablas, search, consulta]);

    const abrirTabla = (id: string, buscarCampo = '') => {
        if (id !== tablaId) {
            seleccion.limpiar();
            setEditandoCampo(null);
            setVerTodasReferencias(false);
            setFiltrosCampos({ busqueda: buscarCampo, valores: {} });
        }
        setVista({ tablaId: id });
    };

    // ── Sincronización (sync-start → sync-table por tabla → sync-finish) ──
    const sincronizar = async () => {
        setProgreso({ actual: 0, total: 0, tabla: 'Leyendo el esquema…' });
        const fallidas: string[] = [];
        try {
            const inicio = await fetch('/api/diccionario-datos', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'sync-start' }),
            });
            if (!inicio.ok) throw new Error(await leerError(inicio, 'No se pudo leer el esquema'));
            const { tables } = (await inicio.json()) as { tables: string[] };

            for (let i = 0; i < tables.length; i++) {
                setProgreso({ actual: i, total: tables.length, tabla: tables[i] });
                const res = await fetch('/api/diccionario-datos', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'sync-table', tabla: tables[i] }),
                });
                if (!res.ok) fallidas.push(tables[i]);
            }

            setProgreso({ actual: tables.length, total: tables.length, tabla: 'Quitando tablas que ya no existen…' });
            const fin = await fetch('/api/diccionario-datos', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'sync-finish', validTables: tables }),
            });
            if (!fin.ok) throw new Error(await leerError(fin, 'No se pudo terminar la sincronización'));

            if (fallidas.length) {
                showToast(`Sincronización terminada con ${fallidas.length} tabla(s) sin actualizar: ${fallidas.slice(0, 3).join(', ')}${fallidas.length > 3 ? '…' : ''}`, 'info');
            } else {
                showToast(`Diccionario sincronizado: ${tables.length} tablas`, 'success');
            }
            await cargarTablas();
            if (tablaId) await cargarDetalle(tablaId);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Se cortó la conexión durante la sincronización', 'error');
        } finally {
            setProgreso(null);
        }
    };

    // ── Edición ───────────────────────────────────────────────────────────
    const guardar = async (cambios: { descripcion?: string; oculta?: boolean; campos?: { id: string; descripcion: string }[] }, ok?: string) => {
        if (!detalle || detalle.id !== tablaId) return false;
        try {
            const res = await fetch(`/api/diccionario-datos/${detalle.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cambios),
            });
            if (!res.ok) throw new Error(await leerError(res, 'No se pudo guardar'));
            const data: TablaDetalle = await res.json();
            setDetalle(actual => (actual?.id === data.id ? data : actual));
            setDescripcionTabla(actual => (detalleId.current === data.id ? data.descripcion ?? '' : actual));
            if (cambios.descripcion !== undefined || cambios.oculta !== undefined) {
                setTablas(prev => prev.map(t => (t.id === data.id ? { ...t, descripcion: data.descripcion, oculta: data.oculta } : t)));
            }
            if (ok) showToast(ok, 'success');
            return true;
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'No se pudo guardar', 'error');
            return false;
        }
    };

    const guardarDescripcionTabla = () => {
        if (!detalle || descripcionTabla.trim() === (detalle.descripcion ?? '').trim()) return;
        guardar({ descripcion: descripcionTabla }, 'Descripción guardada');
    };

    const guardarDescripcionCampo = async (campo: Campo, texto: string) => {
        if (texto.trim() === (campo.descripcion ?? '').trim()) {
            setEditandoCampo(null);
            return;
        }
        if (await guardar({ campos: [{ id: campo.id, descripcion: texto }] })) setEditandoCampo(null);
    };

    const alternarOculta = () => {
        if (!detalle) return;
        const oculta = !detalle.oculta;
        guardar({ oculta }, oculta ? 'Tabla oculta: ya no aparece en el editor de datasets' : 'Tabla visible');
    };

    // ── Campos de la tabla abierta ────────────────────────────────────────
    const detalleId = useRef<string | null>(null);
    detalleId.current = detalle?.id ?? null;
    const campos = detalle?.campos ?? [];
    const filtrosDef: DefinicionFiltro[] = useMemo(
        () => [
            { id: 'tipo', etiqueta: 'Tipo', opciones: opcionesDesde(campos, c => tipoLegible(c.tipoDato).categoria, v => CATEGORIAS_TIPO[v as CategoriaTipo] ?? v) },
            { id: 'clave', etiqueta: 'Clave', opciones: opcionesDesde(campos, claveDe, v => CLAVES[v] ?? v) },
        ],
        [campos]
    );
    const camposVisibles = useMemo(
        () =>
            campos.filter(
                c =>
                    coincideBusqueda(filtrosCampos.busqueda, [c.nombreCampo, c.descripcion]) &&
                    coincideFiltro(filtrosCampos.valores.tipo, tipoLegible(c.tipoDato).categoria) &&
                    coincideFiltro(filtrosCampos.valores.clave, claveDe(c))
            ),
        [campos, filtrosCampos]
    );

    // SELECT de los campos marcados, en el orden de la tabla (no en el de los clics).
    const sql = useMemo(() => {
        if (!detalle || seleccion.ids.size === 0) return '';
        const elegidos = detalle.campos.filter(c => seleccion.ids.has(c.id) && !c.protegida).map(c => c.nombreCampo);
        return generarSelect(detalle.nombreTabla, ordenarComoLista(elegidos, detalle.campos.map(c => c.nombreCampo)));
    }, [detalle, seleccion.ids]);

    const copiarSQL = async () => {
        try {
            await navigator.clipboard.writeText(sql);
            showToast('SQL copiado', 'success');
        } catch {
            showToast('No se pudo copiar: seleccioná el texto y copialo a mano', 'error');
        }
    };

    const crearDataset = () => {
        if (!detalle || !sql) return;
        guardarBorradorDataset({
            nombre: `Consulta de ${detalle.nombreTabla}`,
            descripcion: detalle.descripcion ?? '',
            modoConsulta: 'SQL',
            consultaSQL: sql,
        });
        router.push('/datasets/nuevo?borrador=1');
    };

    const columnas: ColumnaTabla<Campo>[] = [
        {
            id: 'clave',
            encabezado: 'Clave',
            ancho: 64,
            alinear: 'centro',
            valor: c => (c.esClavePrimaria ? 'PK' : c.esClaveForanea ? 'FK' : null),
            celda: c =>
                c.esClavePrimaria ? (
                    <Tooltip content="Clave primaria">
                        <KeyRound className="w-4 h-4 text-warning-600 dark:text-warning-400" aria-label="Clave primaria" />
                    </Tooltip>
                ) : c.esClaveForanea ? (
                    <Tooltip content="Clave foránea">
                        <Link2 className="w-4 h-4 text-info-600 dark:text-info-400" aria-label="Clave foránea" />
                    </Tooltip>
                ) : null,
            ocultable: false,
        },
        {
            id: 'campo',
            encabezado: 'Campo',
            valor: c => c.nombreCampo,
            celda: c => (
                <span className="inline-flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[13px] font-medium truncate">{c.nombreCampo}</span>
                    {c.protegida && (
                        <Tooltip content={`No se puede consultar en datasets: ${c.motivoProteccion}`}>
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                <Lock className="w-3 h-3" aria-hidden="true" /> Protegida
                            </span>
                        </Tooltip>
                    )}
                </span>
            ),
            ocultable: false,
        },
        {
            id: 'tipo',
            encabezado: 'Tipo',
            valor: c => tipoLegible(c.tipoDato).texto,
            ayuda: 'Pasá el mouse para ver el tipo en PostgreSQL.',
            celda: c => (
                <Tooltip content={`PostgreSQL: ${c.tipoDato}${c.longitud ? `(${c.longitud})` : ''}`}>
                    <span className="whitespace-nowrap text-[13px]">
                        {tipoLegible(c.tipoDato).texto}
                        {!c.permiteNulos && !c.esClavePrimaria && <span className="text-muted-foreground"> · obligatorio</span>}
                    </span>
                </Tooltip>
            ),
        },
        {
            id: 'relacion',
            encabezado: 'Relación',
            valor: c => (c.referenciaTabla ? `${c.referenciaTabla}.${c.referenciaCampo ?? ''}` : null),
            celda: c => {
                if (!c.referenciaTabla) return null;
                const texto = `${c.referenciaTabla}.${c.referenciaCampo ?? ''}`;
                return c.referenciaTablaId ? (
                    <button
                        type="button"
                        className="btn-icon-inline inline-flex items-center gap-1 font-mono text-[13px] text-primary hover:underline"
                        onClick={() => abrirTabla(c.referenciaTablaId!)}
                        title={`Abrir ${c.referenciaTabla}`}
                    >
                        {texto}
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                ) : (
                    <span className="font-mono text-[13px] text-muted-foreground">{texto}</span>
                );
            },
        },
        {
            id: 'descripcion',
            encabezado: 'Descripción',
            valor: c => c.descripcion,
            clase: 'w-full max-w-0',
            celda: c => {
                if (editandoCampo === c.id) {
                    return (
                        <input
                            type="text"
                            autoFocus
                            defaultValue={c.descripcion ?? ''}
                            maxLength={2000}
                            aria-label={`Descripción de ${c.nombreCampo}`}
                            className="input h-8 w-full text-[13px]"
                            onKeyDown={e => {
                                if (e.key === 'Enter') guardarDescripcionCampo(c, e.currentTarget.value);
                                if (e.key === 'Escape') setEditandoCampo(null);
                            }}
                            onBlur={e => guardarDescripcionCampo(c, e.target.value)}
                        />
                    );
                }
                if (!puedeEditar) {
                    return c.descripcion ? <span className="block truncate text-[13px]" title={c.descripcion}>{c.descripcion}</span> : null;
                }
                return (
                    <button
                        type="button"
                        onClick={() => setEditandoCampo(c.id)}
                        className="btn-icon-inline group/desc flex w-full min-w-0 items-center gap-2 text-left text-[13px]"
                        title={c.descripcion ?? undefined}
                    >
                        <span className={cn('truncate', !c.descripcion && 'text-muted-foreground')}>{c.descripcion || 'Agregar descripción'}</span>
                        <Pencil className="w-3 h-3 shrink-0 text-muted-foreground opacity-0 group-hover/desc:opacity-100 group-focus-visible/desc:opacity-100" aria-hidden="true" />
                    </button>
                );
            },
        },
        {
            id: 'ejemplo',
            encabezado: 'Ejemplo',
            valor: c => c.ejemploValor,
            oculta: true,
            celda: c => (c.ejemploValor ? <span className="block max-w-[220px] truncate font-mono text-xs text-muted-foreground" title={c.ejemploValor}>{c.ejemploValor}</span> : null),
        },
    ];

    // Tablas que apuntan a esta, una vez por tabla.
    const referencias = useMemo(() => {
        const porTabla = new Map<string, { tablaId: string; tabla: string; campos: string[] }>();
        for (const r of detalle?.referenciadaPor ?? []) {
            const actual = porTabla.get(r.tablaId) ?? { tablaId: r.tablaId, tabla: r.tabla, campos: [] };
            actual.campos.push(r.campo);
            porTabla.set(r.tablaId, actual);
        }
        return Array.from(porTabla.values());
    }, [detalle]);
    const referenciasVisibles = verTodasReferencias ? referencias : referencias.slice(0, 8);

    const sincronizando = !!progreso;

    // ── Render ────────────────────────────────────────────────────────────
    const lista = (
        <section aria-label="Tablas" className={cn('surface flex min-h-0 flex-col overflow-hidden max-lg:max-h-[70vh]', tablaId && 'max-lg:hidden')}>
            <div className="space-y-2 border-b border-border p-3">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input
                        type="search"
                        value={search}
                        onChange={e => setVista({ search: e.target.value })}
                        placeholder="Buscar tabla o campo…"
                        aria-label="Buscar tabla o campo"
                        className="input w-full !pl-9"
                    />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="h-4 w-4 accent-primary" checked={incluirOcultas} onChange={e => setVista({ incluirOcultas: e.target.checked })} />
                        Mostrar ocultas
                    </label>
                    <span className="tabular-nums" aria-live="polite">
                        {cargando ? 'Cargando…' : consulta ? `${tablasFiltradas.length} de ${tablas.length} tablas` : `${tablas.length} tablas`}
                    </span>
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                {errorLista ? (
                    <ErrorState description={errorLista} onRetry={cargarTablas} />
                ) : cargando && tablas.length === 0 ? (
                    <div className="space-y-3 p-3">
                        {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
                    </div>
                ) : tablas.length === 0 ? (
                    <EmptyState
                        compact
                        icon={<Database />}
                        title="El diccionario está vacío"
                        description={puedeEditar ? 'Sincronizá para leer las tablas de la base.' : 'Pedile a un responsable de datos que lo sincronice.'}
                        action={puedeEditar ? <Button size="sm" icon={<RefreshCw />} onClick={sincronizar} disabled={sincronizando}>Sincronizar</Button> : undefined}
                    />
                ) : tablasFiltradas.length === 0 ? (
                    <EmptyState compact icon={<Search />} title="Sin resultados" description={`Ninguna tabla ni campo coincide con “${search}”.`} />
                ) : (
                    <ul className="py-1">
                        {tablasFiltradas.map(({ tabla: t, camposCoincidentes }) => {
                            const activa = t.id === tablaId;
                            return (
                                <li key={t.id}>
                                    <button
                                        type="button"
                                        onClick={() => abrirTabla(t.id, camposCoincidentes.length ? search : '')}
                                        aria-current={activa || undefined}
                                        className={cn(
                                            'flex w-full items-start gap-2 px-3 py-2 text-left transition-colors duration-100',
                                            activa ? 'bg-brand-50 dark:bg-brand-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                        )}
                                    >
                                        <TableIcon className={cn('mt-0.5 h-4 w-4 shrink-0', activa ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center gap-1.5">
                                                <span className={cn('truncate text-[13px] font-medium', activa ? 'text-primary' : 'text-foreground')}>{t.nombreTabla}</span>
                                                {t.oculta && <EyeOff className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Oculta" />}
                                                {t.protegida && <Lock className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Protegida" />}
                                            </span>
                                            <span className="block truncate text-xs text-muted-foreground">
                                                {camposCoincidentes.length ? (
                                                    <>
                                                        <span className="font-mono">{camposCoincidentes.slice(0, 3).join(', ')}</span>
                                                        {camposCoincidentes.length > 3 && ` +${camposCoincidentes.length - 3}`}
                                                    </>
                                                ) : (
                                                    t.descripcion || 'Sin descripción'
                                                )}
                                            </span>
                                        </span>
                                        <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                                            {t._count?.campos ?? 0} campos
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </section>
    );

    let panelDetalle: React.ReactNode;
    if (!tablaId) {
        panelDetalle = (
            <div className="surface flex flex-1 items-center justify-center">
                <EmptyState
                    icon={<TableIcon />}
                    title="Elegí una tabla"
                    description="Vas a ver sus campos, tipos y relaciones. Marcá campos para armar un SELECT listo para copiar."
                />
            </div>
        );
    } else if (errorDetalle) {
        panelDetalle = (
            <div className="surface">
                <ErrorState description={errorDetalle} onRetry={() => cargarDetalle(tablaId)} />
            </div>
        );
    } else if (!detalle || (cargandoDetalle && detalle.id !== tablaId)) {
        panelDetalle = (
            <div className="surface space-y-3 p-4">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-3 w-72" />
                {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-7 w-full" />)}
            </div>
        );
    } else {
        panelDetalle = (
            <>
                <section className="surface shrink-0 p-4" aria-label={`Tabla ${detalle.nombreTabla}`}>
                    <div className="flex flex-wrap items-start gap-3">
                        <button type="button" className="btn btn-ghost btn-sm lg:hidden" onClick={() => setVista({ tablaId: null })}>
                            <ArrowLeft aria-hidden="true" /> Tablas
                        </button>
                        <div className="min-w-0 flex-1">
                            <h2 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-foreground">
                                <span className="truncate">{detalle.nombreTabla}</span>
                                {detalle.oculta && <Badge>Oculta</Badge>}
                                {detalle.protegida && (
                                    <Tooltip content={`No se puede consultar en datasets: ${detalle.motivoProteccion}`}>
                                        <Badge tone="warning"><Lock className="h-3 w-3" aria-hidden="true" /> Protegida</Badge>
                                    </Tooltip>
                                )}
                            </h2>
                            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                                {detalle.campos.length} campos · {numero(detalle.cantidadRegistros)} filas ·{' '}
                                {detalle.ultimaActualizacion ? `sincronizada el ${formatDateTimeInline(detalle.ultimaActualizacion)}` : 'sin sincronizar'}
                            </p>
                        </div>
                        {puedeEditar && (
                            <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={alternarOculta}
                                title={detalle.oculta ? 'Volver a mostrarla en el listado y en el editor de datasets' : 'Las tablas ocultas no aparecen en el listado ni en el editor de datasets'}
                            >
                                {detalle.oculta ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                                {detalle.oculta ? 'Mostrar' : 'Ocultar'}
                            </button>
                        )}
                    </div>

                    {puedeEditar ? (
                        <textarea
                            value={descripcionTabla}
                            onChange={e => setDescripcionTabla(e.target.value)}
                            onBlur={guardarDescripcionTabla}
                            maxLength={2000}
                            rows={2}
                            placeholder="Para qué sirve esta tabla y qué guarda cada fila…"
                            aria-label="Descripción de la tabla"
                            className="input mt-3 !min-h-[56px] w-full resize-none text-[13px]"
                        />
                    ) : (
                        <p className={cn('mt-3 text-[13px]', !detalle.descripcion && 'text-muted-foreground')}>{detalle.descripcion || 'Sin descripción'}</p>
                    )}

                    {referencias.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                            <span className="text-muted-foreground">Referenciada por {referencias.length === 1 ? '1 tabla' : `${referencias.length} tablas`}:</span>
                            {referenciasVisibles.map(r => (
                                <button
                                    key={r.tablaId}
                                    type="button"
                                    className="btn-icon-inline font-mono text-primary hover:underline"
                                    onClick={() => abrirTabla(r.tablaId)}
                                    title={r.campos.map(c => `${r.tabla}.${c}`).join(', ')}
                                >
                                    {r.tabla}
                                </button>
                            ))}
                            {referencias.length > 8 && (
                                <button type="button" className="btn-icon-inline text-muted-foreground hover:text-foreground" onClick={() => setVerTodasReferencias(v => !v)}>
                                    {verTodasReferencias ? 'Ver menos' : `Ver las ${referencias.length}`}
                                </button>
                            )}
                        </div>
                    )}
                </section>

                <FilterBar
                    className="shrink-0"
                    busqueda={filtrosCampos.busqueda}
                    onBusqueda={busqueda => setFiltrosCampos(f => ({ ...f, busqueda }))}
                    placeholder="Buscar campo…"
                    filtros={filtrosDef}
                    valores={filtrosCampos.valores}
                    onCambio={(id, valores) => setFiltrosCampos(f => ({ ...f, valores: { ...f.valores, [id]: valores } }))}
                    onLimpiar={() => setFiltrosCampos(FILTROS_CAMPOS_VACIOS)}
                />

                <DataTable<Campo>
                    etiqueta={`Campos de ${detalle.nombreTabla}`}
                    className="lg:min-h-[200px] lg:flex-1"
                    datos={camposVisibles}
                    columnas={columnas}
                    idFila={c => c.id}
                    unidad={['campo', 'campos']}
                    genero="m"
                    nombreFila={c => c.nombreCampo}
                    claveVista="diccionario-campos"
                    seleccion={seleccion}
                    seleccionable={c => !c.protegida}
                    motivoNoSeleccionable={c => `Columna protegida: ${c.motivoProteccion}`}
                    conservarSeleccion
                    onFila={c => { if (!c.protegida) seleccion.alternar(c.id); }}
                    cargando={cargandoDetalle}
                    exportar={`diccionario-${detalle.nombreTabla}`}
                    vacio={<EmptyState compact icon={<Search />} title="Ningún campo coincide" description="Probá con otra búsqueda o quitá los filtros." />}
                />

                {sql && (
                    <Panel
                        className="shrink-0"
                        title="SQL generado"
                        description="Los campos van en el orden de la tabla. Las columnas protegidas no se pueden consultar."
                        padded={false}
                        actions={
                            <>
                                <Button size="sm" variant="secondary" icon={<Copy />} onClick={copiarSQL}>Copiar</Button>
                                {puedeCrearDataset && (
                                    <Button size="sm" variant="primary" icon={<DatabaseZap />} onClick={crearDataset}>Crear dataset</Button>
                                )}
                            </>
                        }
                    >
                        <pre className="max-h-36 overflow-auto bg-surface-sunken px-4 py-3 font-mono text-[13px] leading-relaxed text-foreground" aria-label="SQL generado">{sql}</pre>
                    </Panel>
                )}
            </>
        );
    }

    return (
        <div className="flex flex-col">
            <ModuleHeader
                title="Diccionario de datos"
                helpSlug="diccionario-datos"
                description="Tablas y campos de la base, con sus tipos y relaciones. Marcá campos para generar el SELECT de un dataset."
                icon={<Database className="w-5 h-5" />}
                actions={
                    puedeEditar
                        ? [{ id: 'sincronizar', label: sincronizando ? 'Sincronizando…' : 'Sincronizar', icon: <RefreshCw className={cn('w-4 h-4', sincronizando && 'animate-spin')} />, onClick: sincronizar, variant: 'secondary', disabled: sincronizando }]
                        : undefined
                }
            />

            {progreso && (
                <div className="surface mb-3 flex flex-wrap items-center gap-3 px-4 py-2.5" role="status">
                    <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">
                        {progreso.total > 0 ? `Sincronizando ${Math.min(progreso.actual + 1, progreso.total)} de ${progreso.total} · ` : ''}
                        <span className="font-mono text-muted-foreground">{progreso.tabla}</span>
                    </span>
                    <BarraAvance
                        className="w-full sm:w-64"
                        porcentaje={progreso.total ? (progreso.actual / progreso.total) * 100 : 0}
                        tono="info"
                        etiqueta="Avance de la sincronización"
                    />
                </div>
            )}

            <div className="grid grid-cols-1 gap-3 lg:h-[calc(100vh-11rem)] lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
                {lista}
                <div className={cn('flex min-h-0 min-w-0 flex-col gap-3', !tablaId && 'max-lg:hidden')}>{panelDetalle}</div>
            </div>
        </div>
    );
}
