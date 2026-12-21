'use client';

import { useEffect, useState } from 'react';

/**
 * Si la aplicación está en modo oscuro. Sigue la clase `.dark` del documento (la pone next-themes), así cambia en
 * vivo al alternar el tema.
 */
export function useModoOscuro(): boolean {
    const [oscuro, setOscuro] = useState(false);
    useEffect(() => {
        const raiz = document.documentElement;
        const leer = () => setOscuro(raiz.classList.contains('dark'));
        leer();
        const observador = new MutationObserver(leer);
        observador.observe(raiz, { attributes: true, attributeFilter: ['class'] });
        return () => observador.disconnect();
    }, []);
    return oscuro;
}
