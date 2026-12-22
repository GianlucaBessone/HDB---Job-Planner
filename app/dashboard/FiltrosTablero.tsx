'use client';

import React, { useMemo } from 'react';
import { Actualizado, FilterBar, type DefinicionFiltro } from '@/components/ui';
import { cn } from '@/lib/cn';
import { FILTROS_TABLERO_INICIALES, type FiltrosTablero, type OpcionesTablero } from '@/lib/dashboard/agregacion';
import { PERIODOS_TABLERO, periodoDeRango, rangoDePeriodo, textoRango, type PeriodoTablero } from '@/lib/dashboard/periodo';
import { ETIQUETA_CLASIFICACION } from './graficos';

export const ESTADOS_TABLERO: { id: string; etiqueta: string }[] = [
    { id: 'active', etiqueta: 'No finalizados' },
    { id: 'por_hacer', etiqueta: 'Por hacer' },
    { id: 'planificado', etiqueta: 'Planificado' },
    { id: 'activo', etiqueta: 'Activo' },
    { id: 'en_riesgo', etiqueta: 'En riesgo' },
    { id: 'atrasado', etiqueta: 'Atrasado' },
    { id: 'finished', etiqueta: 'Finalizados' },
    { id: 'fijo', etiqueta: 'Proyectos fijos' },
    { id: 'all', etiqueta: 'Todos' },
];

export const etiquetaEstado = (id: string) => ESTADOS_TABLERO.find(e => e.id === id)?.etiqueta ?? id;

/**
 * Barra de filtros del tablero (Proyectos y Órdenes): período, estado, cliente, proyecto, clasificación,
 * persona y área de demora, con chips. A la derecha, cuándo se calculó y "Actualizar".
 */
export function FiltrosTablero({
    filtros,
    onCambio,
    clientes,
    opciones,
    hoy,
    actualizado,
    actualizando,
    onActualizar,
    ocultar = [],
}: {
    /** Filtros que no aplican a la pestaña (p. ej. Órdenes no usa clasificación ni área). */
    ocultar?: string[];
    filtros: FiltrosTablero;
    onCambio: (cambio: Partial<FiltrosTablero>) => void;
    clientes: { id: string; nombre: string }[];
    opciones: OpcionesTablero | null;
    hoy: string;
    actualizado: string | null;
    actualizando: boolean;
    onActualizar: () => void;
}) {
    const definiciones: DefinicionFiltro[] = useMemo(() => [
        { id: 'estado', etiqueta: 'Estado', multiple: false, opciones: ESTADOS_TABLERO.filter(e => e.id !== 'active').map(e => ({ valor: e.id, etiqueta: e.etiqueta })) },
        { id: 'cliente', etiqueta: 'Cliente', multiple: false, opciones: clientes.map(c => ({ valor: c.id, etiqueta: c.nombre })) },
        {
            id: 'proyecto', etiqueta: 'Proyecto', multiple: false,
            opciones: (opciones?.proyectos ?? []).map(p => ({ valor: p.id, etiqueta: p.codigo ? `${p.codigo} · ${p.nombre}` : p.nombre })),
        },
        { id: 'clasificacion', etiqueta: 'Clasificación', multiple: false, opciones: (Object.keys(ETIQUETA_CLASIFICACION) as (keyof typeof ETIQUETA_CLASIFICACION)[]).map(c => ({ valor: c, etiqueta: ETIQUETA_CLASIFICACION[c] })) },
        { id: 'operador', etiqueta: 'Persona', multiple: false, opciones: (opciones?.operadores ?? []).map(n => ({ valor: n, etiqueta: n })) },
        { id: 'area', etiqueta: 'Área de demora', multiple: false, opciones: (opciones?.areas ?? []).map(a => ({ valor: a, etiqueta: a })) },
    ].filter(d => !ocultar.includes(d.id)), [clientes, opciones, ocultar.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

    const valores = {
        estado: filtros.estado && filtros.estado !== 'active' ? [filtros.estado] : [],
        cliente: filtros.clienteId ? [filtros.clienteId] : [],
        proyecto: filtros.proyectoId ? [filtros.proyectoId] : [],
        clasificacion: filtros.clasificacion ? [filtros.clasificacion] : [],
        operador: filtros.operador ? [filtros.operador] : [],
        area: filtros.area ? [filtros.area] : [],
    };

    const cambiar = (id: string, v: string[]) => {
        const valor = v[0] ?? '';
        if (id === 'estado') onCambio({ estado: valor || 'active' });
        else if (id === 'cliente') onCambio({ clienteId: valor });
        else if (id === 'proyecto') onCambio({ proyectoId: valor });
        else if (id === 'clasificacion') onCambio({ clasificacion: valor });
        else if (id === 'operador') onCambio({ operador: valor });
        else if (id === 'area') onCambio({ area: valor });
    };

    return (
        <div className="flex flex-wrap items-start gap-2">
            <SelectorPeriodo desde={filtros.desde} hasta={filtros.hasta} hoy={hoy} onCambio={onCambio} />
            <FilterBar
                className="w-full min-w-0 sm:w-auto sm:flex-1"
                filtros={definiciones}
                valores={valores}
                onCambio={cambiar}
                onLimpiar={() => onCambio({ ...FILTROS_TABLERO_INICIALES, desde: filtros.desde, hasta: filtros.hasta })}
                extra={<Actualizado actualizado={actualizado} actualizando={actualizando} onActualizar={onActualizar} />}
            />
        </div>
    );
}

/** Período rápido ("Últimos 6 meses"…) o, con "Personalizado", dos fechas. */
export function SelectorPeriodo({ desde, hasta, hoy, onCambio }: { desde: string; hasta: string; hoy: string; onCambio: (r: { desde?: string; hasta?: string }) => void }) {
    const periodo = periodoDeRango(desde, hasta, hoy);
    const elegir = (p: PeriodoTablero) => {
        const r = rangoDePeriodo(p, hoy);
        if (r) onCambio(r);
        // "Personalizado" deja las fechas que haya y muestra los campos.
        else if (!desde && !hasta) onCambio({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy });
    };
    return (
        <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="tablero-periodo">Período</label>
            <select
                id="tablero-periodo"
                value={periodo}
                onChange={e => elegir(e.target.value as PeriodoTablero)}
                className={cn('input h-8 min-h-0 w-auto py-0 pr-8 text-sm', (desde || hasta) && 'border-brand-300 dark:border-brand-700')}
            >
                {PERIODOS_TABLERO.map(p => (
                    <option key={p.id} value={p.id}>{p.id === 'personalizado' && periodo === 'personalizado' ? textoRango(desde, hasta) : p.etiqueta}</option>
                ))}
            </select>
            {periodo === 'personalizado' && (
                <>
                    <input type="date" aria-label="Desde" value={desde} max={hasta || undefined} onChange={e => onCambio({ desde: e.target.value })} className="input h-8 min-h-0 w-[9.5rem] text-sm" />
                    <span className="text-xs text-muted-foreground">a</span>
                    <input type="date" aria-label="Hasta" value={hasta} min={desde || undefined} onChange={e => onCambio({ hasta: e.target.value })} className="input h-8 min-h-0 w-[9.5rem] text-sm" />
                </>
            )}
        </div>
    );
}
