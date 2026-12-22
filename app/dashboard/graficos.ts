/**
 * Opciones de ECharts del Tablero general. El tema del sistema pone tipografía, ejes, grilla y tooltips
 * (`PanelGrafico`); acá solo va el tipo de gráfico, los datos y los colores con significado.
 */
import { COLOR_ESTADO, PALETA_SERIES, formatoEje } from '@/lib/graficos/tema';

export const COLOR_SERIE = PALETA_SERIES[0];
export const COLOR_NEUTRO = '#A3ABB8';

const num = (v: number, decimales = 0) => v.toLocaleString('es-AR', { maximumFractionDigits: decimales, minimumFractionDigits: 0 });

export interface Barra {
    /** Lo que se muestra en el eje (código o nombre corto). */
    etiqueta: string;
    valor: number;
    /** Texto del tooltip (nombre completo); por defecto, la etiqueta. */
    detalle?: string;
    color?: string;
    /** Lo que recibe el clic (id de proyecto, estado…). */
    clave?: string;
}

/**
 * Barras horizontales ordenadas como vienen (la primera arriba). `referencia` dibuja una línea vertical
 * (p. ej. TPI = 1). El clic devuelve `data.clave` en `params.data.clave`.
 */
export function opcionBarrasHorizontales(barras: Barra[], o: { sufijo?: string; decimales?: number; referencia?: { valor: number; texto: string } } = {}) {
    const sufijo = o.sufijo ?? '';
    const decimales = o.decimales ?? 0;
    const ordenadas = [...barras].reverse(); // ECharts dibuja la categoría 0 abajo
    return {
        grid: { left: 8, right: 48, top: o.referencia ? 20 : 8, bottom: 8, containLabel: true },
        tooltip: {
            trigger: 'item',
            formatter: (p: { data: { detalle?: string; value: number }; name: string }) => `${p.data.detalle ?? p.name}<br/><b>${num(p.data.value, decimales)}${sufijo}</b>`,
        },
        xAxis: { type: 'value', axisLabel: { formatter: (v: number) => formatoEje(v) }, splitLine: { show: true } },
        yAxis: { type: 'category', data: ordenadas.map(b => b.etiqueta), axisLabel: { width: 110, overflow: 'truncate' }, splitLine: { show: false } },
        series: [
            {
                type: 'bar',
                barMaxWidth: 14,
                data: ordenadas.map(b => ({ value: b.valor, detalle: b.detalle, clave: b.clave, itemStyle: { color: b.color ?? COLOR_SERIE, borderRadius: 2 } })),
                label: { show: true, position: 'right', fontSize: 11, formatter: (p: { value: number }) => `${num(p.value, decimales)}${sufijo}` },
                cursor: 'pointer',
                ...(o.referencia
                    ? {
                          markLine: {
                              symbol: 'none',
                              silent: true,
                              data: [{ xAxis: o.referencia.valor }],
                              lineStyle: { color: COLOR_NEUTRO, type: 'dashed', width: 1 },
                              label: { formatter: o.referencia.texto, position: 'end', fontSize: 10 },
                          },
                      }
                    : {}),
            },
        ],
    };
}

/** Línea por mes. `banda` sombrea un rango aceptable (p. ej. TPI 0,95–1,05). */
export function opcionTendencia(puntos: { etiqueta: string; clave: string; valor: number }[], o: { sufijo?: string; decimales?: number; banda?: [number, number]; color?: string; nombre?: string } = {}) {
    const sufijo = o.sufijo ?? '';
    const decimales = o.decimales ?? 0;
    return {
        // A la derecha, lugar para la etiqueta del último mes (el eje no deja margen en las puntas).
        grid: { left: 8, right: 28, top: 16, bottom: 8, containLabel: true },
        tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${num(v, decimales)}${sufijo}` },
        xAxis: { type: 'category', data: puntos.map(p => p.etiqueta), boundaryGap: false },
        yAxis: { type: 'value', scale: !!o.banda, axisLabel: { formatter: (v: number) => formatoEje(v) } },
        series: [
            {
                type: 'line',
                name: o.nombre ?? '',
                data: puntos.map(p => ({ value: p.valor, clave: p.clave })),
                symbolSize: 6,
                lineStyle: { width: 2, color: o.color ?? COLOR_SERIE },
                itemStyle: { color: o.color ?? COLOR_SERIE },
                cursor: 'pointer',
                ...(o.banda
                    ? {
                          markArea: {
                              silent: true,
                              itemStyle: { color: 'rgba(16, 185, 129, 0.08)' },
                              data: [[{ yAxis: o.banda[0] }, { yAxis: o.banda[1] }]],
                          },
                      }
                    : {}),
            },
        ],
    };
}

/** Varias líneas por mes (mismo eje). `referencia` dibuja una línea horizontal (p. ej. el objetivo). */
export function opcionLineas(etiquetas: string[], series: { nombre: string; valores: (number | null)[]; color?: string }[], o: { sufijo?: string; decimales?: number; referencia?: { valor: number; texto: string }; min?: number; max?: number } = {}) {
    const sufijo = o.sufijo ?? '';
    const decimales = o.decimales ?? 1;
    return {
        grid: { left: 8, right: 28, top: 28, bottom: 8, containLabel: true },
        legend: { top: 0, left: 0, itemWidth: 12, itemHeight: 8 },
        tooltip: { trigger: 'axis', valueFormatter: (v: number | null) => (v === null || v === undefined ? '—' : `${num(v, decimales)}${sufijo}`) },
        xAxis: { type: 'category', data: etiquetas, boundaryGap: false },
        yAxis: { type: 'value', min: o.min, max: o.max, axisLabel: { formatter: (v: number) => formatoEje(v) } },
        series: series.map((s, i) => ({
            type: 'line',
            name: s.nombre,
            data: s.valores,
            symbolSize: 5,
            connectNulls: true,
            lineStyle: { width: 2, color: s.color ?? PALETA_SERIES[i % PALETA_SERIES.length] },
            itemStyle: { color: s.color ?? PALETA_SERIES[i % PALETA_SERIES.length] },
            ...(i === 0 && o.referencia
                ? {
                      markLine: {
                          symbol: 'none',
                          silent: true,
                          data: [{ yAxis: o.referencia.valor }],
                          lineStyle: { color: COLOR_ESTADO.cumple, type: 'dashed', width: 1 },
                          label: { formatter: o.referencia.texto, position: 'insideEndTop', fontSize: 10 },
                      },
                  }
                : {}),
        })),
    };
}

/** Columnas apiladas por mes (p. ej. facturación: materiales + mano de obra). */
export function opcionApiladas(etiquetas: string[], series: { nombre: string; valores: number[]; color?: string }[], o: { formato?: (v: number) => string } = {}) {
    const formato = o.formato ?? ((v: number) => num(v));
    return {
        grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
        legend: { top: 0, left: 0, itemWidth: 12, itemHeight: 8 },
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => formato(v) },
        xAxis: { type: 'category', data: etiquetas },
        yAxis: { type: 'value', axisLabel: { formatter: (v: number) => formatoEje(v) } },
        series: series.map((s, i) => ({
            type: 'bar',
            name: s.nombre,
            stack: 'total',
            barMaxWidth: 28,
            data: s.valores,
            itemStyle: { color: s.color ?? PALETA_SERIES[i % PALETA_SERIES.length] },
        })),
    };
}

/** Color de la clasificación de un proyecto por su TPI. */
export const COLOR_CLASIFICACION = {
    eficiente: COLOR_ESTADO.cumple,
    exacto: COLOR_SERIE,
    desvio: COLOR_ESTADO.no_cumple,
} as const;

export const ETIQUETA_CLASIFICACION = {
    eficiente: 'Eficiente',
    exacto: 'Exacto',
    desvio: 'Con desvío',
} as const;
