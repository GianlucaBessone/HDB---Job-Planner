import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    agregacionDe,
    agregacionParaCampo,
    agregacionesPara,
    datasetUsaPeriodo,
    calcularValor,
    errorDeAgregacion,
    periodoACalcular,
    valorParaTipo,
} from '@/lib/okr/automaticos';
import { resolverVariables, usaVariablesDePeriodo, valoresDeVariables, variablesDeFecha } from '@/lib/datos/variables';

const ZONA = 'America/Argentina/Buenos_Aires';
// 22/12/2026 a las 9:00 en Buenos Aires.
const HOY = new Date('2026-12-22T12:00:00Z');

const filas = [
    { mes: '2026-12', valor: 10, sector: 'A' },
    { mes: '2026-11', valor: 20, sector: 'B' },
    { mes: '2026-10', valor: null, sector: 'A' },
    { mes: '2026-09', valor: '30', sector: '' },
];

test('agregaciones: lo guardado, las que sirven para cada tipo y por qué no sirve una', () => {
    assert.equal(agregacionDe(null), 'PRIMERO');
    assert.equal(agregacionDe(''), 'PRIMERO');
    assert.equal(agregacionDe('avg'), 'AVG');
    assert.equal(agregacionDe('MEDIANA'), null);

    assert.deepEqual(agregacionesPara('string'), ['COUNT', 'COUNT_DISTINCT']);
    assert.deepEqual(agregacionesPara('date'), ['COUNT', 'COUNT_DISTINCT']);
    assert.ok(agregacionesPara('number').includes('SUM'));
    assert.deepEqual(agregacionesPara(null, false), ['COUNT']);

    assert.equal(errorDeAgregacion('SUM', 'valor', 'number'), null);
    assert.match(errorDeAgregacion('SUM', 'sector', 'string') ?? '', /no es numérico/);
    assert.equal(errorDeAgregacion('COUNT_DISTINCT', 'sector', 'string'), null);
    assert.equal(errorDeAgregacion('COUNT', '', null), null, 'contar filas no necesita columna');
    assert.match(errorDeAgregacion('AVG', '', null) ?? '', /Elegí el campo/);
    assert.equal(errorDeAgregacion('AVG', 'x', undefined), null, 'sin tipo conocido no se controla');
    assert.equal(errorDeAgregacion('AVG', 'promedio', 'json'), null, 'json (numeric de antes) no se controla');
    assert.ok(agregacionesPara('json').includes('AVG'));
    assert.ok(agregacionesPara(undefined).includes('AVG'), 'columna escrita a mano: se ofrecen todas');

    // Al cambiar de campo se mantiene la función si sigue sirviendo; si no, la primera que sirve.
    assert.equal(agregacionParaCampo('AVG', 'number', true), 'AVG');
    assert.equal(agregacionParaCampo('AVG', 'string', true), 'COUNT');
    assert.equal(agregacionParaCampo('COUNT_DISTINCT', 'date', true), 'COUNT_DISTINCT');
    assert.equal(agregacionParaCampo('SUM', null, false), 'COUNT');
});

test('el dataset usa variables de período (SQL y visual)', () => {
    assert.equal(datasetUsaPeriodo({ modoConsulta: 'SQL', consultaSQL: 'SELECT 1 WHERE f >= {{ INICIO_PERIODO }}', definicionVisual: null }), true);
    assert.equal(datasetUsaPeriodo({ modoConsulta: 'SQL', consultaSQL: 'SELECT 1 WHERE f >= {{INICIO_MES}}', definicionVisual: null }), false);
    assert.equal(datasetUsaPeriodo({ modoConsulta: 'Visual', consultaSQL: null, definicionVisual: { filtros: [{ valor: '{{FIN_PERIODO}}' }] } }), true);
    assert.equal(datasetUsaPeriodo({ modoConsulta: 'Visual', consultaSQL: 'SELECT {{INICIO_PERIODO}}', definicionVisual: { filtros: [] } }), false, 'en modo visual cuenta la definición, no el SQL viejo');
});

test('calcular el valor desde las filas del dataset', () => {
    assert.deepEqual(calcularValor(filas, 'valor', 'SUM'), { valor: 60, filas: 4 });
    assert.deepEqual(calcularValor(filas, 'valor', 'AVG'), { valor: 20, filas: 4 });
    assert.deepEqual(calcularValor(filas, 'valor', 'MIN'), { valor: 10, filas: 4 });
    assert.deepEqual(calcularValor(filas, 'valor', 'MAX'), { valor: 30, filas: 4 });
    assert.deepEqual(calcularValor(filas, 'valor', null), { valor: 10, filas: 4 }, 'primer valor');
    assert.deepEqual(calcularValor(filas, 'valor', 'LAST'), { valor: 30, filas: 4 }, 'último valor (texto numérico)');
    assert.deepEqual(calcularValor(filas, 'valor', 'COUNT'), { valor: 3, filas: 4 }, 'cuenta los que tienen valor');
    assert.deepEqual(calcularValor(filas, '', 'COUNT'), { valor: 4, filas: 4 }, 'sin columna cuenta filas');
    assert.deepEqual(calcularValor(filas, 'sector', 'COUNT_DISTINCT'), { valor: 2, filas: 4 }, 'sin vacíos');
    assert.deepEqual(calcularValor([], 'valor', 'COUNT'), { valor: 0, filas: 0 });

    const sinFilas = calcularValor([], 'valor', 'SUM');
    assert.ok('error' in sinFilas && /no devolvió filas/.test(sinFilas.error));
    const sinColumna = calcularValor(filas, 'otra', 'SUM');
    assert.ok('error' in sinColumna && /no tiene la columna «otra»/.test(sinColumna.error));
    const texto = calcularValor(filas, 'sector', 'AVG');
    assert.ok('error' in texto && /no tiene valores numéricos/.test(texto.error));
    const primeraVacia = calcularValor([{ v: null }, { v: 3 }], 'v', null);
    assert.ok('error' in primeraVacia && /primera fila no tiene un número/.test(primeraVacia.error));
    const funcion = calcularValor(filas, 'valor', 'MEDIANA');
    assert.ok('error' in funcion);
});

test('el valor según el tipo del indicador', () => {
    assert.equal(valorParaTipo(4.6, 'entero'), 5);
    assert.equal(valorParaTipo(4.123456, 'numero'), 4.1235);
    assert.equal(valorParaTipo(85.55555, 'porcentaje'), 85.5556);
});

test('período que se calcula: el anterior (cerrado) o el en curso', () => {
    assert.equal(periodoACalcular('Mensual', 'anterior', HOY, ZONA).clave, '2026-11');
    assert.equal(periodoACalcular('Mensual', 'en_curso', HOY, ZONA).clave, '2026-12');
    assert.equal(periodoACalcular('Mensual', null, HOY, ZONA).clave, '2026-11', 'por defecto, el anterior');
    assert.equal(periodoACalcular('Trimestral', 'anterior', HOY, ZONA).clave, '2026-T3');
    assert.equal(periodoACalcular('Anual', 'anterior', HOY, ZONA).clave, '2025');
    const enero = new Date('2027-01-05T12:00:00Z');
    assert.equal(periodoACalcular('Mensual', 'anterior', enero, ZONA).clave, '2026-12');
});

test('variables de período: las del indicador o, sin indicador, el mes en curso', () => {
    const sql = "SELECT * FROM t WHERE fecha BETWEEN {{INICIO_PERIODO}} AND '{{FIN_PERIODO}}'";
    assert.equal(usaVariablesDePeriodo(sql), true);
    assert.equal(usaVariablesDePeriodo('SELECT {{INICIO_MES}}'), false);
    assert.equal(usaVariablesDePeriodo('select {{ fin_periodo }}'), true);

    assert.equal(
        resolverVariables(sql, [], { zonaHoraria: ZONA, ahora: HOY, periodo: { inicio: '2026-11-01', fin: '2026-11-30' } }),
        "SELECT * FROM t WHERE fecha BETWEEN '2026-11-01' AND '2026-11-30'"
    );
    assert.equal(
        resolverVariables(sql, [], { zonaHoraria: ZONA, ahora: HOY }),
        "SELECT * FROM t WHERE fecha BETWEEN '2026-12-01' AND '2026-12-31'"
    );
    // Un período mal formado no se usa (cae al mes en curso).
    assert.equal(variablesDeFecha({ zonaHoraria: ZONA, ahora: HOY, periodo: { inicio: "2026-11-01'; --", fin: '2026-11-30' } }).INICIO_PERIODO, '2026-12-01');
    assert.deepEqual(
        valoresDeVariables(sql, [], { zonaHoraria: ZONA, ahora: HOY, periodo: { inicio: '2026-07-01', fin: '2026-09-30' } }),
        { INICIO_PERIODO: '2026-07-01', FIN_PERIODO: '2026-09-30' }
    );
});
