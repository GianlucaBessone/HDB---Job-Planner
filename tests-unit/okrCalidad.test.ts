import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diasEntre, estadoVigencia, hoyEn, faltantesIso, textoFaltantes, textoVigencia, vigenciaPredeterminada } from '@/lib/okr/calidad';

const HOY = '2026-12-22';

test('vigencia de un objetivo de calidad', () => {
    assert.equal(diasEntre('2026-12-22', '2026-12-31'), 9);
    assert.equal(diasEntre('2026-12-31', '2026-12-22'), -9);
    assert.equal(diasEntre('2026-02-28', '2026-03-01'), 1);

    assert.equal(estadoVigencia(null, null, HOY).estado, 'sin_plazo');
    assert.equal(estadoVigencia('2027-01-01', null, HOY).estado, 'por_empezar');
    assert.equal(estadoVigencia('2027-01-01', '2027-12-31', HOY).estado, 'por_empezar');
    assert.deepEqual(estadoVigencia('2026-01-01', '2026-12-31', HOY), { desde: '2026-01-01', hasta: '2026-12-31', estado: 'por_vencer', dias: 9 });
    assert.equal(estadoVigencia('2026-01-01', '2027-06-30', HOY).estado, 'vigente');
    assert.deepEqual(estadoVigencia(null, '2026-12-19', HOY), { desde: null, hasta: '2026-12-19', estado: 'vencido', dias: 3 });
    assert.equal(estadoVigencia(null, HOY, HOY).estado, 'por_vencer', 'el último día todavía rige');
    assert.equal(estadoVigencia(null, '2027-01-21', HOY).estado, 'por_vencer', '30 días: por vencer');
    assert.equal(estadoVigencia(null, '2027-01-22', HOY).estado, 'vigente', '31 días: vigente');
    // Fechas con hora (como llegan de la base) se toman por su día.
    assert.equal(estadoVigencia('2026-01-01T00:00:00.000Z', '2026-12-31T00:00:00.000Z', HOY).hasta, '2026-12-31');
    assert.equal(estadoVigencia('x', 'no', HOY).estado, 'sin_plazo');

    assert.equal(textoVigencia(estadoVigencia(null, '2026-12-31', HOY)), 'Vence en 9 días');
    assert.equal(textoVigencia(estadoVigencia(null, '2026-12-23', HOY)), 'Vence mañana');
    assert.equal(textoVigencia(estadoVigencia(null, HOY, HOY)), 'Vence hoy');
    assert.equal(textoVigencia(estadoVigencia(null, '2026-12-21', HOY)), 'Venció ayer');
    assert.equal(textoVigencia(estadoVigencia(null, '2026-12-01', HOY)), 'Venció hace 21 días');
    assert.equal(textoVigencia(estadoVigencia(null, '2027-06-30', HOY)), 'Vigente');

    assert.deepEqual(vigenciaPredeterminada(HOY), { desde: '2026-01-01', hasta: '2026-12-31' });
    // 22/12 a las 01:30 UTC todavía es 21/12 en Buenos Aires.
    assert.equal(hoyEn('America/Argentina/Buenos_Aires', new Date('2026-12-22T01:30:00Z')), '2026-12-21');
    assert.equal(hoyEn('America/Argentina/Buenos_Aires', new Date('2026-12-22T03:30:00Z')), '2026-12-22');
});

test('ficha ISO 9001 6.2.2: lo que falta planificar', () => {
    const completo = { esSgi: true, accionesPrevistas: 'Capacitar', recursos: 'Horas de capacitación', responsableId: 'op1', vigenciaHasta: '2026-12-31' };
    assert.deepEqual(faltantesIso(completo), []);
    assert.deepEqual(faltantesIso({ ...completo, esSgi: false, recursos: null }), [], 'un indicador común no tiene ficha ISO');
    assert.deepEqual(faltantesIso({ ...completo, accionesPrevistas: '  ', recursos: null }), ['acciones', 'recursos']);
    assert.deepEqual(faltantesIso({ ...completo, responsableId: null, vigenciaHasta: null }), ['responsable', 'plazo']);

    assert.equal(textoFaltantes([]), '');
    assert.equal(textoFaltantes(['recursos']), 'Falta: recursos.');
    assert.equal(textoFaltantes(['acciones', 'recursos', 'plazo']), 'Falta: qué se va a hacer, recursos y plazo.');
});
