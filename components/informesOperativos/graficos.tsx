'use client';

import { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';

/** Paleta del sistema de diseño (docs/DESIGN_SYSTEM.md §2.14). */
export const COLOR = {
    marca: '#2F74DA',
    exito: '#10B981',
    atencion: '#F59E0B',
    peligro: '#EF4444',
    acento: '#8B5CF6',
    neutro: '#5A6372',
    sinDato: '#C4C9D1',
    eje: '#E1E4E9',
    grilla: '#EEF0F3',
};

const TOOLTIP = {
    backgroundColor: 'rgba(22, 27, 36, 0.96)',
    borderColor: 'rgba(255,255,255,0.1)',
    textStyle: { color: '#f6f7f9', fontSize: 12 },
};
const EJE = { axisLine: { lineStyle: { color: COLOR.eje } }, axisTick: { show: false }, axisLabel: { color: COLOR.neutro, fontSize: 11 } };
const GRILLA = { left: 8, right: 16, top: 28, bottom: 8, containLabel: true };

const fmt = (v: number, sufijo: string) => `${Math.round(v * 10) / 10}${sufijo}`;

/**
 * Evolución de un indicador en la serie de períodos: barras, la última resaltada. Si `porcentaje`, los valores son
 * fracciones (0–1). Los null se dibujan como "sin datos" (gris). Clic en una barra → `onSelect(indice)`.
 */
export function SerieChart({
    etiquetas,
    valores,
    sufijo = '',
    porcentaje = false,
    color = COLOR.marca,
    height = 220,
    onSelect,
}: {
    etiquetas: string[];
    valores: (number | null)[];
    sufijo?: string;
    porcentaje?: boolean;
    color?: string;
    height?: number;
    onSelect?: (indice: number) => void;
}) {
    const option = useMemo(
        () => ({
            grid: GRILLA,
            tooltip: {
                ...TOOLTIP,
                trigger: 'axis',
                axisPointer: { type: 'shadow' },
                formatter: (ps: { dataIndex: number; name: string }[]) => {
                    const i = ps[0]?.dataIndex ?? 0;
                    const v = valores[i];
                    const txt = v === null ? 'Sin datos suficientes' : porcentaje ? `${Math.round(v * 100)} %` : fmt(v, sufijo);
                    return `${etiquetas[i]}<br/><b>${txt}</b>${onSelect ? '<br/><span style="opacity:.7">Clic para ver el período</span>' : ''}`;
                },
            },
            xAxis: { type: 'category', data: etiquetas.map((e) => e.split(' · ')[0]), ...EJE },
            yAxis: {
                type: 'value',
                ...EJE,
                axisLine: { show: false },
                splitLine: { lineStyle: { color: COLOR.grilla } },
                axisLabel: { color: COLOR.neutro, fontSize: 11, formatter: (v: number) => (porcentaje ? `${Math.round(v * 100)} %` : `${v}`) },
            },
            series: [
                {
                    type: 'bar',
                    barMaxWidth: 36,
                    data: valores.map((v, i) => ({
                        value: v ?? 0,
                        itemStyle: { color: v === null ? COLOR.sinDato : i === valores.length - 1 ? color : `${color}99`, borderRadius: [4, 4, 0, 0] },
                    })),
                    label: {
                        show: valores.length <= 12,
                        position: 'top',
                        color: COLOR.neutro,
                        fontSize: 10,
                        formatter: (p: { dataIndex: number }) => {
                            const v = valores[p.dataIndex];
                            return v === null ? 's/d' : porcentaje ? `${Math.round(v * 100)}%` : `${Math.round(v * 10) / 10}`;
                        },
                    },
                    cursor: onSelect ? 'pointer' : 'default',
                },
            ],
        }),
        [etiquetas, valores, sufijo, porcentaje, color, onSelect]
    );
    const onEvents = useMemo(() => (onSelect ? { click: (p: { dataIndex: number }) => onSelect(p.dataIndex) } : undefined), [onSelect]);
    return <ReactECharts option={option} style={{ height, width: '100%' }} notMerge onEvents={onEvents} opts={{ renderer: 'svg' }} />;
}

/** Barras horizontales (ranking de horas por obra, cliente o persona). Clic → `onSelect(indice)`. */
export function BarrasH({
    datos,
    sufijo = ' h',
    color = COLOR.marca,
    max = 12,
    onSelect,
}: {
    datos: { nombre: string; valor: number; tono?: string }[];
    sufijo?: string;
    color?: string;
    max?: number;
    onSelect?: (indice: number) => void;
}) {
    const visibles = datos.slice(0, max);
    const option = useMemo(
        () => ({
            grid: { ...GRILLA, top: 4, right: 48 },
            tooltip: { ...TOOLTIP, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => fmt(v, sufijo) },
            xAxis: { type: 'value', show: false },
            yAxis: {
                type: 'category',
                inverse: true,
                data: visibles.map((d) => (d.nombre.length > 34 ? `${d.nombre.slice(0, 33)}…` : d.nombre)),
                ...EJE,
                axisLine: { show: false },
            },
            series: [
                {
                    type: 'bar',
                    barMaxWidth: 18,
                    data: visibles.map((d) => ({ value: d.valor, itemStyle: { color: d.tono || color, borderRadius: [0, 4, 4, 0] } })),
                    label: { show: true, position: 'right', color: COLOR.neutro, fontSize: 11, formatter: (p: { value: number }) => fmt(p.value, sufijo) },
                    cursor: onSelect ? 'pointer' : 'default',
                },
            ],
        }),
        [visibles, sufijo, color, onSelect]
    );
    const onEvents = useMemo(() => (onSelect ? { click: (p: { dataIndex: number }) => onSelect(p.dataIndex) } : undefined), [onSelect]);
    if (!visibles.length) return null;
    return <ReactECharts option={option} style={{ height: Math.max(120, visibles.length * 30 + 16), width: '100%' }} notMerge onEvents={onEvents} opts={{ renderer: 'svg' }} />;
}

/** Previsto vs. real por obra (barras agrupadas), con el real coloreado según el desvío. */
export function PrevistoRealChart({
    datos,
    sufijo = ' h',
    height = 260,
}: {
    datos: { nombre: string; previsto: number | null; real: number; tono: string }[];
    sufijo?: string;
    height?: number;
}) {
    const option = useMemo(
        () => ({
            grid: { ...GRILLA, top: 36 },
            legend: { top: 0, textStyle: { color: COLOR.neutro, fontSize: 11 }, itemWidth: 12, itemHeight: 8 },
            tooltip: { ...TOOLTIP, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number | null) => (v === null ? 'Sin estimar' : fmt(v, sufijo)) },
            xAxis: { type: 'category', data: datos.map((d) => (d.nombre.length > 16 ? `${d.nombre.slice(0, 15)}…` : d.nombre)), ...EJE, axisLabel: { ...EJE.axisLabel, interval: 0, rotate: datos.length > 6 ? 30 : 0 } },
            yAxis: { type: 'value', ...EJE, axisLine: { show: false }, splitLine: { lineStyle: { color: COLOR.grilla } } },
            series: [
                { name: 'Previsto', type: 'bar', barMaxWidth: 22, data: datos.map((d) => d.previsto), itemStyle: { color: COLOR.sinDato, borderRadius: [3, 3, 0, 0] } },
                { name: 'Real', type: 'bar', barMaxWidth: 22, data: datos.map((d) => ({ value: d.real, itemStyle: { color: d.tono, borderRadius: [3, 3, 0, 0] } })), itemStyle: { color: COLOR.marca } },
            ],
        }),
        [datos, sufijo, height]
    );
    if (!datos.length) return null;
    return <ReactECharts option={option} style={{ height, width: '100%' }} notMerge opts={{ renderer: 'svg' }} />;
}

export const colorTono = (t: 'success' | 'warning' | 'danger' | 'neutral') => ({ success: COLOR.exito, warning: COLOR.atencion, danger: COLOR.peligro, neutral: COLOR.sinDato })[t];
