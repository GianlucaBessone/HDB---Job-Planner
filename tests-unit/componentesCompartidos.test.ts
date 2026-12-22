import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celdaCSV, generarCSV, nombreArchivoCSV } from '@/lib/tablas/csv';
import { agruparFilas } from '@/lib/tablas/agrupar';
import { compararValores, textoValor } from '@/lib/tablas/valores';
import { chipsDeFiltros, coincideBusqueda, coincideFiltro, opcionesDesde, cantidadFiltrosActivos } from '@/lib/tablas/filtrar';
import { normalizarCumplimiento, porcentajeEntero, tonoVariacion, tonoAvance } from '@/lib/indicadores/estados';
import { geometriaSparkline } from '@/lib/graficos/sparkline';
import { validarEliminacion } from '@/lib/confirmacion';
import { formatoEje } from '@/lib/graficos/tema';

test('CSV: separador ;, coma decimal, comillas y fórmulas neutralizadas', () => {
    assert.equal(celdaCSV(1234.5), '1234,5');
    assert.equal(celdaCSV(null), '');
    assert.equal(celdaCSV(true), 'Sí');
    assert.equal(celdaCSV('a;b'), '"a;b"');
    assert.equal(celdaCSV('dijo "hola"'), '"dijo ""hola"""');
    assert.equal(celdaCSV('línea\nnueva'), '"línea\nnueva"');
    assert.equal(celdaCSV('=SUMA(A1)'), "'=SUMA(A1)");
    assert.equal(celdaCSV('-5'), "'-5");
    assert.equal(celdaCSV(-5), '-5');
    assert.equal(celdaCSV(new Date(2026, 11, 18)), '2026-12-18');
    assert.equal(celdaCSV(new Date(2026, 11, 18, 6, 5)), '2026-12-18 06:05');
    const csv = generarCSV(['Código', 'Valor'], [['DS-1', 3], ['DS-2', null]]);
    assert.equal(csv, '\uFEFFCódigo;Valor\r\nDS-1;3\r\nDS-2;');
    assert.equal(nombreArchivoCSV('Datasets: producción', new Date(2026, 11, 18)), 'Datasets_produccion_2026-12-18.csv');
});

test('agrupar: orden explícito, luego alfabético, sin grupo al final y orden interno intacto', () => {
    const filas = [
        { n: 'a', c: 'Producción' },
        { n: 'b', c: '' },
        { n: 'c', c: 'Calidad' },
        { n: 'd', c: 'Producción' },
        { n: 'e', c: 'Administración' },
        { n: 'f', c: 'Zeta' },
    ];
    const grupos = agruparFilas(filas, f => f.c, ['Zeta', 'Producción']);
    assert.deepEqual(grupos.map(g => g.clave), ['Zeta', 'Producción', 'Administración', 'Calidad', '']);
    assert.deepEqual(grupos[1].filas.map(f => f.n), ['a', 'd']);
    assert.deepEqual(agruparFilas([], () => 'x'), []);
});

test('ordenar: números, fechas, y textos naturales sin tildes', () => {
    assert.ok(compararValores(2, 10) < 0);
    assert.ok(compararValores('DS-2', 'DS-10') < 0);
    assert.equal(compararValores('Árbol', 'arbol'), 0);
    assert.ok(compararValores(new Date('2026-01-01'), new Date('2026-02-01')) < 0);
    assert.equal(textoValor(null), null);
    assert.equal(textoValor(''), null);
    assert.equal(textoValor(false), 'No');
});

test('filtros: búsqueda por palabras, valores elegidos, opciones con cantidad y chips', () => {
    assert.ok(coincideBusqueda('prod dia', ['Producción diaria', 'DS-001']));
    assert.ok(coincideBusqueda('', ['x']));
    assert.ok(!coincideBusqueda('factura', ['Producción']));
    assert.ok(coincideFiltro([], 'x'));
    assert.ok(coincideFiltro(['a', 'b'], 'b'));
    assert.ok(!coincideFiltro(['a'], null));
    assert.ok(coincideFiltro([''], null));
    assert.ok(coincideFiltro(['x'], ['y', 'x']));
    const opciones = opcionesDesde([{ c: 'B' }, { c: 'a' }, { c: null }, { c: 'B' }], f => f.c);
    assert.deepEqual(opciones.map(o => [o.valor, o.cantidad]), [['a', 1], ['B', 2], ['', 1]]);
    assert.equal(opciones[2].etiqueta, 'Sin asignar');
    const defs = [{ id: 'cat', etiqueta: 'Categoría', opciones }];
    assert.deepEqual(chipsDeFiltros(defs, { cat: ['B', ''] }).map(c => c.texto), ['Categoría: B', 'Categoría: Sin asignar']);
    assert.equal(cantidadFiltrosActivos({ cat: ['B'], area: [] }, ' x '), 2);
});

test('estados: nombres actuales de la base y tonos de variación por sentido', () => {
    assert.equal(normalizarCumplimiento('En Riesgo'), 'riesgo');
    assert.equal(normalizarCumplimiento('No Cumple'), 'no_cumple');
    assert.equal(normalizarCumplimiento('Verde'), 'cumple');
    assert.equal(normalizarCumplimiento('Rojo'), 'no_cumple');
    assert.equal(normalizarCumplimiento('Sin datos'), 'sin_datos');
    assert.equal(normalizarCumplimiento(undefined), 'sin_datos');
    assert.equal(tonoVariacion(3, 'mayor'), 'success');
    assert.equal(tonoVariacion(3, 'menor'), 'danger');
    assert.equal(tonoVariacion(-2, 'menor'), 'success');
    assert.equal(tonoVariacion(0, 'mayor'), 'neutral');
    assert.equal(tonoVariacion(5, 'neutro'), 'neutral');
    assert.equal(tonoAvance(100), 'success');
    assert.equal(tonoAvance(null), 'neutral');
});

test('sparkline: escala con objetivo, cortes por vacíos y un solo punto', () => {
    const g = geometriaSparkline([0, 10], 64, 20, { objetivo: 5 });
    assert.equal(g.ruta, 'M2 18L62 2');
    assert.equal(g.objetivoY, 10);
    assert.deepEqual(g.ultimo, { x: 62, y: 2 });
    const corte = geometriaSparkline([1, null, 3, 4], 64, 20);
    assert.equal((corte.ruta.match(/M/g) || []).length, 2);
    const uno = geometriaSparkline([7], 64, 20);
    assert.ok(uno.ruta.startsWith('M31.5 10'));
    assert.equal(geometriaSparkline([], 64, 20).ruta, '');
    // Objetivo fuera del rango de los datos: entra en la escala
    const fuera = geometriaSparkline([1, 2], 64, 20, { objetivo: 10 });
    assert.equal(fuera.objetivoY, 2);
});

test('confirmar eliminación: motivo mínimo y código sin distinguir mayúsculas', () => {
    const base = { motivo: '', motivoMinimo: 5, pedirMotivo: true, codigoEscrito: '', codigo: 'KPI-012', exigirCodigo: true };
    assert.equal(validarEliminacion(base).valido, false);
    assert.equal(validarEliminacion({ ...base, motivo: 'Duplicado', codigoEscrito: 'kpi-012 ' }).valido, true);
    assert.equal(validarEliminacion({ ...base, motivo: 'Duplicado', codigoEscrito: 'KPI-01' }).codigoValido, false);
    assert.equal(validarEliminacion({ ...base, pedirMotivo: false, exigirCodigo: false }).valido, true);
});

test('formato de ejes en es-AR', () => {
    assert.equal(formatoEje(1234.5), '1.234,5');
    assert.equal(formatoEje(25300), '25,3 mil');
    assert.equal(formatoEje(-1_500_000), '-1,5 M');
});

test('fechas de celda en dd/MM/aaaa y HH:mm de 24 h', () => {
    assert.equal(textoValor(new Date(2026, 10, 2, 0, 30)), '02/11/2026 00:30');
    assert.equal(textoValor(new Date(2026, 10, 2, 14, 5)), '02/11/2026 14:05');
    assert.equal(textoValor(new Date(2026, 10, 2)), '02/11/2026');
});

test('selección por rango en el orden visible', async () => {
    const { rangoEntre, aplicarSeleccion } = await import('@/lib/tablas/seleccion');
    const orden = ['k2', 'k7', 'k12', 'k4', 'k9'];
    assert.deepEqual(rangoEntre(orden, 'k2', 'k4'), ['k2', 'k7', 'k12', 'k4']);
    assert.deepEqual(rangoEntre(orden, 'k9', 'k7'), ['k7', 'k12', 'k4', 'k9']);
    assert.deepEqual(rangoEntre(orden, 'oculto', 'k7'), ['k7']);
    assert.deepEqual(rangoEntre(orden, null, 'k7'), ['k7']);
    assert.deepEqual(rangoEntre(orden, 'k2', 'nada'), []);
    assert.deepEqual(aplicarSeleccion(new Set(['a', 'b']), ['b', 'c'], false), ['a']);
    assert.deepEqual(aplicarSeleccion(new Set(['a']), ['b', 'c'], true), ['a', 'b', 'c']);
});

test('porcentaje para mostrar: no llega a 100 sin cumplir ni queda en 0 si empezó', () => {
    assert.equal(porcentajeEntero(99.71), 99);
    assert.equal(porcentajeEntero(100), 100);
    assert.equal(porcentajeEntero(150), 150);
    assert.equal(porcentajeEntero(0.3), 1);
    assert.equal(porcentajeEntero(0), 0);
    assert.equal(porcentajeEntero(66.67), 67);
});
