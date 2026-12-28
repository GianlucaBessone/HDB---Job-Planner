import { STATUS_CONFIG } from '@/lib/projectTypes';
import type { Referencia } from '@/lib/costos/panel';

export const estadoLabel = (estado: string) => STATUS_CONFIG[estado as keyof typeof STATUS_CONFIG]?.label ?? estado;

export const REFERENCIA_LABEL: Record<Referencia['tipo'], string> = { final: 'Final', a_la_fecha: 'A la fecha', proyectado: 'Proyectado' };

/** Importes grandes en pocos caracteres: $ 12,4 M. */
export const importeCorto = (n: number) => {
    const m = Math.abs(n);
    const texto = m >= 1_000_000 ? `${(m / 1_000_000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : Math.round(m).toLocaleString('es-AR');
    return `${n < 0 ? '-' : ''}$ ${texto}`;
};
