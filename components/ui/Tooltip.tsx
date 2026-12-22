import React from 'react';
import { cn } from '@/lib/cn';

/**
 * Ayuda breve sobre un control. Aparece con hover y con foco de teclado.
 * Solo para información complementaria: nada que sea imprescindible para
 * completar una tarea puede vivir únicamente en un tooltip.
 */
export function Tooltip({
    content,
    side = 'top',
    children,
    className,
}: {
    content: React.ReactNode;
    side?: 'top' | 'bottom';
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <span className={cn('relative inline-flex group/tip', className)}>
            {children}
            <span
                role="tooltip"
                className={cn(
                    'pointer-events-none absolute left-1/2 -translate-x-1/2 z-[300] w-max max-w-[240px] px-2.5 py-1.5 rounded-md',
                    'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs leading-snug shadow-lg',
                    // Oculto con display (no con opacidad): un globo invisible igual ensanchaba la página en pantallas chicas.
                    'hidden group-hover/tip:block group-focus-within/tip:block',
                    side === 'top' ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]'
                )}
            >
                {content}
            </span>
        </span>
    );
}
