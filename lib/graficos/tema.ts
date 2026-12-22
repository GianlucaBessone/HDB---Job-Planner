/**
 * Tema único de los gráficos (DESIGN_SYSTEM §2.14): paleta de series, ejes tenues, sin
 * degradados ni animación de entrada, claro y oscuro. Se registra una sola vez en ECharts
 * con los nombres `sgi-claro` y `sgi-oscuro`; `useTemaGraficos()` devuelve el que corresponde.
 */
import * as echarts from 'echarts';

/** Series en este orden: marca, éxito, atención, peligro, acento, neutro, y tonos de apoyo. */
export const PALETA_SERIES = ['#2F74DA', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#5A6372', '#0EA5C6', '#D9488F'];

/** Colores con significado de estado, para series que representan cumplimiento. */
export const COLOR_ESTADO = {
    cumple: '#10B981',
    riesgo: '#F59E0B',
    no_cumple: '#EF4444',
    sin_datos: '#A3ABB8',
    pendiente: '#2F74DA',
} as const;

const FUENTE = '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif';

interface Tonos {
    texto: string;
    textoSecundario: string;
    eje: string;
    grilla: string;
    fondoTooltip: string;
    bordeTooltip: string;
}

// Mismos valores que los tokens de app/globals.css (:root y .dark).
const CLARO: Tonos = {
    texto: '#161B24', // neutral-900
    textoSecundario: '#5A6372', // neutral-500
    eje: '#E1E4E9', // neutral-200
    grilla: '#EEF0F3', // neutral-100
    fondoTooltip: '#FFFFFF',
    bordeTooltip: '#E1E4E9',
};
const OSCURO: Tonos = {
    texto: '#E8EBEF', // neutral-100 (oscuro)
    textoSecundario: '#9BA3AF', // neutral-400 (oscuro)
    eje: '#424A58', // neutral-600 (oscuro)
    grilla: '#2E3541', // neutral-700 (oscuro)
    fondoTooltip: '#222832', // popover (oscuro)
    bordeTooltip: '#2E3541',
};

function eje(t: Tonos) {
    return {
        axisLine: { show: true, lineStyle: { color: t.eje } },
        axisTick: { show: false },
        axisLabel: { color: t.textoSecundario, fontSize: 11, fontFamily: FUENTE },
        splitLine: { show: true, lineStyle: { color: t.grilla, type: 'solid' } },
        splitArea: { show: false },
        nameTextStyle: { color: t.textoSecundario, fontSize: 11 },
    };
}

export function construirTema(t: Tonos) {
    const ejeCategorias = { ...eje(t), splitLine: { show: false } };
    const ejeValores = { ...eje(t), axisLine: { show: false } };
    return {
        color: PALETA_SERIES,
        backgroundColor: 'transparent',
        animation: false,
        textStyle: { fontFamily: FUENTE, color: t.texto },
        title: {
            left: 0,
            textStyle: { fontSize: 13, fontWeight: 600, color: t.texto },
            subtextStyle: { fontSize: 11, color: t.textoSecundario },
        },
        legend: {
            icon: 'roundRect',
            itemWidth: 10,
            itemHeight: 10,
            itemGap: 14,
            textStyle: { color: t.textoSecundario, fontSize: 12 },
            pageTextStyle: { color: t.textoSecundario },
        },
        tooltip: {
            backgroundColor: t.fondoTooltip,
            borderColor: t.bordeTooltip,
            borderWidth: 1,
            padding: [6, 10],
            textStyle: { color: t.texto, fontSize: 12, fontFamily: FUENTE },
            extraCssText: 'border-radius:8px;box-shadow:0 4px 12px rgba(16,24,40,.12);',
            axisPointer: { lineStyle: { color: t.eje }, crossStyle: { color: t.eje }, shadowStyle: { color: 'rgba(128,128,128,0.08)' } },
        },
        grid: { left: 8, right: 12, top: 28, bottom: 8, containLabel: true },
        categoryAxis: ejeCategorias,
        timeAxis: ejeCategorias,
        valueAxis: ejeValores,
        logAxis: ejeValores,
        line: { symbol: 'circle', symbolSize: 5, showSymbol: false, smooth: false, lineStyle: { width: 2 } },
        // Etiquetas de valor con el color de texto del tema y sin contorno (ECharts le pone uno claro en modo oscuro).
        bar: { barMaxWidth: 28, itemStyle: { borderRadius: [3, 3, 0, 0] }, label: { color: t.texto, textBorderWidth: 0 } },
        pie: { itemStyle: { borderColor: t.fondoTooltip, borderWidth: 1 }, label: { color: t.textoSecundario, fontSize: 11 } },
        gauge: { axisLine: { lineStyle: { color: [[1, t.grilla]] } } },
        markLine: { symbol: 'none', lineStyle: { color: t.textoSecundario, type: 'dashed', width: 1 }, label: { position: 'insideEndTop', color: t.textoSecundario, fontSize: 11 } },
        dataZoom: { textStyle: { color: t.textoSecundario }, borderColor: t.eje },
    };
}

export const TEMA_CLARO = 'sgi-claro';
export const TEMA_OSCURO = 'sgi-oscuro';

let registrado = false;

/** Registra los dos temas en ECharts. Es idempotente; los componentes lo llaman al cargarse. */
export function registrarTemasGraficos() {
    if (registrado) return;
    echarts.registerTheme(TEMA_CLARO, construirTema(CLARO));
    echarts.registerTheme(TEMA_OSCURO, construirTema(OSCURO));
    registrado = true;
}

/** Formato de números para ejes y tooltips: 1.234,5 · 12,3 mil · 1,2 M. */
export function formatoEje(valor: number): string {
    const abs = Math.abs(valor);
    if (abs >= 1_000_000) return `${(valor / 1_000_000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
    if (abs >= 10_000) return `${(valor / 1_000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} mil`;
    return valor.toLocaleString('es-AR', { maximumFractionDigits: 2 });
}
