'use client';

/**
 * Botón que abre un menú con búsqueda y opciones agrupadas (columnas, tablas, medidas…). Se dibuja en un portal con
 * posición fija, así no lo recorta el scroll de los pasos; si la página se desplaza, el menú acompaña al botón (y se
 * cierra si el botón sale de la vista). Flechas para moverse, Enter para elegir, Escape para cerrar; el foco vuelve
 * al botón.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { normalizarTexto } from '@/lib/tablas/filtrar';

export interface OpcionMenu {
    id: string;
    texto: string;
    /** A la derecha, en gris (tipo, cantidad de filas…). */
    detalle?: string;
    icono?: ReactNode;
    /** Ayuda al pasar el mouse. */
    titulo?: string;
    /** Texto extra para la búsqueda. */
    buscar?: string;
}

export interface GrupoMenu {
    id: string;
    titulo?: ReactNode;
    opciones: OpcionMenu[];
}

interface Props {
    grupos: GrupoMenu[];
    onElegir: (id: string) => void;
    /** Nombre accesible del botón (y del menú). */
    etiqueta: string;
    children: ReactNode;
    className?: string;
    /** Ayuda arriba de la lista. */
    ayuda?: string;
    placeholder?: string;
    vacio?: string;
    valorId?: string | null;
    disabled?: boolean;
    /** Sin búsqueda (listas cortas). */
    sinBusqueda?: boolean;
    ancho?: number;
}

export default function MenuBuscable({
    grupos, onElegir, etiqueta, children, className, ayuda, placeholder = 'Buscar…', vacio = 'Ninguna opción coincide.', valorId, disabled, sinBusqueda, ancho = 300,
}: Props) {
    const idBase = useId();
    const [abierto, setAbierto] = useState(false);
    const [busqueda, setBusqueda] = useState('');
    const [activo, setActivo] = useState(0);
    const [posicion, setPosicion] = useState<{ top: number; left: number; maxAlto: number } | null>(null);
    const boton = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const lista = useRef<HTMLUListElement>(null);

    const filtrados = useMemo(() => {
        const q = normalizarTexto(busqueda.trim());
        return grupos
            .map(g => ({ ...g, opciones: q ? g.opciones.filter(o => normalizarTexto(`${o.texto} ${o.detalle ?? ''} ${o.buscar ?? ''}`).includes(q)) : g.opciones }))
            .filter(g => g.opciones.length > 0);
    }, [grupos, busqueda]);
    const planas = useMemo(() => filtrados.flatMap(g => g.opciones), [filtrados]);

    const cerrar = useCallback((devolverFoco = true) => {
        setAbierto(false);
        setBusqueda('');
        if (devolverFoco) boton.current?.focus();
    }, []);

    const elegir = (i: number) => {
        const o = planas[i];
        if (!o) return;
        cerrar();
        onElegir(o.id);
    };

    const posicionar = useCallback(() => {
        if (!boton.current) return;
        const r = boton.current.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) { cerrar(false); return; }
        const abajo = window.innerHeight - r.bottom - 12;
        const arriba = r.top - 12;
        const haciaAbajo = abajo >= 260 || abajo >= arriba;
        const maxAlto = Math.min(380, haciaAbajo ? abajo : arriba);
        const top = haciaAbajo ? r.bottom + 4 : Math.max(8, r.top - 4 - Math.min(maxAlto, menu.current?.offsetHeight ?? maxAlto));
        const left = Math.min(Math.max(8, r.left), window.innerWidth - ancho - 8);
        setPosicion(p => (p && p.top === top && p.left === left && p.maxAlto === maxAlto ? p : { top, left, maxAlto }));
    }, [ancho, cerrar]);

    useLayoutEffect(() => { if (abierto) posicionar(); }, [abierto, posicionar]);

    useEffect(() => {
        if (!abierto) return;
        const fuera = (e: MouseEvent) => {
            const t = e.target as Node;
            if (!menu.current?.contains(t) && !boton.current?.contains(t)) cerrar(false);
        };
        const mover = (e: Event) => { if (!menu.current?.contains(e.target as Node)) posicionar(); };
        document.addEventListener('mousedown', fuera);
        window.addEventListener('scroll', mover, true);
        window.addEventListener('resize', mover);
        if (sinBusqueda) requestAnimationFrame(() => menu.current?.focus());
        return () => {
            document.removeEventListener('mousedown', fuera);
            window.removeEventListener('scroll', mover, true);
            window.removeEventListener('resize', mover);
        };
    }, [abierto, cerrar, posicionar, sinBusqueda]);

    useEffect(() => { setActivo(0); }, [busqueda, abierto]);
    useEffect(() => {
        lista.current?.querySelector<HTMLElement>(`[data-indice="${activo}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [activo]);

    const alTeclear = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setActivo(i => Math.min(planas.length - 1, i + 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo(i => Math.max(0, i - 1)); }
        else if (e.key === 'Enter') { e.preventDefault(); elegir(activo); }
        else if (e.key === 'Tab') cerrar(false);
    };

    let indice = -1;
    return (
        <>
            <button
                ref={boton}
                type="button"
                disabled={disabled}
                onClick={() => (abierto ? cerrar() : setAbierto(true))}
                className={className}
                aria-label={etiqueta}
                title={etiqueta}
                aria-haspopup="listbox"
                aria-expanded={abierto}
            >
                {children}
            </button>
            {abierto && typeof document !== 'undefined' && createPortal(
                <div
                    ref={menu}
                    role="dialog"
                    aria-label={etiqueta}
                    tabIndex={-1}
                    onKeyDown={alTeclear}
                    style={{ position: 'fixed', top: posicion?.top ?? -9999, left: posicion?.left ?? -9999, width: ancho, maxHeight: posicion?.maxAlto }}
                    className="z-[80] flex flex-col overflow-hidden rounded-xl border border-border bg-popover shadow-xl focus:outline-none"
                >
                    {(!sinBusqueda || ayuda) && (
                        <div className="border-b border-border p-2">
                            {!sinBusqueda && (
                                <label className="relative block">
                                    <span className="sr-only">{placeholder}</span>
                                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                    <input
                                        autoFocus
                                        type="search"
                                        value={busqueda}
                                        onChange={e => setBusqueda(e.target.value)}
                                        placeholder={placeholder}
                                        className="input h-8 pl-8 text-[13px]"
                                        role="combobox"
                                        aria-expanded="true"
                                        aria-controls={`${idBase}-lista`}
                                        aria-activedescendant={planas[activo] ? `${idBase}-${activo}` : undefined}
                                    />
                                </label>
                            )}
                            {ayuda && <p className={cn('text-[11.5px] text-muted-foreground', !sinBusqueda && 'mt-1.5')}>{ayuda}</p>}
                        </div>
                    )}
                    {planas.length === 0 ? (
                        <p className="px-3 py-4 text-[13px] text-muted-foreground">{vacio}</p>
                    ) : (
                        <ul ref={lista} id={`${idBase}-lista`} role="listbox" aria-label={etiqueta} className="min-h-0 flex-1 overflow-y-auto p-1">
                            {filtrados.map(g => (
                                <li key={g.id} role="presentation">
                                    {g.titulo && (
                                        <p className="sticky top-0 z-[1] bg-popover px-2 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.titulo}</p>
                                    )}
                                    <ul role="presentation">
                                        {g.opciones.map(o => {
                                            indice += 1;
                                            const i = indice;
                                            const elegida = valorId === o.id;
                                            return (
                                                <li
                                                    key={o.id}
                                                    id={`${idBase}-${i}`}
                                                    data-indice={i}
                                                    role="option"
                                                    aria-selected={elegida}
                                                    onMouseMove={() => { if (activo !== i) setActivo(i); }}
                                                    onMouseDown={e => e.preventDefault()}
                                                    onClick={() => elegir(i)}
                                                    title={o.titulo}
                                                    className={cn(
                                                        'flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] text-foreground',
                                                        i === activo && 'bg-slate-100 dark:bg-slate-700/60',
                                                        elegida && 'font-semibold text-brand-700 dark:text-brand-300'
                                                    )}
                                                >
                                                    {o.icono !== undefined && <span className="flex w-3.5 shrink-0 justify-center [&>svg]:h-3.5 [&>svg]:w-3.5">{o.icono}</span>}
                                                    <span className="min-w-0 truncate">{o.texto}</span>
                                                    {o.detalle && <span className="ml-auto shrink-0 pl-2 text-[11px] font-normal text-muted-foreground">{o.detalle}</span>}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>,
                document.body
            )}
        </>
    );
}
