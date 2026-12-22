'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { DataTable, EmptyState, EstadoCumplimiento, FilterBar, Button, useFiltros, type ColumnaTabla, type DefinicionFiltro } from '@/components/ui';
import { cn } from '@/lib/cn';
import { useViewState } from '@/lib/hooks/useViewState';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { formatearValor } from '@/lib/okr/indicadores';
import type { RegistroConKpi } from '@/lib/okr/tipos';
import { fechaHora } from './okr/formato';

const ORIGEN: Record<string, string> = { manual: 'Manual', automatico: 'Dataset', importacion: 'Importación' };
const ETIQUETA_CUMPLIMIENTO: Record<string, string> = { Cumple: 'Cumple', 'En Riesgo': 'En riesgo', 'No Cumple': 'No cumple' };

/**
 * Registros de todos los indicadores, los más recientes primero: quién cargó qué valor y cuándo. Con "Ver
 * correcciones" también los valores reemplazados (trazabilidad de cada cambio).
 */
export default function HistoricoTab({ isActive = true }: { user?: unknown; isActive?: boolean }) {
    const [registros, setRegistros] = useState<RegistroConKpi[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [cargadoCon, setCargadoCon] = useState<boolean | null>(null);
    const [vista, setVista] = useViewState<{ correcciones: boolean }>('kpi-registros-vista', { correcciones: false });
    const filtros = useFiltros('kpi-registros');

    const cargar = useCallback(async (correcciones: boolean) => {
        setCargando(true);
        setError(null);
        try {
            const r = await fetch(`/api/okr-kpi/registros${correcciones ? '?reemplazados=1' : ''}`);
            const json = await r.json().catch(() => null);
            if (!r.ok) throw new Error(json?.error || 'No se pudieron leer los registros');
            setRegistros(json);
            setCargadoCon(correcciones);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudieron leer los registros');
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        if (isActive && cargadoCon !== vista.correcciones) cargar(vista.correcciones);
    }, [isActive, cargadoCon, vista.correcciones, cargar]);

    const definiciones: DefinicionFiltro[] = useMemo(() => {
        const nombres = new Map(registros.map(r => [r.kpi.id, `${r.kpi.codigoKpi} ${r.kpi.nombre}`]));
        return [
            { id: 'kpi', etiqueta: 'Indicador', opciones: opcionesDesde(registros, r => r.kpi.id, id => nombres.get(id) ?? id) },
            { id: 'area', etiqueta: 'Área', opciones: opcionesDesde(registros, r => r.kpi.area ?? '', a => a || 'Sin área') },
            { id: 'cumplimiento', etiqueta: 'Cumplimiento', opciones: opcionesDesde(registros, r => r.estadoCumplimiento, c => ETIQUETA_CUMPLIMIENTO[c] ?? c) },
            { id: 'origen', etiqueta: 'Origen', opciones: opcionesDesde(registros, r => r.origen, o => ORIGEN[o] ?? o) },
            { id: 'usuario', etiqueta: 'Cargado por', opciones: opcionesDesde(registros, r => r.usuario ?? '', u => u || 'Sin usuario') },
        ];
    }, [registros]);

    const filtrados = useMemo(() => {
        const v = filtros.valores;
        return registros.filter(r =>
            coincideBusqueda(filtros.busqueda, [r.kpi.codigoKpi, r.kpi.nombre, r.etiquetaPeriodo, r.periodo, r.comentario, r.usuario, r.kpi.okr]) &&
            coincideFiltro(v.kpi, r.kpi.id) &&
            coincideFiltro(v.area, r.kpi.area ?? '') &&
            coincideFiltro(v.cumplimiento, r.estadoCumplimiento) &&
            coincideFiltro(v.origen, r.origen) &&
            coincideFiltro(v.usuario, r.usuario ?? '')
        );
    }, [registros, filtros.busqueda, filtros.valores]);

    const columnas: ColumnaTabla<RegistroConKpi>[] = useMemo(() => [
        {
            id: 'fecha', encabezado: 'Cargado', ancho: 132,
            valor: r => r.fecha,
            celda: r => <span className="tabular-nums whitespace-nowrap">{fechaHora(r.fecha)}</span>,
        },
        {
            id: 'indicador', encabezado: 'Indicador', ocultable: false,
            valor: r => `${r.kpi.codigoKpi} ${r.kpi.nombre}`,
            celda: r => (
                <div className="min-w-[12rem] max-w-[22rem]">
                    <div className="truncate"><span className="font-mono text-xs text-muted-foreground mr-1.5">{r.kpi.codigoKpi}</span><span className="font-medium text-foreground">{r.kpi.nombre}</span></div>
                    <div className="text-xs text-muted-foreground truncate">{[r.kpi.area, r.kpi.okr].filter(Boolean).join(' · ')}</div>
                </div>
            ),
        },
        {
            id: 'periodo', encabezado: 'Período',
            valor: r => r.periodo,
            celda: r => <span className="whitespace-nowrap">{r.etiquetaPeriodo}</span>,
        },
        {
            id: 'valor', encabezado: 'Valor', alinear: 'fin',
            valor: r => r.valor,
            celda: r => <span className={cn('tabular-nums whitespace-nowrap', r.estado === 'reemplazado' ? 'line-through text-muted-foreground' : 'font-medium text-foreground')}>{formatearValor(r.valor, r.kpi)}</span>,
        },
        {
            id: 'cumplimiento', encabezado: 'Cumplimiento',
            valor: r => ETIQUETA_CUMPLIMIENTO[r.estadoCumplimiento] ?? r.estadoCumplimiento,
            celda: r => <EstadoCumplimiento estado={r.estadoCumplimiento} variante="punto" className="text-xs" />,
        },
        {
            id: 'origen', encabezado: 'Origen',
            valor: r => ORIGEN[r.origen] ?? r.origen,
        },
        {
            id: 'usuario', encabezado: 'Cargado por',
            valor: r => r.usuario,
        },
        {
            id: 'comentario', encabezado: 'Observaciones',
            valor: r => r.comentario,
            celda: r => r.comentario ? <span className="block max-w-[20rem] truncate" title={r.comentario}>{r.comentario}</span> : null,
        },
        {
            id: 'estado', encabezado: 'Estado', oculta: !vista.correcciones,
            valor: r => (r.estado === 'reemplazado' ? 'Reemplazado' : 'Vigente'),
            celda: r => r.estado === 'reemplazado' ? (
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Reemplazado{r.reemplazadoPor && <span className="block">por {formatearValor(r.reemplazadoPor.valor, r.kpi)}{r.reemplazadoPor.usuario ? ` (${r.reemplazadoPor.usuario})` : ''}</span>}
                </span>
            ) : <span className="text-xs text-muted-foreground">Vigente</span>,
        },
    ], [vista.correcciones]);

    const sinRegistros = cargadoCon !== null && registros.length === 0;

    return (
        <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
                Cada valor cargado, con quién y cuándo. Un valor corregido no se borra: queda como reemplazado.
            </p>
            {!sinRegistros && (
                <FilterBar
                    busqueda={filtros.busqueda}
                    onBusqueda={filtros.setBusqueda}
                    placeholder="Buscar por indicador, período, observación o usuario…"
                    filtros={definiciones}
                    valores={filtros.valores}
                    onCambio={filtros.setValor}
                    onLimpiar={filtros.limpiar}
                    extra={
                        <button
                            type="button"
                            className={cn('btn btn-sm', vista.correcciones ? 'btn-tonal' : 'btn-ghost')}
                            aria-pressed={vista.correcciones}
                            onClick={() => setVista({ correcciones: !vista.correcciones })}
                        >
                            <History aria-hidden="true" /> Ver correcciones
                        </button>
                    }
                />
            )}
            <DataTable
                etiqueta="Registros de indicadores"
                datos={filtrados}
                columnas={columnas}
                idFila={r => r.id}
                nombreFila={r => `${r.kpi.codigoKpi} ${r.etiquetaPeriodo}`}
                unidad={['registro', 'registros']}
                claveVista="kpi-registros"
                ordenInicial={{ id: 'fecha', desc: true }}
                claseFila={r => (r.estado === 'reemplazado' ? 'opacity-70' : undefined)}
                exportar="registros-de-indicadores"
                cargando={cargando}
                error={error}
                onReintentar={() => cargar(vista.correcciones)}
                vacio={sinRegistros ? (
                    <EmptyState icon={<History className="w-6 h-6" />} title="Todavía no hay registros" description="Se cargan desde Indicadores, con Registrar o al actualizar desde un dataset." />
                ) : (
                    <EmptyState title="Ningún registro coincide con los filtros" action={<Button variant="secondary" onClick={filtros.limpiar}>Limpiar filtros</Button>} />
                )}
            />
        </div>
    );
}
