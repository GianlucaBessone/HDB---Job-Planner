import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisosDelPlan, filasAproximadas, tablasDelPlan, type NodoPlan } from '@/lib/datos/planConsulta';

// Planes reales de PostgreSQL 16 (EXPLAIN (FORMAT JSON)), recortados a las claves que se leen.
const productoCruzado: NodoPlan = {
    'Node Type': 'Limit', 'Plan Rows': 10000, Plans: [{
        'Node Type': 'Nested Loop', 'Plan Rows': 20604, Plans: [
            { 'Node Type': 'Seq Scan', 'Relation Name': 'grande', 'Plan Rows': 204, Filter: '(id < 200)' },
            { 'Node Type': 'Materialize', 'Plan Rows': 101, Plans: [{ 'Node Type': 'Seq Scan', 'Relation Name': 'grande', 'Plan Rows': 101, Filter: '(id < 100)' }] },
        ],
    }],
};
const lecturaEntera: NodoPlan = {
    'Node Type': 'Limit', 'Plan Rows': 1470, Plans: [
        { 'Node Type': 'Seq Scan', 'Relation Name': 'grande', 'Plan Rows': 1470, Filter: "(creado > (now() - '1 day'::interval))" },
    ],
};
const conIndice: NodoPlan = {
    'Node Type': 'Limit', 'Plan Rows': 10000, Plans: [{
        'Node Type': 'Nested Loop', 'Plan Rows': 40000, Plans: [
            { 'Node Type': 'Seq Scan', 'Relation Name': 'Project', 'Plan Rows': 200 },
            { 'Node Type': 'Index Scan', 'Relation Name': 'TimeEntry', 'Plan Rows': 200, 'Index Cond': '("projectId" = p.id)' },
        ],
    }],
};

test('tablas que lee el plan', () => {
    assert.deepEqual(tablasDelPlan(productoCruzado), ['grande']);
    assert.deepEqual(tablasDelPlan(conIndice), ['Project', 'TimeEntry']);
});

test('tabla grande leída entera, con y sin filtro', () => {
    const avisos = avisosDelPlan(lecturaEntera, { filasPorTabla: { grande: 200_000 }, limite: 10_000 });
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /Lee entera la tabla "grande" \(unas 200\.000 filas\): el filtro no usa un índice/);
    // Tabla chica o sin estadísticas (reltuples -1) con filtro: sin aviso.
    assert.deepEqual(avisosDelPlan(lecturaEntera, { filasPorTabla: { grande: 5_000 }, limite: 10_000 }), []);
    assert.deepEqual(avisosDelPlan(lecturaEntera, { filasPorTabla: { grande: -1 }, limite: 10_000 }), []);
    // Sin estadísticas y sin filtro: las filas estimadas del Seq Scan son las de la tabla.
    const sinFiltro: NodoPlan = { 'Node Type': 'Seq Scan', 'Relation Name': 'grande', 'Plan Rows': 150_000 };
    assert.match(avisosDelPlan(sinFiltro, { filasPorTabla: {}, limite: 0 })[0], /agregá un filtro/);
});

test('producto cruzado: avisa solo si las filas son el producto de los dos lados', () => {
    const avisos = avisosDelPlan(productoCruzado, { filasPorTabla: { grande: 200_000 }, limite: 50_000 });
    assert.ok(avisos.some(a => /Combina cada fila de "grande" con cada fila de "grande" \(unas 21\.000 filas\)/.test(a)), avisos.join('\n'));
    assert.deepEqual(avisosDelPlan(conIndice, { filasPorTabla: { Project: 200, TimeEntry: 40_000 }, limite: 50_000 }), []);
});

test('resultado mayor que el máximo del dataset', () => {
    const avisos = avisosDelPlan(conIndice, { filasPorTabla: {}, limite: 10_000 });
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /devolvería unas 40\.000 filas y el dataset guarda hasta 10\.000/);
});

test('cifras redondeadas', () => {
    assert.equal(filasAproximadas(1), '1 fila');
    assert.equal(filasAproximadas(950), '950 filas');
    assert.equal(filasAproximadas(20_604), '21.000 filas');
    assert.equal(filasAproximadas(1_234_567), '1,2 millones de filas');
});
