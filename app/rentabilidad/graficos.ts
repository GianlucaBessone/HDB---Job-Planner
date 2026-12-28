import { opcionBarrasHorizontales, type Barra } from '@/app/dashboard/graficos';
import { COLOR_ESTADO, PALETA_SERIES } from '@/lib/graficos/tema';
import { importeCorto } from './etiquetas';
import type { FilaPanel, margenPorCliente } from '@/lib/costos/panel';

const CANTIDAD = 8;
const porcentaje = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`;
const miles = (n: number) => `${n < 0 ? '-' : ''}$ ${Math.abs(Math.round(n)).toLocaleString('es-AR')}`;

/** Los proyectos con menor margen, contra el mínimo. Rojo: pierde plata; ámbar: por debajo del mínimo. */
export function menoresMargenes(filas: FilaPanel[], minimo: number): Barra[] {
    return filas
        .filter((f) => f.confianza !== 'sin_movimiento' && f.referencia.porcentaje !== null)
        .sort((a, b) => a.referencia.porcentaje! - b.referencia.porcentaje!)
        .slice(0, CANTIDAD)
        .map((f) => {
            const valor = Math.round(f.referencia.porcentaje! * 1000) / 10;
            return {
                etiqueta: f.codigo ?? f.nombre,
                detalle: `${f.nombre}${f.cliente ? ` (${f.cliente})` : ''}`,
                valor,
                clave: f.id,
                color: valor < 0 ? COLOR_ESTADO.no_cumple : valor < minimo ? COLOR_ESTADO.riesgo : PALETA_SERIES[0],
            };
        });
}

export function clientesMenorMargen(clientes: ReturnType<typeof margenPorCliente>): Barra[] {
    return clientes.slice(0, CANTIDAD).map((c) => ({
        etiqueta: c.cliente,
        detalle: `${c.cliente}: ${c.proyectos} ${c.proyectos === 1 ? 'proyecto' : 'proyectos'}`,
        valor: Math.round(c.margen),
        clave: c.clienteId,
        color: c.margen < 0 ? COLOR_ESTADO.no_cumple : PALETA_SERIES[0],
    }));
}

/** Barras con el valor afuera de la barra del lado que corresponde (los negativos crecen hacia la izquierda). */
function opcion(barras: Barra[], formato: (n: number) => string, corto = formato, referencia?: { valor: number; texto: string }) {
    const base = opcionBarrasHorizontales(barras, { referencia });
    const [serie] = base.series;
    return {
        ...base,
        grid: { ...base.grid, left: 8, right: 72 },
        tooltip: { trigger: 'item', formatter: (p: { data: { detalle?: string; value: number } }) => `${escapar(p.data.detalle ?? '')}<br/><b>${formato(p.data.value)}</b>` },
        xAxis: {
            ...base.xAxis,
            // Lugar para el valor de las barras negativas, que va a su izquierda
            min: (v: { min: number; max: number }) => (v.min < 0 ? v.min - (Math.max(v.max, 0) - v.min) * 0.35 : 0),
            // La línea del mínimo se ve aunque ningún proyecto llegue
            ...(referencia ? { max: (v: { max: number }) => Math.max(v.max, referencia.valor) } : {}),
            axisLabel: { ...base.xAxis.axisLabel, showMinLabel: false, showMaxLabel: false, hideOverlap: true },
        },
        // El nombre va siempre a la izquierda, aunque haya barras negativas
        yAxis: { ...base.yAxis, axisLine: { onZero: false } },
        series: [{
            ...serie,
            data: serie.data.map((d) => ({ ...d, label: { position: d.value < 0 ? 'left' : 'right' } })),
            label: { ...serie.label, formatter: (p: { value: number }) => corto(p.value) },
        }],
    };
}

/** El tooltip de ECharts es HTML y los nombres los escribe cualquiera. */
const escapar = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const opcionMargenes = (barras: Barra[], minimo: number) => opcion(barras, porcentaje, porcentaje, { valor: minimo, texto: `Mínimo ${porcentaje(minimo)}` });
export const opcionClientes = (barras: Barra[]) => opcion(barras, miles, importeCorto);
