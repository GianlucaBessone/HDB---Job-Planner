import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularAvanceOkr, motivosAtencion } from '@/lib/okr/objetivos';
import { actualizacionPendiente, fechaDeRegistro, frecuenciaValida, periodoDe, ultimoPeriodoCerrado } from '@/lib/okr/periodos';

const ZONA = 'America/Argentina/Buenos_Aires';
const kpi = (ultimoValor: number | null, valorObjetivo = 100, estado = 'Activo') => ({ ultimoValor, valorObjetivo, estado });

test('avance: solo con los KPI con datos (D2)', () => {
    // Antes: (80 + 100) / 3 = 60 % (rojo), porque el KPI sin datos contaba como 0.
    const a = calcularAvanceOkr([kpi(80), kpi(120), kpi(null)]);
    assert.equal(a.porcentajeAvance, 90);
    assert.equal(a.estadoCumplimiento, 'Amarillo');
    assert.deepEqual([a.conDatos, a.total], [2, 3]);
});

test('avance: inactivos no cuentan; sin datos; umbrales', () => {
    assert.deepEqual(calcularAvanceOkr([kpi(10, 100, 'Inactivo'), kpi(null)]), { porcentajeAvance: 0, estadoCumplimiento: 'Sin datos', conDatos: 0, total: 1 });
    assert.deepEqual(calcularAvanceOkr([]), { porcentajeAvance: 0, estadoCumplimiento: 'Sin datos', conDatos: 0, total: 0 });
    assert.equal(calcularAvanceOkr([kpi(100)]).estadoCumplimiento, 'Verde');
    assert.equal(calcularAvanceOkr([kpi(70)]).estadoCumplimiento, 'Amarillo');
    assert.equal(calcularAvanceOkr([kpi(69.9)]).estadoCumplimiento, 'Rojo');
    // Datos de producción: un KPI en 79,77 sobre 80 da 99,71 %.
    assert.equal(calcularAvanceOkr([{ ultimoValor: 79.77, valorObjetivo: 80, valorMaximoEsperado: 80, estado: 'Activo' }]).porcentajeAvance, 99.71);
});

test('períodos por frecuencia', () => {
    const d = { anio: 2026, mes: 12, dia: 22 }; // martes
    assert.deepEqual(periodoDe('Diario', d), { clave: '2026-12-22', inicio: '2026-12-22', fin: '2026-12-22', etiqueta: '22/12/2026' });
    assert.deepEqual(periodoDe('Semanal', d), { clave: '2026-W52', inicio: '2026-12-21', fin: '2026-12-27', etiqueta: 'semana del 21/12' });
    assert.deepEqual(periodoDe('Semanal', { anio: 2026, mes: 12, dia: 27 }).inicio, '2026-12-21'); // domingo
    assert.deepEqual(periodoDe('Mensual', { anio: 2028, mes: 2, dia: 10 }), { clave: '2028-02', inicio: '2028-02-01', fin: '2028-02-29', etiqueta: 'febrero 2028' });
    assert.deepEqual(periodoDe('Trimestral', d), { clave: '2026-T4', inicio: '2026-10-01', fin: '2026-12-31', etiqueta: 'T4 2026' });
    assert.deepEqual(periodoDe('Semestral', { anio: 2026, mes: 6, dia: 30 }), { clave: '2026-S1', inicio: '2026-01-01', fin: '2026-06-30', etiqueta: 'S1 2026' });
    assert.deepEqual(periodoDe('Anual', d), { clave: '2026', inicio: '2026-01-01', fin: '2026-12-31', etiqueta: '2026' });
    assert.equal(ultimoPeriodoCerrado('Mensual', d).etiqueta, 'noviembre 2026');
    assert.equal(ultimoPeriodoCerrado('Mensual', { anio: 2026, mes: 1, dia: 5 }).etiqueta, 'diciembre 2025');
    assert.equal(ultimoPeriodoCerrado('Trimestral', d).etiqueta, 'T3 2026');
    assert.equal(ultimoPeriodoCerrado('Anual', d).etiqueta, '2025');
    assert.equal(ultimoPeriodoCerrado('Semanal', d).inicio, '2026-12-14');
    assert.equal(frecuenciaValida(' mensual '), 'Mensual');
    assert.equal(frecuenciaValida('Diaria'), 'Diario');
    assert.equal(frecuenciaValida('Quincenal'), null);
    assert.equal(frecuenciaValida(null), null);
});

test('fecha de un registro: sin hora se toma tal cual; con hora, en la zona', () => {
    assert.deepEqual(fechaDeRegistro(new Date('2026-11-30'), ZONA), { anio: 2026, mes: 11, dia: 30 });
    // 1/12 a la 01:00 UTC es el 30/11 a las 22:00 en Buenos Aires.
    assert.deepEqual(fechaDeRegistro(new Date('2026-12-01T01:00:00Z'), ZONA), { anio: 2026, mes: 11, dia: 30 });
});

test('indicador automático sin actualizar en el último período cerrado', () => {
    const hoy = new Date('2026-12-22T15:00:00Z');
    const base = { frecuencia: 'Mensual', desde: new Date('2026-01-10T12:00:00Z'), hoy, zona: ZONA };
    assert.equal(actualizacionPendiente({ ...base, ultimaActualizacion: new Date('2026-10-31') })?.etiqueta, 'noviembre 2026');
    assert.equal(actualizacionPendiente({ ...base, ultimaActualizacion: null })?.etiqueta, 'noviembre 2026');
    assert.equal(actualizacionPendiente({ ...base, ultimaActualizacion: new Date('2026-11-30') }), null);
    // El valor de noviembre calculado a principios de diciembre cuenta.
    assert.equal(actualizacionPendiente({ ...base, ultimaActualizacion: new Date('2026-12-03T13:00:00Z') }), null);
    // Dado de alta en diciembre: noviembre no se le pide.
    assert.equal(actualizacionPendiente({ ...base, desde: new Date('2026-12-05T12:00:00Z'), ultimaActualizacion: null }), null);
    assert.equal(actualizacionPendiente({ ...base, desde: new Date('2026-11-30'), ultimaActualizacion: null })?.etiqueta, 'noviembre 2026');
    // Sin frecuencia: la predeterminada (mensual).
    assert.equal(actualizacionPendiente({ ...base, frecuencia: null, ultimaActualizacion: null })?.etiqueta, 'noviembre 2026');
    assert.equal(actualizacionPendiente({ ...base, frecuencia: 'Trimestral', ultimaActualizacion: new Date('2026-09-15') }), null);
    assert.equal(actualizacionPendiente({ ...base, frecuencia: 'Trimestral', ultimaActualizacion: new Date('2026-06-30') })?.etiqueta, 'T3 2026');
});

test('motivos de atención', () => {
    const noviembre = { clave: '2026-11', inicio: '2026-11-01', fin: '2026-11-30', etiqueta: 'noviembre 2026' };
    const kpis = [
        { estado: 'Activo', estadoCumplimiento: 'No Cumple', pendiente: null },
        { estado: 'Activo', estadoCumplimiento: 'Cumple', pendiente: noviembre },
        { estado: 'Activo', estadoCumplimiento: 'No Cumple', pendiente: noviembre },
        { estado: 'Inactivo', estadoCumplimiento: 'No Cumple', pendiente: noviembre },
        { estado: 'Activo', estadoCumplimiento: 'Cumple', pendiente: null, desactualizado: noviembre },
    ];
    assert.deepEqual(motivosAtencion({ estado: 'Activo', estadoCumplimiento: 'Rojo', kpis, planesVencidos: 1 }).map(m => m.texto), [
        'Avance por debajo del 70 %',
        '2 indicadores no cumplen',
        '2 indicadores sin registrar en su último período',
        '1 indicador automático sin actualizar en su último período',
        '1 plan de acción vencido',
    ]);
    assert.deepEqual(motivosAtencion({ estado: 'Activo', estadoCumplimiento: 'Verde', kpis: [kpis[1]], planesVencidos: 0 }).map(m => m.tipo), ['pendiente']);
    assert.deepEqual(motivosAtencion({ estado: 'Activo', estadoCumplimiento: 'Amarillo', kpis: [], planesVencidos: 0 }), []);
    assert.deepEqual(motivosAtencion({ estado: 'Cerrado', estadoCumplimiento: 'Rojo', kpis, planesVencidos: 3 }), []);
    assert.deepEqual(motivosAtencion({ estado: 'Activo', estadoCumplimiento: 'Verde', kpis: [], planesVencidos: 0, fechaFin: '2026-12-21', hoy: '2026-12-22' }).map(m => m.texto), ['La vigencia terminó el 21/12/2026 y sigue activo']);
    assert.deepEqual(motivosAtencion({ estado: 'Activo', estadoCumplimiento: 'Verde', kpis: [], planesVencidos: 0, fechaFin: '2026-12-22', hoy: '2026-12-22' }), []);
});
