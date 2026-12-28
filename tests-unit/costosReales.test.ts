import test from 'node:test';
import assert from 'node:assert/strict';
import { admiteEnCurso, armarCuenta, cantidadTxt, costoMaterialEn, periodos, valorizarCarga } from '../lib/costos/calculo';

test('los períodos incluyen el primer y el último día, y prorratean semanas y meses', () => {
    assert.equal(periodos('dia', '2026-12-01', '2026-12-01'), 1);
    assert.equal(periodos('dia', '2026-12-01', '2026-12-10'), 10);
    assert.equal(periodos('semana', '2026-12-01', '2026-12-14'), 2);
    assert.equal(periodos('mes', '2026-12-01', '2026-12-15'), 0.5);
    assert.equal(periodos('dia', '2026-12-10', '2026-12-01'), 0);
    // Cambio de mes y de año
    assert.equal(periodos('dia', '2026-12-30', '2027-01-02'), 4);
});

test('un alquiler en curso suma hasta hoy; uno cerrado usa su cantidad', () => {
    const base = { fecha: '2026-12-01', unidad: 'dia', costoUnitario: 50000, cantidad: 3 };
    assert.deepEqual(valorizarCarga({ ...base, enCurso: true }, '2026-12-05'), { cantidad: 5, total: 250000 });
    assert.deepEqual(valorizarCarga({ ...base, enCurso: false }, '2026-12-05'), { cantidad: 3, total: 150000 });
    // Todavía no empezó
    assert.equal(valorizarCarga({ ...base, enCurso: true }, '2026-11-20').total, 0);
    assert.equal(admiteEnCurso('km'), false);
    assert.equal(admiteEnCurso('semana'), true);
});

test('el costo de un material es el del momento en que se cargó', () => {
    const cambios = [{ en: '2026-12-10T12:00:00Z', anterior: 120 }, { en: '2026-11-10T12:00:00Z', anterior: 100 }];
    assert.deepEqual(costoMaterialEn(150, cambios, '2026-11-01T00:00:00Z'), { costo: 100, aproximado: false });
    assert.deepEqual(costoMaterialEn(150, cambios, '2026-12-01T00:00:00Z'), { costo: 120, aproximado: false });
    assert.deepEqual(costoMaterialEn(150, cambios, '2026-12-20T00:00:00Z'), { costo: 150, aproximado: false });
});

test('antes de la importación de costos usa el primero importado y avisa que es aproximado', () => {
    const cambios = [{ en: '2026-10-20T15:00:00Z', anterior: 999 }, { en: '2026-11-10T12:00:00Z', anterior: 100 }];
    assert.deepEqual(costoMaterialEn(150, cambios, '2026-08-01T00:00:00Z'), { costo: 100, aproximado: true });
});

test('sin costo no devuelve cero', () => {
    assert.equal(costoMaterialEn(0, [], '2026-12-01T00:00:00Z').costo, null);
    // El costo se cargó después: usa ese, aproximado
    assert.deepEqual(costoMaterialEn(80, [{ en: '2026-12-10T00:00:00Z', anterior: 0 }], '2026-12-01T00:00:00Z'), { costo: 80, aproximado: true });
});

test('con un costo oculto no hay total ni margen; lo visible sí se suma', () => {
    const filas = [{ id: 'mano_obra', label: '', venta: 1000, costo: 600 }, { id: 'materiales', label: '', venta: 500, costo: 300 }, { id: 'equipo', label: '', venta: null, costo: 100 }];
    const c = armarCuenta(filas);
    assert.equal(c.costo, 1000);
    assert.equal(c.margen!.importe, 500);
    assert.ok(Math.abs(c.margen!.porcentaje! - 1 / 3) < 1e-9);
    const sin = armarCuenta(filas.map((f) => (f.id === 'mano_obra' ? { ...f, costo: null } : f)));
    assert.equal(sin.costo, null);
    assert.equal(sin.margen, null);
    assert.equal(sin.costoVisible, 400);
    assert.equal(armarCuenta([]).margen!.porcentaje, null);
});

test('las cantidades se leen en singular y plural', () => {
    assert.equal(cantidadTxt(1, 'dia'), '1 día');
    assert.equal(cantidadTxt(2.5, 'semana'), '2,5 semanas');
    assert.equal(cantidadTxt(1, 'total'), 'Importe único');
});
