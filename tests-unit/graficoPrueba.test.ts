import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnasNumericas, configInicial, opcionGraficoPrueba } from '@/lib/datos/graficoPrueba';

const schema = [
    { nombre: 'sector', tipo: 'string' },
    { nombre: 'cantidad', tipo: 'number' },
    { nombre: 'total', tipo: 'string' }, // numeric de PostgreSQL llega como texto
    { nombre: 'fecha', tipo: 'date' },
];
const datos = [
    { sector: 'Taller', cantidad: 10, total: '1500.50', fecha: '2026-12-01T00:00:00.000Z' },
    { sector: 'Obra', cantidad: 4, total: '800', fecha: '2026-12-02T00:00:00.000Z' },
    { sector: null, cantidad: null, total: null, fecha: null },
];

test('gráfico de la prueba: columnas numéricas y primera elección', () => {
    assert.deepEqual(columnasNumericas(schema, datos), ['cantidad', 'total']);
    assert.deepEqual(configInicial(schema, datos), { tipo: 'barras', x: 'sector', series: ['cantidad'] });
    // Sin números no hay gráfico.
    assert.equal(configInicial([{ nombre: 'a', tipo: 'string' }], [{ a: 'x' }]), null);
    // Una sola columna, numérica: no hay con qué armar categorías aparte.
    assert.equal(configInicial([{ nombre: 'n', tipo: 'number' }], [{ n: 1 }]), null);
});

test('gráfico de la prueba: barras, barras horizontales y líneas', () => {
    const barras = opcionGraficoPrueba(datos, { tipo: 'barras', x: 'sector', series: ['cantidad', 'total'] }) as any;
    assert.deepEqual(barras.xAxis.data, ['Taller', 'Obra', '(vacío)']);
    assert.deepEqual(barras.series.map((s: any) => s.data), [[10, 4, null], [1500.5, 800, null]]);
    assert.ok(barras.legend, 'con dos series hay leyenda');

    const h = opcionGraficoPrueba(datos, { tipo: 'barras_h', x: 'sector', series: ['cantidad'] }) as any;
    assert.deepEqual(h.yAxis.data, ['(vacío)', 'Obra', 'Taller'], 'la primera fila queda arriba');
    assert.deepEqual(h.series[0].data, [null, 4, 10]);
    assert.equal(h.legend, undefined);

    const lineas = opcionGraficoPrueba(datos, { tipo: 'lineas', x: 'fecha', series: ['total'] }) as any;
    assert.deepEqual(lineas.xAxis.data, ['2026-12-01', '2026-12-02', '(vacío)'], 'fechas sin la hora');
    assert.equal(lineas.series[0].type, 'line');

    assert.equal(opcionGraficoPrueba([], { tipo: 'barras', x: 'sector', series: ['cantidad'] }), null);
    // Como mucho cuatro series.
    const muchas = opcionGraficoPrueba(datos, { tipo: 'barras', x: 'sector', series: ['a', 'b', 'c', 'd', 'e'] }) as any;
    assert.equal(muchas.series.length, 4);
});

test('gráfico de la prueba: torta ordenada, sin ceros y con "Otros"', () => {
    const filas = Array.from({ length: 11 }, (_, i) => ({ k: `k${i}`, v: i }));
    const torta = opcionGraficoPrueba(filas, { tipo: 'torta', x: 'k', series: ['v'] }) as any;
    const porciones = torta.series[0].data;
    assert.equal(porciones.length, 9, '8 porciones y "Otros"');
    assert.deepEqual(porciones[0], { name: 'k10', value: 10 });
    assert.deepEqual(porciones[8], { name: 'Otros', value: 1 + 2 }, 'k0 vale 0 y no cuenta');
    assert.equal(opcionGraficoPrueba([{ k: 'a', v: 0 }], { tipo: 'torta', x: 'k', series: ['v'] }), null);
});
