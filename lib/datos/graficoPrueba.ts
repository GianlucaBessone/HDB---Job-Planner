/**
 * Ver el resultado de probar un dataset como gráfico (pestaña "Gráfico" del editor). Reemplaza a la sección Gráficos
 * que se quitó en la fase 12: no se guarda nada, solo dibuja las filas de la prueba con el tema del sistema.
 * Lógica pura: corre en el navegador y se prueba sin base.
 */
import { PALETA_SERIES, formatoEje } from '@/lib/graficos/tema';

export type TipoGraficoPrueba = 'barras' | 'barras_h' | 'lineas' | 'torta';

export const TIPOS_GRAFICO_PRUEBA: { id: TipoGraficoPrueba; etiqueta: string }[] = [
    { id: 'barras', etiqueta: 'Barras' },
    { id: 'barras_h', etiqueta: 'Barras horizontales' },
    { id: 'lineas', etiqueta: 'Líneas' },
    { id: 'torta', etiqueta: 'Torta' },
];

/** Como mucho, series a la vez (más se vuelve ilegible) y porciones de una torta antes de agrupar en "Otros". */
export const MAXIMO_SERIES = 4;
export const MAXIMO_PORCIONES = 8;

export interface ConfigGraficoPrueba {
    tipo: TipoGraficoPrueba;
    /** Columna de las categorías (eje X, o porciones de la torta). */
    x: string;
    /** Columnas numéricas a dibujar. La torta usa solo la primera. */
    series: string[];
}

type Fila = Record<string, unknown>;
type Columna = { nombre: string; tipo: string };

function aNumero(v: unknown): number | null {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

/** Columnas que se pueden sumar: de tipo número, o cuyos valores no vacíos son todos números (p. ej. `numeric` como texto). */
export function columnasNumericas(schema: readonly Columna[], datos: readonly Fila[]): string[] {
    return schema
        .filter(c => {
            if (c.tipo === 'number') return true;
            const valores = datos.map(f => f[c.nombre]).filter(v => v !== null && v !== undefined && v !== '');
            return valores.length > 0 && valores.every(v => aNumero(v) !== null);
        })
        .map(c => c.nombre);
}

/** Primera elección razonable: categorías en la primera columna no numérica, y la primera numérica como serie. */
export function configInicial(schema: readonly Columna[], datos: readonly Fila[]): ConfigGraficoPrueba | null {
    const numericas = columnasNumericas(schema, datos);
    if (numericas.length === 0 || schema.length === 0) return null;
    const x = schema.find(c => !numericas.includes(c.nombre))?.nombre ?? schema[0].nombre;
    const serie = numericas.find(n => n !== x);
    if (!serie) return null;
    return { tipo: 'barras', x, series: [serie] };
}

function etiqueta(v: unknown): string {
    if (v === null || v === undefined || v === '') return '(vacío)';
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z?$/.test(v)) return v.slice(0, 10);
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

const formato = (v: number) => v.toLocaleString('es-AR', { maximumFractionDigits: 2 });

/** Opción de ECharts para `PanelGrafico` (el tema pone tipografía, ejes y tooltips). Null si no hay qué dibujar. */
export function opcionGraficoPrueba(datos: readonly Fila[], c: ConfigGraficoPrueba): Record<string, unknown> | null {
    const series = c.series.slice(0, MAXIMO_SERIES);
    if (datos.length === 0 || series.length === 0) return null;
    const categorias = datos.map(f => etiqueta(f[c.x]));
    const valores = (s: string) => datos.map(f => aNumero(f[s]));

    if (c.tipo === 'torta') {
        const porciones = datos
            .map((f, i) => ({ name: categorias[i], value: aNumero(f[series[0]]) ?? 0 }))
            .filter(p => p.value > 0)
            .sort((a, b) => b.value - a.value);
        if (porciones.length === 0) return null;
        const visibles = porciones.slice(0, MAXIMO_PORCIONES);
        const resto = porciones.slice(MAXIMO_PORCIONES).reduce((t, p) => t + p.value, 0);
        if (resto > 0) visibles.push({ name: 'Otros', value: resto });
        return {
            color: PALETA_SERIES,
            tooltip: { trigger: 'item', valueFormatter: formato },
            legend: { type: 'scroll', orient: 'vertical', right: 0, top: 'middle', itemWidth: 10, itemHeight: 10 },
            series: [{ type: 'pie', name: series[0], radius: ['45%', '70%'], center: ['40%', '50%'], label: { show: false }, data: visibles }],
        };
    }

    const horizontal = c.tipo === 'barras_h';
    const ejeCategorias = { type: 'category', data: horizontal ? [...categorias].reverse() : categorias, axisLabel: { hideOverlap: true } };
    const ejeValores = { type: 'value', axisLabel: { formatter: formatoEje } };
    return {
        color: PALETA_SERIES,
        grid: { left: 8, right: 16, top: series.length > 1 ? 28 : 12, bottom: 8, containLabel: true },
        legend: series.length > 1 ? { top: 0, left: 0, itemWidth: 12, itemHeight: 8 } : undefined,
        tooltip: { trigger: 'axis', valueFormatter: (v: number | null) => (v === null || v === undefined ? '—' : formato(v)) },
        xAxis: horizontal ? ejeValores : ejeCategorias,
        yAxis: horizontal ? ejeCategorias : ejeValores,
        series: series.map(s => ({
            type: c.tipo === 'lineas' ? 'line' : 'bar',
            name: s,
            data: horizontal ? valores(s).reverse() : valores(s),
            connectNulls: false,
            ...(c.tipo === 'lineas' ? { showSymbol: datos.length <= 31 } : {}),
        })),
    };
}
