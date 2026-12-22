'use client';

import React from 'react';
import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/cn';

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

/**
 * "Actualizado 10:42 · Actualizar": cuándo se calcularon los datos de un tablero y cómo pedirlos de nuevo
 * (en lugar de refrescar en silencio cada tanto).
 */
export function Actualizado({ actualizado, actualizando, onActualizar, className }: { actualizado: string | null; actualizando: boolean; onActualizar: () => void; className?: string }) {
    return (
        <span className={cn('flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap', className)}>
            {actualizado && <span>Actualizado {hora(actualizado)}</span>}
            <button type="button" onClick={onActualizar} disabled={actualizando} className="btn btn-ghost btn-sm" aria-label="Actualizar los datos">
                <RefreshCw className={cn('w-3.5 h-3.5', actualizando && 'animate-spin')} aria-hidden="true" />
                Actualizar
            </button>
        </span>
    );
}
