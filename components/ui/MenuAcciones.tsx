'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface AccionMenu {
    id: string;
    etiqueta: string;
    icono?: React.ReactNode;
    onClick: () => void;
    /** Acción destructiva (texto en rojo, va al final con un separador). */
    peligro?: boolean;
    deshabilitada?: boolean;
    /** Por qué está deshabilitada, o ayuda breve. */
    ayuda?: string;
}

const ANCHO = 208;

/**
 * Menú "⋯" de acciones secundarias de una fila. Se dibuja en un portal con posición fija, así no lo
 * recorta el scroll de la tabla. Escape o un clic afuera lo cierran; flechas para moverse.
 */
export function MenuAcciones({ acciones, etiqueta, className }: { acciones: AccionMenu[]; etiqueta: string; className?: string }) {
    const [abierto, setAbierto] = useState(false);
    const [posicion, setPosicion] = useState<{ top: number; left: number } | null>(null);
    const boton = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);

    const visibles = acciones.filter(a => !a.peligro);
    const peligrosas = acciones.filter(a => a.peligro);

    const cerrar = useCallback((devolverFoco = true) => {
        setAbierto(false);
        if (devolverFoco) boton.current?.focus();
    }, []);

    useLayoutEffect(() => {
        if (!abierto || !boton.current) return;
        const r = boton.current.getBoundingClientRect();
        const alto = menu.current?.offsetHeight ?? 0;
        const abajo = r.bottom + 4 + alto <= window.innerHeight - 8;
        setPosicion({
            top: abajo ? r.bottom + 4 : Math.max(8, r.top - 4 - alto),
            left: Math.min(Math.max(8, r.right - ANCHO), window.innerWidth - ANCHO - 8),
        });
    }, [abierto]);

    useEffect(() => {
        if (!abierto) return;
        const fuera = (e: MouseEvent) => {
            const t = e.target as Node;
            if (!menu.current?.contains(t) && !boton.current?.contains(t)) cerrar(false);
        };
        const tecla = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.preventDefault(); cerrar(); }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? []);
                if (items.length === 0) return;
                const i = items.indexOf(document.activeElement as HTMLButtonElement);
                const siguiente = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
                items[siguiente].focus();
            }
        };
        const mover = () => cerrar(false);
        document.addEventListener('mousedown', fuera);
        document.addEventListener('keydown', tecla);
        window.addEventListener('scroll', mover, true);
        window.addEventListener('resize', mover);
        requestAnimationFrame(() => menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')?.focus());
        return () => {
            document.removeEventListener('mousedown', fuera);
            document.removeEventListener('keydown', tecla);
            window.removeEventListener('scroll', mover, true);
            window.removeEventListener('resize', mover);
        };
    }, [abierto, cerrar]);

    const item = (a: AccionMenu) => (
        <button
            key={a.id}
            type="button"
            role="menuitem"
            disabled={a.deshabilitada}
            title={a.ayuda}
            onClick={() => { cerrar(); a.onClick(); }}
            className={cn(
                'flex w-full items-center gap-2 h-8 px-2 rounded-lg text-[13px] text-left disabled:opacity-50 disabled:cursor-not-allowed',
                a.peligro
                    ? 'text-danger-600 dark:text-danger-400 hover:bg-danger-50 dark:hover:bg-danger-950/40 focus:bg-danger-50 dark:focus:bg-danger-950/40'
                    : 'text-foreground hover:bg-slate-100 dark:hover:bg-slate-700/60 focus:bg-slate-100 dark:focus:bg-slate-700/60',
                'focus:outline-none'
            )}
        >
            {a.icono && <span className={cn('w-3.5 h-3.5 shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5', !a.peligro && 'text-muted-foreground')} aria-hidden="true">{a.icono}</span>}
            <span className="truncate">{a.etiqueta}</span>
        </button>
    );

    return (
        <>
            <button
                ref={boton}
                type="button"
                onClick={() => (abierto ? cerrar() : setAbierto(true))}
                className={cn('btn btn-ghost btn-icon btn-sm btn-icon-inline', className)}
                aria-label={etiqueta}
                aria-haspopup="menu"
                aria-expanded={abierto}
            >
                <MoreHorizontal aria-hidden="true" />
            </button>
            {abierto && typeof document !== 'undefined' && createPortal(
                <div
                    ref={menu}
                    role="menu"
                    aria-label={etiqueta}
                    style={{ position: 'fixed', top: posicion?.top ?? -9999, left: posicion?.left ?? -9999, width: ANCHO }}
                    className="z-[80] rounded-xl border border-border bg-popover p-1 shadow-xl"
                >
                    {visibles.map(item)}
                    {peligrosas.length > 0 && visibles.length > 0 && <div className="my-1 h-px bg-border" role="separator" />}
                    {peligrosas.map(item)}
                </div>,
                document.body
            )}
        </>
    );
}

export default MenuAcciones;
