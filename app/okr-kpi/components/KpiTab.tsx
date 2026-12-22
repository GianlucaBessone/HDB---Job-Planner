'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, BarChart3, ClipboardCheck, ClipboardList, Database, Download, Eye, FolderTree, Pencil, PencilLine, PenLine, Plus, Power, RefreshCw, Trash2 } from 'lucide-react';
import { showToast } from '@/components/Toast';
import { useCommandStore } from '@/lib/store/useCommandStore';
import {
    BarraAvance, Button, DataTable, EmptyState, EstadoCumplimiento, FilterBar, MenuAcciones, Sparkline, Tooltip, useFiltros,
    type AccionMenu, type ColumnaTabla, type DefinicionFiltro, type PersonaOpcion, type TonoEstado,
} from '@/components/ui';
import { useViewState } from '@/lib/hooks/useViewState';
import { CUMPLIMIENTO, normalizarCumplimiento } from '@/lib/indicadores/estados';
import { useAcceso } from '@/lib/store/useAccessStore';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { formatearValor, textoObjetivo } from '@/lib/okr/indicadores';
import { ETIQUETA_VIGENCIA, textoFaltantes, textoVigencia, type EstadoVigencia } from '@/lib/okr/calidad';
import { descargarArchivo, generarCSV, nombreArchivoCSV, type ValorCSV } from '@/lib/tablas/csv';
import { cn } from '@/lib/cn';
import type { AreaFila, CategoriaFila, KpiFila } from '@/lib/okr/tipos';
import KpiFormulario from './kpi/KpiFormulario';
import RegistrarValor from './kpi/RegistrarValor';
import DetalleIndicador from './kpi/DetalleIndicador';
import CategoriasKpi from './kpi/CategoriasKpi';
import { BajaElemento, type ElementoBaja } from './okr/BajaElemento';
import { fechaCorta } from './okr/formato';
import PlanFormulario from './planes/PlanFormulario';
import { textoDesvioKpi } from './planes/formatoPlan';

type Agrupar = 'ninguno' | 'area' | 'categoria' | 'okr';

/** Filtros propios de la pestaña (además de los de cada columna); el Resumen los usa para abrirla filtrada. */
export const FILTROS_KPI = { pendientes: 'carga', fallas: 'actualizacion', desvio: 'desvio' } as const;
const PENDIENTES = FILTROS_KPI.pendientes;
const MIOS = 'mios';
const FALLAS = FILTROS_KPI.fallas;
const FICHA = 'ficha';
const DESVIO = FILTROS_KPI.desvio;

const ETIQUETA_CUMPLIMIENTO: Record<string, string> = { Cumple: 'Cumple', 'En Riesgo': 'En riesgo', 'No Cumple': 'No cumple', '': 'Sin datos' };

const tonoDe = (k: KpiFila): TonoEstado => (k.estadoCumplimiento ? CUMPLIMIENTO[normalizarCumplimiento(k.estadoCumplimiento)].tono : 'neutral');

/** Lo que falta cargar: el período manual sin registrar o el automático sin actualizar. */
const faltaCargar = (k: KpiFila) => k.estado === 'Activo' && (!!k.pendiente || !!k.desactualizado);
/** Automático cuya última actualización falló. */
const conFalla = (k: KpiFila) => k.estado === 'Activo' && k.actualizacion?.estado === 'error';
/** Objetivo de calidad activo con la planificación de ISO 9001 §6.2.2 incompleta. */
const fichaIncompleta = (k: KpiFila) => k.estado === 'Activo' && k.faltantesIso.length > 0;

const TONO_VIGENCIA: Record<EstadoVigencia, string> = {
    sin_plazo: 'text-muted-foreground',
    por_empezar: 'text-info-700 dark:text-info-300',
    vigente: 'text-muted-foreground',
    por_vencer: 'font-medium text-warning-700 dark:text-warning-300',
    vencido: 'font-medium text-danger-700 dark:text-danger-400',
};

const textoPlanes = (k: KpiFila) =>
    k.planesAbiertos === 0 ? 'Sin planes abiertos' : `${k.planesAbiertos} plan${k.planesAbiertos === 1 ? '' : 'es'} abierto${k.planesAbiertos === 1 ? '' : 's'}${k.planesVencidos > 0 ? ` · ${k.planesVencidos} vencido${k.planesVencidos === 1 ? '' : 's'}` : ''}`;

/**
 * En Objetivos de calidad, lo que pide la norma va primero (meta, cumplimiento, vigencia, planificación y
 * responsable) y la tendencia y el área quedan ocultas (la grilla ya agrupa por área). Se pueden mostrar con Columnas.
 */
const ORDEN_SGI = ['codigo', 'indicador', 'objetivo', 'valor', 'cumplimiento', 'vigencia', 'planificacion', 'responsable', 'periodo', 'area', 'tendencia'];
const OCULTAS_SGI = new Set(['area', 'tendencia']);
function ordenarParaSgi(soloSgi: boolean, columnas: ColumnaTabla<KpiFila>[]): ColumnaTabla<KpiFila>[] {
    if (!soloSgi) return columnas;
    const lugar = (id: string) => (ORDEN_SGI.includes(id) ? ORDEN_SGI.indexOf(id) : id === 'acciones' ? 1000 : 500);
    return columnas
        .map(c => (OCULTAS_SGI.has(c.id) ? { ...c, oculta: true } : c))
        .sort((a, b) => lugar(a.id) - lugar(b.id));
}

/** Matriz de objetivos de calidad (ISO 9001 §6.2): una fila por objetivo con todo lo que pide la norma. */
function exportarMatriz(filas: KpiFila[]) {
    const columnas: [string, (k: KpiFila) => ValorCSV][] = [
        ['Código', k => k.codigoKpi],
        ['Objetivo de calidad', k => k.nombre],
        ['Descripción', k => k.descripcion],
        ['Objetivo estratégico', k => (k.okr ? `${k.okr.codigoOkr} ${k.okr.nombre}` : null)],
        ['Área', k => k.area?.nombre],
        ['Sector', k => k.sector?.nombre],
        ['Meta', k => textoObjetivo(k, k)],
        ['Frecuencia', k => k.frecuencia],
        ['Cómo se mide', k => (k.automatico ? `Automático${k.dataset ? ` (${k.dataset.codigoDataset} · ${k.dataset.nombre})` : ''}` : 'Manual')],
        ['Fórmula', k => k.formulaCalculo],
        ['Responsable', k => k.responsable?.nombreCompleto],
        ['Responsable de carga', k => k.responsableCarga?.nombreCompleto],
        ['Vigencia desde', k => k.vigencia.desde],
        ['Vigencia hasta', k => k.vigencia.hasta],
        ['Vigencia', k => textoVigencia(k.vigencia)],
        ['Qué se va a hacer', k => k.accionesPrevistas],
        ['Recursos', k => k.recursos],
        ['Último valor', k => (k.ultimoValor === null ? null : formatearValor(k.ultimoValor, k))],
        ['Período', k => k.ultimoPeriodo?.etiqueta],
        ['Cumplimiento', k => (k.estadoCumplimiento ? ETIQUETA_CUMPLIMIENTO[k.estadoCumplimiento] ?? k.estadoCumplimiento : 'Sin datos')],
        ['Planes abiertos', k => k.planesAbiertos],
        ['Planes vencidos', k => k.planesVencidos],
        ['Planificación', k => (k.faltantesIso.length ? textoFaltantes(k.faltantesIso) : 'Completa')],
        ['Estado', k => k.estado],
    ];
    descargarArchivo(nombreArchivoCSV('matriz-objetivos-de-calidad'), generarCSV(columnas.map(c => c[0]), filas.map(k => columnas.map(c => c[1](k)))));
}

/**
 * Indicadores (KPI): grilla compacta con filtros, agrupación, tendencia y estado de carga, para encontrar y
 * registrar sin abrir cada uno. Con `soloSgi`, los objetivos de calidad (KPI marcados `esSgi`).
 */
export default function KpiTab({
    user,
    isActive = true,
    soloSgi = false,
    okrFiltro,
    filtroExterno,
    onIrAPlanes,
}: {
    user?: { id?: string; nombreCompleto?: string } | null;
    isActive?: boolean;
    soloSgi?: boolean;
    /** Abre la pestaña filtrada por un objetivo (desde Objetivos). `n` cambia en cada pedido. */
    okrFiltro?: { id: string; n: number } | null;
    /** Abre la pestaña con estos filtros (desde el Resumen). `n` cambia en cada pedido. */
    filtroExterno?: { valores: Record<string, string[]>; n: number } | null;
    /** Abre Planes de acción (con un plan, su detalle). */
    onIrAPlanes?: (planId?: string) => void;
}) {
    const { puede } = useAcceso();
    const puedeGestionar = puede('okr.gestionar');
    const puedeEliminar = puede('okr.eliminar');
    const router = useRouter();

    // La carga masiva, también desde el buscador (Ctrl+K) mientras se ve la pestaña.
    const registerCommand = useCommandStore(s => s.registerCommand);
    const unregisterCommand = useCommandStore(s => s.unregisterCommand);
    useEffect(() => {
        if (!puedeGestionar || !isActive || soloSgi) return;
        registerCommand({
            id: 'kpi-registrar-valores',
            label: 'Registrar valores de indicadores',
            description: 'Planilla del mes para cargar todos los valores juntos',
            category: 'Contextual',
            keywords: ['carga masiva', 'planilla', 'medir', 'kpi'],
            action: () => router.push('/okr-kpi/registrar'),
        });
        return () => unregisterCommand('kpi-registrar-valores');
    }, [puedeGestionar, isActive, soloSgi, registerCommand, unregisterCommand, router]);

    const [kpis, setKpis] = useState<KpiFila[]>([]);
    const [areas, setAreas] = useState<AreaFila[]>([]);
    const [categorias, setCategorias] = useState<CategoriaFila[]>([]);
    const [personas, setPersonas] = useState<PersonaOpcion[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [cargado, setCargado] = useState(false);

    const clave = soloSgi ? 'kpi-sgi' : 'kpi';
    const [vista, setVista] = useViewState<{ agrupar: Agrupar }>(`${clave}-vista`, { agrupar: 'area' });
    const filtros = useFiltros(`${clave}-lista`);

    const [formulario, setFormulario] = useState<{ kpi: KpiFila | null } | null>(null);
    const [registrar, setRegistrar] = useState<KpiFila | null>(null);
    const [detalle, setDetalle] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const [verCategorias, setVerCategorias] = useState(false);
    const [baja, setBaja] = useState<ElementoBaja | null>(null);
    const [actualizando, setActualizando] = useState<string | null>(null);
    const [nuevoPlan, setNuevoPlan] = useState<KpiFila | null>(null);

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(null);
        try {
            const [rKpi, rAreas, rCat, rPersonas] = await Promise.all([
                fetch('/api/okr-kpi/kpi'),
                fetch('/api/okr-kpi/areas'),
                fetch('/api/okr-kpi/categorias'),
                fetch('/api/operators'),
            ]);
            if (!rKpi.ok) throw new Error((await rKpi.json().catch(() => null))?.error || 'No se pudieron leer los indicadores');
            setKpis(await rKpi.json());
            if (rAreas.ok) setAreas(await rAreas.json());
            if (rCat.ok) setCategorias(await rCat.json());
            if (rPersonas.ok) {
                const lista = await rPersonas.json();
                if (Array.isArray(lista)) setPersonas(lista.filter((p: { activo?: boolean }) => p.activo !== false));
            }
            setCargado(true);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudieron leer los indicadores');
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        if (isActive && !cargado) cargar();
    }, [isActive, cargado, cargar]);

    // Desde Objetivos: "Ir a Indicadores" de un objetivo.
    useEffect(() => {
        if (!okrFiltro) return;
        filtros.limpiar();
        filtros.setValor('okr', [okrFiltro.id]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [okrFiltro?.n]);

    // Desde el Resumen: una celda de la matriz o un total.
    useEffect(() => {
        if (!filtroExterno) return;
        filtros.limpiar();
        for (const [id, valores] of Object.entries(filtroExterno.valores)) filtros.setValor(id, valores);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filtroExterno?.n]);

    const propios = useMemo(() => (soloSgi ? kpis.filter(k => k.esSgi) : kpis), [kpis, soloSgi]);
    /** En Objetivos de calidad, el responsable es quien responde por el objetivo; en Indicadores, quien carga. */
    const responsableDe = (k: KpiFila) => (soloSgi ? k.responsable : k.responsableCarga);
    const esMio = (k: KpiFila) => !!user?.id && (k.responsableCarga?.id === user.id || (soloSgi && k.responsable?.id === user.id));

    // ?kpi=<id> (desde un aviso) abre el detalle. Solo la pestaña Indicadores, que tiene todos.
    const kpiParam = useSearchParams().get('kpi');
    useEffect(() => {
        if (kpiParam && !soloSgi) setDetalle(kpiParam);
    }, [kpiParam, soloSgi]);

    /** Reemplaza una fila (después de registrar o editar) sin volver a pedir la lista. */
    const ponerFila = (fila: KpiFila) => {
        setKpis(lista => (lista.some(k => k.id === fila.id) ? lista.map(k => (k.id === fila.id ? fila : k)) : [...lista, fila]));
        setVersion(v => v + 1);
    };

    /** "Actualizar ahora" (sin período) o "Recalcular" un período pasado. */
    const actualizar = async (k: KpiFila, periodo?: string) => {
        setActualizando(k.id);
        try {
            const r = await fetch(`/api/okr-kpi/kpi/${k.id}/sincronizar`, {
                method: 'POST',
                ...(periodo ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ periodo }) } : {}),
            });
            const json = await r.json().catch(() => null);
            // Una falla del dataset (422) también devuelve el indicador, con el error guardado.
            if (json?.kpi) ponerFila(json.kpi);
            if (!r.ok) {
                showToast(json?.error || 'No se pudo actualizar el indicador', 'error');
                return;
            }
            const etiqueta = json.periodo?.etiqueta ?? 'el período';
            showToast(json.resultado === 'sin_cambios'
                ? `${k.codigoKpi}: sin cambios (${formatearValor(json.valor, k)} en ${etiqueta})`
                : `${k.codigoKpi}: ${formatearValor(json.valor, k)} en ${etiqueta}`);
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
        } finally {
            setActualizando(null);
        }
    };

    const cambiarEstado = async (k: KpiFila) => {
        const estado = k.estado === 'Activo' ? 'Inactivo' : 'Activo';
        try {
            const r = await fetch(`/api/okr-kpi/kpi/${k.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ estado }) });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                showToast(json?.error || 'No se pudo cambiar el estado', 'error');
                return;
            }
            ponerFila(json);
            showToast(`${k.codigoKpi} ${estado === 'Activo' ? 'activado' : 'desactivado'}`);
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
        }
    };

    // ── Filtros ────────────────────────────────────────────────────────────
    const definiciones: DefinicionFiltro[] = useMemo(() => {
        const areasElegidas = filtros.valores.area ?? [];
        const paraSector = areasElegidas.length > 0 ? propios.filter(k => areasElegidas.includes(k.area?.id ?? '')) : propios;
        const nombre = (lista: KpiFila[], get: (k: KpiFila) => { id: string; nombre: string } | null) => new Map(lista.map(get).filter(Boolean).map(x => [x!.id, x!.nombre]));
        const areasN = nombre(propios, k => k.area);
        const sectoresN = nombre(propios, k => k.sector);
        const categoriasN = nombre(propios, k => k.categoria);
        const okrN = new Map(propios.filter(k => k.okr).map(k => [k.okr!.id, `${k.okr!.codigoOkr} ${k.okr!.nombre}`]));
        const personasN = new Map(propios.map(responsableDe).filter(Boolean).map(p => [p!.id, p!.nombreCompleto]));
        const mios = user?.id ? propios.filter(esMio).length : 0;
        return [
            { id: 'area', etiqueta: 'Área', opciones: opcionesDesde(propios, k => k.area?.id ?? '', id => (id ? areasN.get(id) ?? 'Área' : 'Sin área')) },
            { id: 'sector', etiqueta: 'Sector', opciones: opcionesDesde(paraSector, k => k.sector?.id ?? '', id => (id ? sectoresN.get(id) ?? 'Sector' : 'Sin sector')) },
            { id: 'categoria', etiqueta: 'Categoría', opciones: opcionesDesde(propios, k => k.categoria?.id ?? '', id => (id ? categoriasN.get(id) ?? 'Categoría' : 'Sin categoría')) },
            { id: 'okr', etiqueta: 'Objetivo', opciones: opcionesDesde(propios, k => k.okr?.id ?? '', id => (id ? okrN.get(id) ?? 'Objetivo' : 'Sin objetivo')) },
            { id: 'responsable', etiqueta: 'Responsable', opciones: opcionesDesde(propios, k => responsableDe(k)?.id ?? '', id => (id ? personasN.get(id) ?? id : 'Sin asignar')) },
            ...(soloSgi ? [{ id: 'vigencia', etiqueta: 'Vigencia', opciones: opcionesDesde(propios, k => k.vigencia.estado, e => ETIQUETA_VIGENCIA[e as EstadoVigencia] ?? e) }] : []),
            { id: 'tipo', etiqueta: 'Tipo', opciones: opcionesDesde(propios, k => (k.automatico ? 'auto' : 'manual'), t => (t === 'auto' ? 'Automático' : 'Manual')) },
            { id: 'cumplimiento', etiqueta: 'Cumplimiento', opciones: opcionesDesde(propios, k => k.estadoCumplimiento ?? '', c => ETIQUETA_CUMPLIMIENTO[c] ?? c) },
            { id: 'estado', etiqueta: 'Estado', opciones: opcionesDesde(propios, k => k.estado) },
            { id: PENDIENTES, etiqueta: 'Carga', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Falta cargar', cantidad: propios.filter(faltaCargar).length }] },
            ...(propios.some(k => k.desvioSinTratar) ? [{ id: DESVIO, etiqueta: 'Desvío', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Sin plan de acción', cantidad: propios.filter(k => k.desvioSinTratar).length }] }] : []),
            ...(soloSgi && propios.some(fichaIncompleta) ? [{ id: FICHA, etiqueta: 'Planificación', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Incompleta', cantidad: propios.filter(fichaIncompleta).length }] }] : []),
            ...(propios.some(conFalla) ? [{ id: FALLAS, etiqueta: 'Actualización', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Con error', cantidad: propios.filter(conFalla).length }] }] : []),
            ...(user?.id ? [{ id: MIOS, etiqueta: 'Míos', multiple: false, opciones: [{ valor: 'si', etiqueta: soloSgi ? 'Mis objetivos' : 'Mis indicadores', cantidad: mios }] }] : []),
        ];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [propios, filtros.valores.area, user?.id, soloSgi]);

    const filtrados = useMemo(() => {
        const v = filtros.valores;
        return propios.filter(k =>
            coincideBusqueda(filtros.busqueda, [k.codigoKpi, k.nombre, k.area?.nombre, k.sector?.nombre, k.categoria?.nombre, k.okr?.codigoOkr, k.okr?.nombre, k.responsableCarga?.nombreCompleto, k.responsable?.nombreCompleto, k.dataset?.codigoDataset]) &&
            coincideFiltro(v.area, k.area?.id ?? '') &&
            coincideFiltro(v.sector, k.sector?.id ?? '') &&
            coincideFiltro(v.categoria, k.categoria?.id ?? '') &&
            coincideFiltro(v.okr, k.okr?.id ?? '') &&
            coincideFiltro(v.responsable, responsableDe(k)?.id ?? '') &&
            coincideFiltro(v.vigencia, k.vigencia.estado) &&
            (!(v[FICHA]?.length) || fichaIncompleta(k)) &&
            coincideFiltro(v.tipo, k.automatico ? 'auto' : 'manual') &&
            coincideFiltro(v.cumplimiento, k.estadoCumplimiento ?? '') &&
            coincideFiltro(v.estado, k.estado) &&
            (!(v[PENDIENTES]?.length) || faltaCargar(k)) &&
            (!(v[DESVIO]?.length) || k.desvioSinTratar) &&
            (!(v[FALLAS]?.length) || conFalla(k)) &&
            (!(v[MIOS]?.length) || esMio(k))
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [propios, filtros.busqueda, filtros.valores, user?.id, soloSgi]);

    const resumen = useMemo(() => {
        const activos = propios.filter(k => k.estado === 'Activo');
        return {
            activos: activos.length,
            pendientes: activos.filter(k => k.pendiente).length,
            desactualizados: activos.filter(k => k.desactualizado).length,
            noCumplen: activos.filter(k => k.estadoCumplimiento === 'No Cumple').length,
            fallas: activos.filter(conFalla).length,
            porVencer: activos.filter(k => k.vigencia.estado === 'por_vencer').length,
            vencidos: activos.filter(k => k.vigencia.estado === 'vencido').length,
            incompletos: activos.filter(fichaIncompleta).length,
            sinTratar: activos.filter(k => k.desvioSinTratar).length,
        };
    }, [propios]);

    // ── Acciones ───────────────────────────────────────────────────────────
    const accionesFila = useCallback((k: KpiFila): AccionMenu[] => [
        { id: 'ver', etiqueta: 'Ver detalle', icono: <Eye />, onClick: () => setDetalle(k.id) },
        ...(puedeGestionar && k.automatico && k.permiteCargaManual
            ? [{ id: 'manual', etiqueta: 'Cargar a mano', icono: <PencilLine />, onClick: () => setRegistrar(k), deshabilitada: k.estado !== 'Activo' }]
            : []),
        ...(puedeGestionar && k.estado === 'Activo'
            ? [{ id: 'plan', etiqueta: k.desvioSinTratar ? 'Abrir plan de acción' : 'Nuevo plan de acción', icono: <ClipboardCheck />, onClick: () => setNuevoPlan(k) }]
            : []),
        ...(puedeGestionar ? [
            { id: 'editar', etiqueta: 'Editar', icono: <Pencil />, onClick: () => setFormulario({ kpi: k }) },
            { id: 'estado', etiqueta: k.estado === 'Activo' ? 'Desactivar' : 'Activar', icono: <Power />, onClick: () => cambiarEstado(k) },
        ] : []),
        ...(puedeEliminar ? [{ id: 'eliminar', etiqueta: 'Eliminar indicador', icono: <Trash2 />, peligro: true, onClick: () => setBaja({ tipo: 'kpi', id: k.id, codigo: k.codigoKpi, nombre: k.nombre }) }] : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
    ], [puedeGestionar, puedeEliminar]);

    const columnas: ColumnaTabla<KpiFila>[] = useMemo(() => ordenarParaSgi(soloSgi, [
        {
            id: 'codigo', encabezado: 'Código', ancho: 84, ocultable: false,
            valor: k => k.codigoKpi,
            celda: k => <span className="font-mono text-xs text-muted-foreground">{k.codigoKpi}</span>,
        },
        {
            id: 'indicador', encabezado: soloSgi ? 'Objetivo de calidad' : 'Indicador', ocultable: false,
            valor: k => k.nombre,
            celda: k => (
                <div className="min-w-[11rem] max-w-[20rem]">
                    <div className="font-medium text-foreground truncate" title={k.nombre}>{k.nombre}</div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground truncate">
                        {k.automatico && (conFalla(k) ? (
                            <Tooltip content={`No se pudo actualizar: ${k.actualizacion?.error ?? 'error desconocido'}`}>
                                <span tabIndex={0} className="inline-flex shrink-0 items-center gap-0.5 font-medium text-danger-700 dark:text-danger-400">
                                    <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Auto con error ·
                                </span>
                            </Tooltip>
                        ) : (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-info-700 dark:text-info-300"
                                title={[k.dataset ? `Automático: ${k.dataset.codigoDataset} · ${k.dataset.nombre}` : 'Automático', k.actualizacion?.programacion].filter(Boolean).join(' · ')}>
                                <Database className="h-3 w-3" aria-hidden="true" /> Auto ·
                            </span>
                        ))}
                        <span className="truncate">
                            {[k.categoria?.nombre, k.okr?.codigoOkr, k.frecuencia, k.esSgi && !soloSgi ? 'SGI' : null].filter(Boolean).join(' · ')}
                            {k.estado !== 'Activo' && <> · <span className="font-medium">Inactivo</span></>}
                        </span>
                    </div>
                </div>
            ),
        },
        {
            id: 'valor', encabezado: 'Último valor', alinear: 'fin',
            valor: k => k.ultimoValor,
            celda: k => <span className="font-medium tabular-nums whitespace-nowrap text-foreground">{formatearValor(k.ultimoValor, k)}</span>,
        },
        {
            id: 'objetivo', encabezado: 'Objetivo', alinear: 'fin',
            valor: k => k.valorObjetivo,
            celda: k => <span className="tabular-nums whitespace-nowrap text-muted-foreground">{textoObjetivo(k, k)}</span>,
        },
        {
            id: 'cumplimiento', encabezado: 'Cumplimiento', ancho: 136,
            ayuda: 'Valor del último período contra el objetivo. Verde: cumple; amarillo: dentro del margen de riesgo; rojo: no cumple.',
            valor: k => k.porcentaje,
            celda: k => k.porcentaje !== null ? (
                <div>
                    <BarraAvance porcentaje={Math.min(k.porcentaje, 100)} estado={k.estadoCumplimiento} etiqueta={`Cumplimiento de ${k.codigoKpi}`} />
                    <EstadoCumplimiento estado={k.estadoCumplimiento} variante="punto" className="mt-0.5 text-xs" />
                    {k.desvioSinTratar && (
                        <Tooltip content={k.desvio ? `${textoDesvioKpi(k.desvio, k)}. No tiene un plan de acción.` : 'No tiene un plan de acción.'}>
                            <span tabIndex={0} className="block text-xs font-medium text-danger-700 dark:text-danger-400">Desvío sin tratar</span>
                        </Tooltip>
                    )}
                </div>
            ) : <span className="text-xs text-muted-foreground">Sin datos</span>,
        },
        {
            id: 'tendencia', encabezado: 'Tendencia', ordenable: false, exportable: false, ancho: 92,
            ayuda: 'Últimos 12 períodos registrados; la línea punteada es el objetivo.',
            celda: k => k.tendencia.length > 1 ? (
                <Tooltip content={k.tendencia.map(t => `${t.etiqueta}: ${formatearValor(t.valor, k)}`).join(' · ')}>
                    <span tabIndex={0} className="inline-flex">
                        <Sparkline
                            valores={k.tendencia.map(t => t.valor)}
                            objetivo={k.sentido === 'rango' ? null : k.valorObjetivo}
                            tono={tonoDe(k)}
                            ancho={72}
                            etiqueta={`Tendencia de ${k.codigoKpi}: ${k.tendencia.map(t => `${t.etiqueta} ${formatearValor(t.valor, k)}`).join(', ')}`}
                        />
                    </span>
                </Tooltip>
            ) : null,
        },
        {
            id: 'periodo', encabezado: 'Período',
            ayuda: 'Último período registrado. Debajo, lo que falta: el período cerrado sin registrar (manual) o sin actualizar (automático).',
            valor: k => k.ultimoPeriodo?.inicio ?? null,
            celda: k => {
                const estado = k.estado !== 'Activo' ? null
                    : k.pendiente ? <span className="font-medium text-info-700 dark:text-info-300">Falta {k.pendiente.etiqueta}{k.faltantes > 1 ? ` (+${k.faltantes - 1})` : ''}</span>
                    : k.desactualizado ? <span className="font-medium text-warning-700 dark:text-warning-300">Sin actualizar {k.desactualizado.etiqueta}</span>
                    : null;
                return (
                    <div className="whitespace-nowrap">
                        <div className={k.ultimoPeriodo ? undefined : 'text-xs text-muted-foreground'}>{k.ultimoPeriodo?.etiqueta ?? 'Sin registros'}</div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                            {estado ?? (k.ultimoRegistro ? `${k.ultimoRegistro.origen === 'automatico' ? 'actualizado' : 'cargado'} ${fechaCorta(k.ultimoRegistro.fecha)}` : null)}
                        </div>
                    </div>
                );
            },
        },
        {
            id: 'area', encabezado: 'Área / sector',
            valor: k => [k.area?.nombre, k.sector?.nombre].filter(Boolean).join(' / ') || null,
            celda: k => k.area ? (
                <div className="max-w-[10rem]">
                    <div className="truncate" title={k.area.nombre}>{k.area.nombre}</div>
                    {k.sector && <div className="text-xs text-muted-foreground truncate">{k.sector.nombre}</div>}
                </div>
            ) : null,
        },
        ...(soloSgi ? [
            {
                id: 'vigencia', encabezado: 'Vigencia',
                ayuda: 'Hasta cuándo rige el objetivo: al final se evalúa si se logró. Amarillo: vence en 30 días o menos; rojo: venció.',
                valor: (k: KpiFila) => k.vigencia.hasta,
                celda: (k: KpiFila) => (
                    <div className="whitespace-nowrap">
                        <div className={k.vigencia.hasta ? 'tabular-nums' : 'text-xs text-muted-foreground'}>{k.vigencia.hasta ? fechaCorta(k.vigencia.hasta) : 'Sin plazo'}</div>
                        {k.vigencia.hasta && k.estado === 'Activo' && <div className={cn('text-xs', TONO_VIGENCIA[k.vigencia.estado])}>{textoVigencia(k.vigencia)}</div>}
                    </div>
                ),
            },
            {
                id: 'planificacion', encabezado: 'Planificación',
                ayuda: 'ISO 9001 6.2.2: qué se va a hacer, con qué recursos, quién responde y cuándo se finaliza. Debajo, los planes de acción abiertos.',
                valor: (k: KpiFila) => (k.faltantesIso.length ? textoFaltantes(k.faltantesIso) : 'Completa'),
                celda: (k: KpiFila) => (
                    <div className="max-w-[12rem]">
                        {k.faltantesIso.length > 0 ? (
                            <div className="truncate text-xs font-medium text-warning-700 dark:text-warning-300" title={textoFaltantes(k.faltantesIso)}>{textoFaltantes(k.faltantesIso)}</div>
                        ) : (
                            <div className="text-xs text-success-700 dark:text-success-400">Completa</div>
                        )}
                        <div className={cn('text-xs', k.planesVencidos > 0 ? 'font-medium text-danger-700 dark:text-danger-400' : 'text-muted-foreground')}>{textoPlanes(k)}</div>
                    </div>
                ),
            },
        ] as ColumnaTabla<KpiFila>[] : []),
        {
            id: 'responsable', encabezado: 'Responsable',
            ...(soloSgi && { ayuda: 'Quién responde por el objetivo. La columna oculta "Responsable de carga" muestra quién registra los valores.' }),
            valor: k => responsableDe(k)?.nombreCompleto ?? null,
            celda: k => {
                const p = responsableDe(k);
                return p ? <span className="block max-w-[9rem] truncate" title={p.nombreCompleto}>{p.nombreCompleto}</span> : soloSgi ? <span className="text-xs text-warning-700 dark:text-warning-300">Sin responsable</span> : null;
            },
        },
        ...(soloSgi ? [
            { id: 'responsableCarga', encabezado: 'Responsable de carga', oculta: true, valor: (k: KpiFila) => k.responsableCarga?.nombreCompleto ?? null },
            { id: 'accionesPrevistas', encabezado: 'Qué se va a hacer', oculta: true, valor: (k: KpiFila) => k.accionesPrevistas },
            { id: 'recursos', encabezado: 'Recursos', oculta: true, valor: (k: KpiFila) => k.recursos },
        ] as ColumnaTabla<KpiFila>[] : []),
        {
            id: 'tipo', encabezado: 'Tipo', oculta: true,
            valor: k => (k.automatico ? `Automático${k.dataset ? ` (${k.dataset.codigoDataset})` : ''}` : 'Manual'),
        },
        {
            id: 'carga', encabezado: 'Carga', oculta: true,
            valor: k => (k.estado !== 'Activo' ? 'Inactivo' : conFalla(k) ? 'Error al actualizar' : k.pendiente ? `Falta ${k.pendiente.etiqueta}` : k.desactualizado ? `Sin actualizar ${k.desactualizado.etiqueta}` : 'Al día'),
        },
        {
            id: 'acciones', encabezado: 'Acciones', ocultable: false, ordenable: false, exportable: false, alinear: 'fin', ancho: 140, fija: 'fin',
            celda: k => {
                const activo = k.estado === 'Activo';
                return (
                    <div className="flex items-center justify-end gap-1">
                        {puedeGestionar && activo && (k.automatico ? (
                            <Button size="sm" variant="ghost" icon={<RefreshCw />} isLoading={actualizando === k.id} disabled={!!actualizando} onClick={() => actualizar(k)}
                                aria-label={`Actualizar ${k.codigoKpi} desde el dataset`}>
                                Actualizar
                            </Button>
                        ) : (
                            <Button size="sm" variant={k.pendiente ? 'tonal' : 'ghost'} icon={<PenLine />} onClick={() => setRegistrar(k)} aria-label={`Registrar ${k.codigoKpi}`}>
                                Registrar
                            </Button>
                        ))}
                        <MenuAcciones etiqueta={`Acciones de ${k.codigoKpi}`} acciones={accionesFila(k)} />
                    </div>
                );
            },
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
    ]), [accionesFila, puedeGestionar, actualizando, soloSgi]);

    const agrupacion = useMemo(() => {
        if (vista.agrupar === 'ninguno') return null;
        const ordenAreas = areas.map(a => a.nombre);
        const ordenCategorias = categorias.map(c => c.nombre);
        const resumenGrupo = (filas: KpiFila[]) => {
            const faltan = filas.filter(faltaCargar).length;
            const no = filas.filter(f => f.estado === 'Activo' && f.estadoCumplimiento === 'No Cumple').length;
            if (!faltan && !no) return null;
            return (
                <span className="flex gap-3">
                    {no > 0 && <span className="text-danger-700 dark:text-danger-400">{no} no cumple{no === 1 ? '' : 'n'}</span>}
                    {faltan > 0 && <span className="text-info-700 dark:text-info-300">{faltan} falta{faltan === 1 ? '' : 'n'} cargar</span>}
                </span>
            );
        };
        if (vista.agrupar === 'area') return { clave: (k: KpiFila) => k.area?.nombre ?? null, orden: ordenAreas, sinGrupo: 'Sin área', resumen: resumenGrupo };
        if (vista.agrupar === 'categoria') return { clave: (k: KpiFila) => k.categoria?.nombre ?? null, orden: ordenCategorias, sinGrupo: 'Sin categoría', resumen: resumenGrupo };
        return { clave: (k: KpiFila) => (k.okr ? `${k.okr.codigoOkr} · ${k.okr.nombre}` : null), sinGrupo: 'Sin objetivo', resumen: resumenGrupo };
    }, [vista.agrupar, areas, categorias]);

    const sinIndicadores = cargado && propios.length === 0;
    const nombreNuevo = soloSgi ? 'Nuevo objetivo de calidad' : 'Nuevo indicador';
    const mostrarFaltan = () => {
        filtros.setValor(PENDIENTES, ['si']);
        filtros.setValor('estado', []);
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 min-h-8">
                <p className="text-sm text-muted-foreground mr-auto">
                    {cargado && propios.length > 0 && (
                        <>
                            {resumen.activos} {soloSgi ? (resumen.activos === 1 ? 'objetivo de calidad activo' : 'objetivos de calidad activos') : resumen.activos === 1 ? 'indicador activo' : 'indicadores activos'}
                            {resumen.pendientes + resumen.desactualizados > 0 && (
                                <> · <button type="button" className="btn-icon-inline text-info-700 dark:text-info-300 hover:underline" onClick={mostrarFaltan}>
                                    {resumen.pendientes + resumen.desactualizados} sin cargar en su último período
                                </button></>
                            )}
                            {resumen.fallas > 0 && (
                                <> · <button type="button" className="btn-icon-inline text-danger-700 dark:text-danger-400 hover:underline" onClick={() => filtros.setValor(FALLAS, ['si'])}>
                                    {resumen.fallas} {resumen.fallas === 1 ? 'automático no se pudo actualizar' : 'automáticos no se pudieron actualizar'}
                                </button></>
                            )}
                            {soloSgi && resumen.vencidos > 0 && (
                                <> · <button type="button" className="btn-icon-inline text-danger-700 dark:text-danger-400 hover:underline" onClick={() => filtros.setValor('vigencia', ['vencido'])}>
                                    {resumen.vencidos} {resumen.vencidos === 1 ? 'venció' : 'vencieron'}
                                </button></>
                            )}
                            {soloSgi && resumen.porVencer > 0 && (
                                <> · <button type="button" className="btn-icon-inline text-warning-700 dark:text-warning-300 hover:underline" onClick={() => filtros.setValor('vigencia', ['por_vencer'])}>
                                    {resumen.porVencer} {resumen.porVencer === 1 ? 'vence' : 'vencen'} en 30 días
                                </button></>
                            )}
                            {soloSgi && resumen.incompletos > 0 && (
                                <> · <button type="button" className="btn-icon-inline text-warning-700 dark:text-warning-300 hover:underline" onClick={() => filtros.setValor(FICHA, ['si'])}>
                                    {resumen.incompletos} con la planificación incompleta
                                </button></>
                            )}
                            {resumen.sinTratar > 0 && (
                                <> · <button type="button" className="btn-icon-inline text-danger-700 dark:text-danger-400 hover:underline" onClick={() => filtros.setValor(DESVIO, ['si'])}>
                                    {resumen.sinTratar} {resumen.sinTratar === 1 ? 'desvío' : 'desvíos'} sin plan de acción
                                </button></>
                            )}
                            {resumen.noCumplen > 0 && (
                                <> · <button type="button" className="btn-icon-inline text-danger-700 dark:text-danger-400 hover:underline" onClick={() => filtros.setValor('cumplimiento', ['No Cumple'])}>
                                    {resumen.noCumplen} no {resumen.noCumplen === 1 ? 'cumple' : 'cumplen'}
                                </button></>
                            )}
                        </>
                    )}
                </p>
                {soloSgi && filtrados.length > 0 && (
                    <Button variant="secondary" size="sm" icon={<Download />} onClick={() => exportarMatriz(filtrados)}
                        title="CSV con lo que pide ISO 9001 6.2 de cada objetivo (los que muestran los filtros)">
                        Exportar matriz
                    </Button>
                )}
                {puedeGestionar && (
                    <>
                        <Button variant="secondary" size="sm" icon={<FolderTree />} onClick={() => setVerCategorias(true)}>Categorías</Button>
                        <Button variant="secondary" size="sm" icon={<ClipboardList />} onClick={() => router.push('/okr-kpi/registrar')} title="Planilla del mes para cargar todos los valores juntos">
                            Registrar valores
                        </Button>
                        <Button size="sm" icon={<Plus />} onClick={() => setFormulario({ kpi: null })}>{nombreNuevo}</Button>
                    </>
                )}
            </div>

            {!sinIndicadores && (
                <FilterBar
                    busqueda={filtros.busqueda}
                    onBusqueda={filtros.setBusqueda}
                    placeholder="Buscar por código, nombre, área, categoría, objetivo o responsable…"
                    filtros={definiciones}
                    valores={filtros.valores}
                    onCambio={(id, valores) => {
                        filtros.setValor(id, valores);
                        if (id === 'area') filtros.setValor('sector', []);
                    }}
                    onLimpiar={filtros.limpiar}
                    extra={
                        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            Agrupar
                            <select
                                className="input h-8 min-h-0 w-auto py-0 pr-8 text-sm"
                                value={vista.agrupar}
                                onChange={e => setVista({ agrupar: e.target.value as Agrupar })}
                                aria-label="Agrupar indicadores"
                            >
                                <option value="area">por área</option>
                                <option value="categoria">por categoría</option>
                                <option value="okr">por objetivo</option>
                                <option value="ninguno">sin agrupar</option>
                            </select>
                        </label>
                    }
                />
            )}

            <DataTable
                etiqueta={soloSgi ? 'Objetivos de calidad' : 'Indicadores'}
                datos={filtrados}
                columnas={columnas}
                idFila={k => k.id}
                nombreFila={k => `${k.codigoKpi} ${k.nombre}`}
                unidad={soloSgi ? ['objetivo de calidad', 'objetivos de calidad'] : ['indicador', 'indicadores']}
                claveVista={clave}
                ordenInicial={{ id: 'codigo' }}
                agrupar={agrupacion}
                onFila={k => setDetalle(k.id)}
                filaActiva={detalle}
                claseFila={k => (k.estado !== 'Activo' ? 'opacity-70' : undefined)}
                exportar={soloSgi ? 'objetivos-de-calidad' : 'indicadores'}
                cargando={cargando}
                error={error}
                onReintentar={cargar}
                vacio={sinIndicadores ? (
                    <EmptyState
                        icon={<BarChart3 className="w-6 h-6" />}
                        title={soloSgi ? 'Todavía no hay objetivos de calidad' : 'Todavía no hay indicadores'}
                        description={soloSgi ? 'Un objetivo de calidad es un indicador marcado como del SGI (ISO 9001, 6.2).' : 'Un indicador mide algo contra una meta, período a período: a mano o desde un dataset.'}
                        action={puedeGestionar ? <Button icon={<Plus />} onClick={() => setFormulario({ kpi: null })}>{nombreNuevo}</Button> : undefined}
                    />
                ) : (
                    <EmptyState title={soloSgi ? 'Ningún objetivo de calidad coincide con los filtros' : 'Ningún indicador coincide con los filtros'} action={<Button variant="secondary" onClick={filtros.limpiar}>Limpiar filtros</Button>} />
                )}
            />

            <KpiFormulario
                abierto={!!formulario}
                kpi={formulario?.kpi ?? null}
                okrInicial={formulario?.kpi ? null : filtros.valores.okr?.length === 1 ? filtros.valores.okr[0] || null : null}
                esSgiPorDefecto={soloSgi}
                areas={areas}
                categorias={categorias}
                personas={personas}
                onCerrar={() => setFormulario(null)}
                onGuardado={k => {
                    setFormulario(null);
                    const que = k.esSgi ? 'Objetivo de calidad' : 'Indicador';
                    showToast(formulario?.kpi ? `${que} ${k.codigoKpi} guardado` : `${que} ${k.codigoKpi} creado`);
                    ponerFila(k);
                }}
                onGestionarCategorias={() => setVerCategorias(true)}
            />

            <RegistrarValor
                kpi={registrar}
                usuario={user?.nombreCompleto ?? null}
                personas={personas}
                onCerrar={() => setRegistrar(null)}
                onRegistrado={(fila, mensaje) => {
                    setRegistrar(null);
                    ponerFila(fila);
                    showToast(mensaje);
                }}
            />

            <DetalleIndicador
                kpiId={detalle}
                version={version}
                puedeGestionar={puedeGestionar}
                onCerrar={() => setDetalle(null)}
                onRegistrar={k => setRegistrar(k)}
                onActualizar={actualizar}
                actualizando={!!detalle && actualizando === detalle}
                onEditar={k => setFormulario({ kpi: k })}
                onIrAPlanes={onIrAPlanes ? planId => { setDetalle(null); onIrAPlanes(planId); } : undefined}
                onAbrirPlan={k => setNuevoPlan(k)}
            />

            <PlanFormulario
                abierto={!!nuevoPlan}
                kpi={nuevoPlan}
                personas={personas}
                onCerrar={() => setNuevoPlan(null)}
                onGuardado={async p => {
                    setNuevoPlan(null);
                    showToast(`Plan de acción de ${p.kpi.codigoKpi} creado${p.responsable && p.responsable.id !== user?.id ? `: se avisó a ${p.responsable.nombreCompleto}` : ''}`);
                    // La fila deja de marcar el desvío sin tratar.
                    const r = await fetch(`/api/okr-kpi/kpi/${p.kpi.id}`).catch(() => null);
                    const json = r && r.ok ? await r.json().catch(() => null) : null;
                    if (json?.kpi) ponerFila(json.kpi);
                }}
            />

            <CategoriasKpi
                abierto={verCategorias}
                onCerrar={() => setVerCategorias(false)}
                onCambio={lista => {
                    setCategorias(lista);
                    cargar();
                }}
            />

            <BajaElemento
                elemento={baja}
                onCancelar={() => setBaja(null)}
                onHecho={mensaje => {
                    setBaja(null);
                    setDetalle(null);
                    showToast(mensaje);
                    cargar();
                }}
            />
        </div>
    );
}
