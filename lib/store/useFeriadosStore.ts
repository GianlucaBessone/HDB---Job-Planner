import { create } from 'zustand';
import { fijarFeriados, type Feriado } from '@/lib/feriados';

/**
 * Feriados en el navegador. Los carga el layout al entrar y quedan en caché para usarlos sin conexión. Los cálculos
 * de lib/feriados.ts ya los tienen en cuenta; una pantalla que los usa llama a `useFeriados()` para volver a
 * dibujarse cuando llegan.
 */
interface FeriadosState {
    feriados: Feriado[];
    cargar: () => Promise<void>;
}

const CACHE = 'feriados';

export const useFeriadosStore = create<FeriadosState>((set, get) => ({
    feriados: [],
    cargar: async () => {
        const aplicar = (feriados: Feriado[]) => {
            fijarFeriados(feriados);
            set({ feriados });
        };
        if (get().feriados.length === 0) {
            try {
                const guardados = JSON.parse(localStorage.getItem(CACHE) || '[]');
                if (Array.isArray(guardados) && guardados.length) aplicar(guardados);
            } catch { /* sin caché */ }
        }
        try {
            const res = await fetch('/api/feriados');
            const data = res.ok ? await res.json() : null;
            if (Array.isArray(data?.feriados) && data.feriados.length) {
                aplicar(data.feriados);
                try { localStorage.setItem(CACHE, JSON.stringify(data.feriados)); } catch { /* noop */ }
            }
        } catch { /* sin conexión: quedan los de la caché */ }
    },
}));

export const useFeriados = () => useFeriadosStore((s) => s.feriados);
