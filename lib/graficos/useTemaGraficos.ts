'use client';

import { useModoOscuro } from '@/lib/useModoOscuro';
import { registrarTemasGraficos, TEMA_CLARO, TEMA_OSCURO } from './tema';

/** Nombre del tema de ECharts según el modo de la aplicación; cambia en vivo al alternar el tema. */
export function useTemaGraficos(): string {
    registrarTemasGraficos();
    return useModoOscuro() ? TEMA_OSCURO : TEMA_CLARO;
}
