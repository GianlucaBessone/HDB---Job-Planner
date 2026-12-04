'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { coincideBusqueda } from '@/lib/busqueda';

interface ListaBuscableProps<T> {
    items: T[];
    getId: (item: T) => string;
    /** Texto en el que se busca (nombre, puesto, DNI…). */
    getTexto: (item: T) => string;
    /** Ítems que no se pueden marcar: se ven, pero las flechas los saltean. */
    isDisabled?: (item: T) => boolean;
    /** Enter sobre el resaltado. */
    onToggle: (item: T) => void;
    /** El ítem tal cual se mostraba (checkbox, chips…). */
    renderItem: (item: T) => React.ReactNode;
    placeholder?: string;
    emptyMessage?: string;
    /** Clases del contenedor con scroll. */
    listClassName?: string;
    className?: string;
    'aria-label'?: string;
}

/**
 * Lista de personas (u otros) con buscador: filtra mientras se escribe, sin tildes y por palabras sueltas, y se recorre
 * con las flechas; Enter marca o desmarca el resaltado.
 */
export default function ListaBuscable<T>({
    items,
    getId,
    getTexto,
    isDisabled,
    onToggle,
    renderItem,
    placeholder = 'Buscar persona…',
    emptyMessage = 'Nadie coincide con la búsqueda',
    listClassName,
    className,
    'aria-label': ariaLabel,
}: ListaBuscableProps<T>) {
    const [q, setQ] = useState('');
    const [resaltado, setResaltado] = useState(-1);
    const listRef = useRef<HTMLDivElement>(null);

    const filtrados = useMemo(() => {
        if (!q.trim()) return items;
        return items.filter((it) => coincideBusqueda(getTexto(it), q));
    }, [items, q, getTexto]);

    useEffect(() => {
        setResaltado(q.trim() ? filtrados.findIndex((it) => !isDisabled?.(it)) : -1);
        // Solo al cambiar la búsqueda
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q]);

    useEffect(() => {
        if (resaltado < 0) return;
        listRef.current?.querySelector(`[data-idx="${resaltado}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [resaltado]);

    const mover = (dir: 1 | -1) => {
        const n = filtrados.length;
        if (n === 0) return;
        let i = resaltado;
        for (let paso = 0; paso < n; paso++) {
            i = i < 0 ? (dir === 1 ? 0 : n - 1) : (i + dir + n) % n;
            if (!isDisabled?.(filtrados[i])) {
                setResaltado(i);
                return;
            }
        }
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            mover(1);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            mover(-1);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const it = filtrados[resaltado];
            if (it && !isDisabled?.(it)) onToggle(it);
        } else if (e.key === 'Escape' && q) {
            e.preventDefault();
            e.stopPropagation();
            setQ('');
        }
    };

    return (
        <div className={cn('space-y-2', className)}>
            <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                <input
                    type="text"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder={placeholder}
                    aria-label={ariaLabel || placeholder}
                    className="input h-9 pl-9"
                />
            </div>
            <div ref={listRef} className={listClassName} role="listbox" aria-multiselectable="true">
                {filtrados.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-muted-foreground">{emptyMessage}</p>
                ) : (
                    filtrados.map((it, idx) => (
                        <div
                            key={getId(it)}
                            data-idx={idx}
                            onMouseEnter={() => !isDisabled?.(it) && setResaltado(idx)}
                            className={cn('rounded-xl', idx === resaltado && 'ring-2 ring-primary/40')}
                        >
                            {renderItem(it)}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
