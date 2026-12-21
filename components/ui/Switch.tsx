'use client';

import React, { useId } from 'react';
import { cn } from '@/lib/cn';

interface SwitchProps {
    checked: boolean;
    onChange: (valor: boolean) => void;
    /** Texto visible a la derecha; también es el nombre accesible. */
    label: React.ReactNode;
    /** Aclaración debajo de la etiqueta. */
    hint?: React.ReactNode;
    disabled?: boolean;
    className?: string;
}

/** Interruptor encendido/apagado para un ajuste que se aplica al guardar (no para acciones inmediatas). */
export function Switch({ checked, onChange, label, hint, disabled, className }: SwitchProps) {
    const id = useId();
    return (
        <div className={cn('flex items-start gap-2.5', className)}>
            <button
                id={id}
                type="button"
                role="switch"
                aria-checked={checked}
                aria-describedby={hint ? `${id}-hint` : undefined}
                disabled={disabled}
                onClick={() => onChange(!checked)}
                className={cn(
                    'relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    checked ? 'bg-brand-600' : 'bg-neutral-300 dark:bg-neutral-600'
                )}
            >
                <span className={cn('inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform', checked ? 'translate-x-4' : 'translate-x-0.5')} />
            </button>
            <div className="min-w-0">
                <label htmlFor={id} className={cn('text-[13px] font-medium text-foreground', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
                    {label}
                </label>
                {hint && <p id={`${id}-hint`} className="text-[12px] text-muted-foreground">{hint}</p>}
            </div>
        </div>
    );
}
