/**
 * Períodos rápidos del Tablero general ("Últimos 6 meses", "Mes anterior"…), como rango de fechas YYYY-MM-DD.
 * "Hasta" vacío = hasta hoy. Lógica pura: recibe hoy.
 */
import { finDeMes } from './agregacion';

export const PERIODOS_TABLERO = [
    { id: 'todo', etiqueta: 'Todo el período' },
    { id: 'mes', etiqueta: 'Este mes' },
    { id: 'mes_anterior', etiqueta: 'Mes anterior' },
    { id: '3m', etiqueta: 'Últimos 3 meses' },
    { id: '6m', etiqueta: 'Últimos 6 meses' },
    { id: '12m', etiqueta: 'Últimos 12 meses' },
    { id: 'anio', etiqueta: 'Este año' },
    { id: 'personalizado', etiqueta: 'Personalizado' },
] as const;

export type PeriodoTablero = (typeof PERIODOS_TABLERO)[number]['id'];

/** Primer día del mes que está `atras` meses antes del de `hoy`. */
function inicioDeMes(hoy: string, atras: number): string {
    const [a, m] = hoy.split('-').map(Number);
    const d = new Date(Date.UTC(a, m - 1 - atras, 1));
    return d.toISOString().slice(0, 10);
}

export function rangoDePeriodo(periodo: PeriodoTablero, hoy: string): { desde: string; hasta: string } | null {
    switch (periodo) {
        case 'todo': return { desde: '', hasta: '' };
        case 'mes': return { desde: inicioDeMes(hoy, 0), hasta: '' };
        case 'mes_anterior': {
            const desde = inicioDeMes(hoy, 1);
            return { desde, hasta: finDeMes(desde) };
        }
        case '3m': return { desde: inicioDeMes(hoy, 2), hasta: '' };
        case '6m': return { desde: inicioDeMes(hoy, 5), hasta: '' };
        case '12m': return { desde: inicioDeMes(hoy, 11), hasta: '' };
        case 'anio': return { desde: `${hoy.slice(0, 4)}-01-01`, hasta: '' };
        default: return null;
    }
}

/** Qué período rápido corresponde a un rango (o "personalizado"). */
export function periodoDeRango(desde: string, hasta: string, hoy: string): PeriodoTablero {
    for (const p of PERIODOS_TABLERO) {
        const r = rangoDePeriodo(p.id, hoy);
        if (r && r.desde === desde && r.hasta === hasta) return p.id;
    }
    return 'personalizado';
}

/** El rango de un mes "2026-11" (al tocar un mes en un gráfico). */
export function rangoDeMes(mes: string): { desde: string; hasta: string } {
    return { desde: `${mes.slice(0, 7)}-01`, hasta: finDeMes(mes) };
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2026-11" → "nov 2026". */
export function etiquetaMes(mes: string): string {
    const [a, m] = mes.split('-').map(Number);
    return m >= 1 && m <= 12 ? `${MESES[m - 1]} ${a}` : mes;
}

const corta = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}`;

/** Texto del rango elegido: "nov 2026", "desde 01/06/26", "01/06/26 – 15/07/26". */
export function textoRango(desde: string, hasta: string): string {
    if (desde && hasta && desde.endsWith('-01') && hasta === finDeMes(desde)) return etiquetaMes(desde);
    if (desde && hasta) return `${corta(desde)} – ${corta(hasta)}`;
    if (desde) return `desde ${corta(desde)}`;
    if (hasta) return `hasta ${corta(hasta)}`;
    return 'todo el período';
}
