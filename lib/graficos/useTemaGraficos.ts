'use client';

import { useEffect, useState } from 'react';
import { registrarTemasGraficos, TEMA_CLARO, TEMA_OSCURO } from './tema';

/**
 * Nombre del tema de ECharts según el modo de la aplicación. Sigue la clase `.dark` del
 * documento (la pone next-themes), así cambia en vivo al alternar el tema.
 */
export function useTemaGraficos(): string {
    registrarTemasGraficos();
    const [oscuro, setOscuro] = useState(false);
    useEffect(() => {
        const raiz = document.documentElement;
        const leer = () => setOscuro(raiz.classList.contains('dark'));
        leer();
        const observador = new MutationObserver(leer);
        observador.observe(raiz, { attributes: true, attributeFilter: ['class'] });
        return () => observador.disconnect();
    }, []);
    return oscuro ? TEMA_OSCURO : TEMA_CLARO;
}
