'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useViewState } from '@/lib/hooks/useViewState';
import {
    cantidadFiltrosActivos,
    chipsDeFiltros,
    coincideBusqueda,
    type DefinicionFiltro,
    type OpcionFiltro,
    type ValoresFiltro,
} from '@/lib/tablas/filtrar';

export type { DefinicionFiltro, OpcionFiltro, ValoresFiltro };

/** Búsqueda y filtros de una lista, recordados durante la sesión con la clave de la vista. */
export function useFiltros(clave: string, inicial: ValoresFiltro = {}) {
    const [estado, setEstado] = useViewState<{ busqueda: string; valores: ValoresFiltro }>(`filtros:${clave}`, {
        busqueda: '',
        valores: inicial,
    });
    return {
        busqueda: estado.busqueda,
        valores: estado.valores,
        setBusqueda: (busqueda: string) => setEstado({ busqueda }),
        setValor: (id: string, valores: string[]) => setEstado(prev => ({ valores: { ...prev.valores, [id]: valores } })),
        limpiar: () => setEstado({ busqueda: '', valores: {} }),
        activos: cantidadFiltrosActivos(estado.valores, estado.busqueda),
    };
}

/** Selector de un filtro: botón con el nombre y la cantidad elegida, y una lista con casillas. */
export function FilterSelect({
    definicion,
    elegidos,
    onCambio,
}: {
    definicion: DefinicionFiltro;
    elegidos: string[];
    onCambio: (valores: string[]) => void;
}) {
    const [abierto, setAbierto] = useState(false);
    const [texto, setTexto] = useState('');
    const raiz = useRef<HTMLDivElement>(null);
    const boton = useRef<HTMLButtonElement>(null);
    const idLista = useId();
    const multiple = definicion.multiple !== false;

    useEffect(() => {
        if (!abierto) {
            setTexto('');
            return;
        }
        const fuera = (e: MouseEvent) => {
            if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false);
        };
        const tecla = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                setAbierto(false);
                boton.current?.focus();
            }
        };
        document.addEventListener('mousedown', fuera);
        document.addEventListener('keydown', tecla);
        return () => {
            document.removeEventListener('mousedown', fuera);
            document.removeEventListener('keydown', tecla);
        };
    }, [abierto]);

    const conBusqueda = definicion.opciones.length > 8;
    const visibles = definicion.opciones.filter(o => coincideBusqueda(texto, [o.etiqueta]));
    const activo = elegidos.length > 0;
    const unico = !multiple && activo ? definicion.opciones.find(o => o.valor === elegidos[0])?.etiqueta : null;

    const elegir = (o: OpcionFiltro) => {
        if (!multiple) {
            onCambio(elegidos[0] === o.valor ? [] : [o.valor]);
            setAbierto(false);
            boton.current?.focus();
            return;
        }
        onCambio(elegidos.includes(o.valor) ? elegidos.filter(v => v !== o.valor) : [...elegidos, o.valor]);
    };

    return (
        <div className="relative" ref={raiz}>
            <button
                ref={boton}
                type="button"
                onClick={() => setAbierto(a => !a)}
                aria-expanded={abierto}
                aria-controls={abierto ? idLista : undefined}
                className={cn(
                    'btn btn-sm border',
                    activo
                        ? 'border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/50 dark:text-brand-200'
                        : 'border-border bg-card text-foreground hover:bg-slate-50 dark:hover:bg-slate-800'
                )}
            >
                <span className="truncate max-w-[160px]">{unico ? `${definicion.etiqueta}: ${unico}` : definicion.etiqueta}</span>
                {multiple && activo && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-[11px] font-semibold text-primary-foreground tabular-nums">
                        {elegidos.length}
                    </span>
                )}
                <ChevronDown className="text-muted-foreground" aria-hidden="true" />
            </button>
            {abierto && (
                <div
                    id={idLista}
                    className="absolute left-0 z-50 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover text-popover-foreground shadow-xl animate-in fade-in duration-150"
                >
                    {conBusqueda && (
                        <div className="p-2 border-b border-border">
                            <div className="relative">
                                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                                <input
                                    autoFocus
                                    type="search"
                                    value={texto}
                                    onChange={e => setTexto(e.target.value)}
                                    placeholder={`Buscar ${definicion.etiqueta.toLowerCase()}…`}
                                    aria-label={`Buscar en ${definicion.etiqueta}`}
                                    className="input h-8 min-h-0 pl-7 text-sm"
                                />
                            </div>
                        </div>
                    )}
                    <div role="group" aria-label={definicion.etiqueta} className="max-h-72 overflow-y-auto p-1">
                        {visibles.length === 0 && <p className="px-2 py-3 text-center text-xs text-muted-foreground">Sin coincidencias</p>}
                        {visibles.map(o => {
                            const marcado = elegidos.includes(o.valor);
                            return (
                                <label
                                    key={o.valor}
                                    className="flex items-center gap-2 px-2 h-8 rounded-lg text-[13px] cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700/60"
                                >
                                    {multiple ? (
                                        <input type="checkbox" className="w-3.5 h-3.5 accent-primary shrink-0" checked={marcado} onChange={() => elegir(o)} />
                                    ) : (
                                        <input type="radio" name={idLista} className="sr-only" checked={marcado} onChange={() => elegir(o)} onClick={() => marcado && elegir(o)} />
                                    )}
                                    {!multiple && <Check className={cn('w-3.5 h-3.5 shrink-0 text-primary', !marcado && 'invisible')} aria-hidden="true" />}
                                    <span className="flex-1 truncate">{o.etiqueta}</span>
                                    {o.cantidad !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{o.cantidad}</span>}
                                </label>
                            );
                        })}
                    </div>
                    {multiple && activo && (
                        <div className="flex justify-between gap-2 px-2 py-1.5 border-t border-border">
                            <span className="text-xs text-muted-foreground self-center">
                                {elegidos.length} {elegidos.length === 1 ? 'elegido' : 'elegidos'}
                            </span>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCambio([])}>
                                Quitar
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * Barra de filtros de una lista (DESIGN_SYSTEM §3 "Filtrar"): búsqueda en vivo, un selector
 * por filtro, chips de lo elegido y "Limpiar filtros". `extra` queda a la derecha (orden, vista).
 */
export function FilterBar({
    busqueda,
    onBusqueda,
    placeholder = 'Buscar…',
    filtros = [],
    valores,
    onCambio,
    onLimpiar,
    extra,
    className,
}: {
    busqueda?: string;
    onBusqueda?: (texto: string) => void;
    placeholder?: string;
    filtros?: DefinicionFiltro[];
    valores: ValoresFiltro;
    onCambio: (id: string, valores: string[]) => void;
    onLimpiar: () => void;
    extra?: React.ReactNode;
    className?: string;
}) {
    const chips = chipsDeFiltros(filtros, valores);
    const hayAlgo = chips.length > 0 || !!busqueda?.trim();

    return (
        <div className={cn('flex flex-col gap-2', className)}>
            <div className="flex flex-wrap items-center gap-2">
                {onBusqueda && (
                    <div className="relative w-full sm:w-64">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                        <input
                            type="search"
                            value={busqueda ?? ''}
                            onChange={e => onBusqueda(e.target.value)}
                            placeholder={placeholder}
                            aria-label={placeholder.replace(/…$/, '')}
                            className="input h-8 min-h-0 pl-8 text-sm"
                        />
                    </div>
                )}
                {filtros.map(def => (
                    <FilterSelect key={def.id} definicion={def} elegidos={valores[def.id] ?? []} onCambio={v => onCambio(def.id, v)} />
                ))}
                {hayAlgo && (
                    <button type="button" onClick={onLimpiar} className="btn btn-ghost btn-sm text-muted-foreground">
                        Limpiar filtros
                    </button>
                )}
                {extra && <div className="flex items-center gap-2 sm:ml-auto">{extra}</div>}
            </div>
            {chips.length > 0 && (
                <ul className="flex flex-wrap items-center gap-1.5" aria-label="Filtros aplicados">
                    {chips.map(chip => (
                        <li key={`${chip.id}:${chip.valor}`}>
                            <span className="badge badge-neutral pr-1">
                                {chip.texto}
                                <button
                                    type="button"
                                    onClick={() => onCambio(chip.id, (valores[chip.id] ?? []).filter(v => v !== chip.valor))}
                                    className="btn-icon-inline inline-flex items-center justify-center w-4 h-4 rounded hover:bg-slate-200 dark:hover:bg-slate-600"
                                    aria-label={`Quitar ${chip.texto}`}
                                >
                                    <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export default FilterBar;
