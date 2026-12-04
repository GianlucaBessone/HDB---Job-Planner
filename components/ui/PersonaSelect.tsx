'use client';

import { useId, useMemo } from 'react';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import { Field } from '@/components/ui/Input';

/** Lo mínimo de una persona para el selector. */
export interface PersonaOpcion {
    id: string;
    nombreCompleto: string;
    posicion?: string | null;
    role?: string | null;
    dni?: string | null;
}

/**
 * Selector de una persona con búsqueda: filtra mientras se escribe (sin tildes, por palabras), se recorre con las
 * flechas y se elige con Enter. Reemplaza a los `<select>` de personas, que con mucha gente no sirven.
 *
 *     <PersonaSelect label="Responsable" personas={operadores} value={id} onChange={setId} />
 *
 * `opcionesExtra` van primero (p. ej., "Yo" o "Todos"). Con `detalle` se muestra un segundo renglón por persona.
 */
export default function PersonaSelect({
    personas,
    value,
    onChange,
    label,
    hint,
    error,
    required,
    placeholder = 'Elegí una persona…',
    searchPlaceholder = 'Buscar persona…',
    emptyMessage = 'Nadie coincide con la búsqueda',
    opcionesExtra,
    detalle,
    ordenar = true,
    disabled,
    allowClear = true,
    className,
    size = 'lg',
    id,
    'aria-label': ariaLabel,
}: {
    personas: PersonaOpcion[] | null | undefined;
    value: string;
    onChange: (id: string) => void;
    label?: string;
    hint?: string;
    error?: string;
    required?: boolean;
    placeholder?: string;
    searchPlaceholder?: string;
    emptyMessage?: string;
    opcionesExtra?: SearchableOption[];
    detalle?: (p: PersonaOpcion) => string | null | undefined;
    /** Ordena por nombre (por defecto). */
    ordenar?: boolean;
    disabled?: boolean;
    allowClear?: boolean;
    className?: string;
    size?: 'sm' | 'md' | 'lg';
    id?: string;
    'aria-label'?: string;
}) {
    const autoId = useId();
    const triggerId = id || autoId;

    const opciones = useMemo<SearchableOption[]>(() => {
        const lista = [...(personas || [])];
        if (ordenar) lista.sort((a, b) => (a.nombreCompleto || '').localeCompare(b.nombreCompleto || '', 'es'));
        return [
            ...(opcionesExtra || []),
            ...lista.map((p) => ({ id: p.id, nombre: p.nombreCompleto, extra: detalle?.(p) || null })),
        ];
    }, [personas, opcionesExtra, detalle, ordenar]);

    const selector = (
        <SearchableSelect
            id={triggerId}
            aria-label={label ? undefined : ariaLabel}
            options={opciones}
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            searchPlaceholder={searchPlaceholder}
            emptyMessage={emptyMessage}
            disabled={disabled}
            allowClear={allowClear && !required}
            size={size}
            className={`text-sm ${className || ''}`}
        />
    );

    if (!label) return selector;
    return (
        <Field label={label} hint={hint} error={error} required={required} htmlFor={triggerId}>
            {selector}
        </Field>
    );
}
