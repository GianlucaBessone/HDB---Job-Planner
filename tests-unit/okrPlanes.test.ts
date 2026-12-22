import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desvioDe, desvioTratado, eficaciaSugerida, estadoTrasAvance, prioridadValida, textoAvance, vencimientoPlan, type RegistroEvaluado } from '@/lib/okr/planes';

const r = (clave: string, estado: RegistroEvaluado['estado'], valor = 1): RegistroEvaluado => ({ id: `r-${clave}`, clave, etiqueta: clave, valor, estado });

test('desvío: el último no cumple o dos en riesgo seguidos', () => {
    assert.equal(desvioDe([]), null);
    assert.equal(desvioDe([r('2026-11', 'Cumple'), r('2026-10', 'No Cumple')]), null, 'el último cumple');
    assert.deepEqual(desvioDe([r('2026-11', 'No Cumple', 7)]), { registroId: 'r-2026-11', clave: '2026-11', etiqueta: '2026-11', valor: 7, estado: 'No Cumple', motivo: 'no_cumple' });
    assert.equal(desvioDe([r('2026-11', 'En Riesgo')]), null, 'un solo período en riesgo no es desvío');
    assert.equal(desvioDe([r('2026-11', 'En Riesgo'), r('2026-10', 'Cumple')]), null);
    assert.equal(desvioDe([r('2026-11', 'En Riesgo'), r('2026-10', 'En Riesgo')])?.motivo, 'riesgo_sostenido');
    assert.equal(desvioDe([r('2026-11', 'En Riesgo'), r('2026-10', 'No Cumple')]), null, 'riesgo después de no cumplir: mejora, no es sostenido');
});

test('desvío tratado: plan abierto, plan del registro o posterior a él', () => {
    const d = desvioDe([r('2026-11', 'No Cumple')]);
    const creado = '2026-12-02T10:00:00.000Z';
    assert.equal(desvioTratado(null, [], null), true);
    assert.equal(desvioTratado(d, [], creado), false);
    assert.equal(desvioTratado(d, [{ abierto: true, kpiRegistroId: null, creado: '2026-01-01T00:00:00.000Z' }], creado), true, 'un plan abierto viejo lo trata');
    assert.equal(desvioTratado(d, [{ abierto: false, kpiRegistroId: 'r-2026-11', creado: '2026-12-03T00:00:00.000Z' }], creado), true, 'cerrado, del mismo registro');
    assert.equal(desvioTratado(d, [{ abierto: false, kpiRegistroId: null, creado: '2026-12-05T00:00:00.000Z' }], creado), true, 'cerrado, creado después');
    assert.equal(desvioTratado(d, [{ abierto: false, kpiRegistroId: 'r-2026-08', creado: '2026-09-01T00:00:00.000Z' }], creado), false, 'un plan cerrado de un desvío anterior no lo trata');
    assert.equal(desvioTratado(d, [{ abierto: false, kpiRegistroId: 'r-2026-11', creado: '2026-12-03T00:00:00.000Z', ineficaz: true }], creado), false, 'cerrado y no eficaz: hace falta otro plan');
    assert.equal(desvioTratado(d, [{ abierto: true, kpiRegistroId: 'r-2026-11', creado: '2026-12-03T00:00:00.000Z', ineficaz: true }], creado), true, 'reabierto: vuelve a tratarlo');
});

test('vencimiento del compromiso', () => {
    const hoy = '2026-12-22';
    assert.deepEqual(vencimientoPlan({ fechaCompromiso: null, cerrado: false }, hoy), { estado: 'sin_fecha', dias: null, texto: 'Sin fecha' });
    assert.equal(vencimientoPlan({ fechaCompromiso: '2027-01-31', cerrado: false }, hoy).estado, 'a_tiempo');
    assert.equal(vencimientoPlan({ fechaCompromiso: '2026-12-29', cerrado: false }, hoy).texto, 'Vence en 7 días');
    assert.equal(vencimientoPlan({ fechaCompromiso: '2026-12-29', cerrado: false }, hoy).estado, 'por_vencer');
    assert.equal(vencimientoPlan({ fechaCompromiso: '2026-12-30', cerrado: false }, hoy).estado, 'a_tiempo');
    assert.equal(vencimientoPlan({ fechaCompromiso: '2026-12-23', cerrado: false }, hoy).texto, 'Vence mañana');
    assert.deepEqual(vencimientoPlan({ fechaCompromiso: '2026-12-22T00:00:00.000Z', cerrado: false }, hoy), { estado: 'por_vencer', dias: 0, texto: 'Vence hoy' });
    assert.deepEqual(vencimientoPlan({ fechaCompromiso: '2026-12-17', cerrado: false }, hoy), { estado: 'vencido', dias: -5, texto: 'Vencido hace 5 días' });
    assert.equal(vencimientoPlan({ fechaCompromiso: '2026-12-21', cerrado: false }, hoy).texto, 'Venció ayer');
    assert.deepEqual(vencimientoPlan({ fechaCompromiso: '2026-12-10', cerrado: true, fechaCierre: '2026-12-13' }, hoy), { estado: 'cerrado_tarde', dias: 3, texto: 'Cerrado con 3 días de atraso' });
    assert.equal(vencimientoPlan({ fechaCompromiso: '2026-12-10', cerrado: true, fechaCierre: '2026-12-10' }, hoy).estado, 'cerrado_a_tiempo');
    assert.equal(vencimientoPlan({ fechaCompromiso: null, cerrado: true, fechaCierre: '2026-12-10' }, hoy).texto, 'Cerrado');
});

test('eficacia sugerida con los períodos siguientes al cierre', () => {
    const registros = [r('2026-09', 'No Cumple'), r('2026-10', 'No Cumple'), r('2026-11', 'Cumple'), r('2026-12', 'Cumple')];
    // Desvío de octubre, cierre en noviembre: se miran noviembre y diciembre.
    const ok = eficaciaSugerida(registros, { claveCierre: '2026-11', claveDesvio: '2026-10' });
    assert.equal(ok.sugerencia, 'Eficaz');
    assert.deepEqual(ok.periodos.map(p => p.clave), ['2026-11', '2026-12']);
    assert.match(ok.texto, /Cumplió en los 2 períodos siguientes/);
    // Cierre en el mismo período del desvío: el registro del desvío no cuenta.
    assert.deepEqual(eficaciaSugerida(registros, { claveCierre: '2026-10', claveDesvio: '2026-10' }).periodos.map(p => p.clave), ['2026-11', '2026-12']);
    // Uno en riesgo: ineficaz.
    const mal = eficaciaSugerida([r('2026-11', 'Cumple'), r('2026-12', 'En Riesgo')], { claveCierre: '2026-11' });
    assert.equal(mal.sugerencia, 'Ineficaz');
    assert.match(mal.texto, /No se sostuvo/);
    // Faltan períodos.
    const falta = eficaciaSugerida([r('2026-12', 'Cumple')], { claveCierre: '2026-12' });
    assert.equal(falta.sugerencia, null);
    assert.equal(falta.faltan, 1);
    assert.match(falta.texto, /Falta 1 período/);
    assert.equal(eficaciaSugerida([], { claveCierre: '2026-12' }).faltan, 2);
    assert.equal(eficaciaSugerida(registros, { claveCierre: '2026-11', n: 1 }).periodos.length, 1);
});

test('avance y prioridad', () => {
    assert.equal(textoAvance(20, 60, ' Se cambió el proveedor '), 'Avance 20 % → 60 %. Se cambió el proveedor');
    assert.equal(textoAvance(60, 60, 'Sin novedades'), 'Avance 60 %. Sin novedades');
    assert.equal(estadoTrasAvance('pendiente', 10), 'en_progreso');
    assert.equal(estadoTrasAvance('pendiente', 0), 'pendiente');
    assert.equal(estadoTrasAvance('en_progreso', 50), 'en_progreso');
    assert.equal(prioridadValida('Alta'), 'alta');
    assert.equal(prioridadValida('otra'), 'media');
    assert.equal(prioridadValida(null), 'media');
});
