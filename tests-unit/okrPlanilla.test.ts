import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    celdasPegadas,
    esMesFuturo,
    estadoCelda,
    mesDeClave,
    mesPredeterminado,
    mesesDeReferencia,
    periodoQueCierraEn,
    periodosDePlanilla,
} from '@/lib/okr/planilla';

const ZONA = 'America/Argentina/Buenos_Aires';
// 22/12/2026 a las 9:00 en Buenos Aires.
const HOY = new Date('2026-12-22T12:00:00Z');

test('planilla: meses de referencia', () => {
    const meses = mesesDeReferencia(HOY, ZONA, 12);
    assert.equal(meses.length, 13);
    assert.deepEqual(meses[0], { clave: '2026-12', etiqueta: 'diciembre 2026', enCurso: true });
    assert.deepEqual(meses[1], { clave: '2026-11', etiqueta: 'noviembre 2026', enCurso: false });
    assert.equal(meses[12].clave, '2025-12');
    assert.equal(mesPredeterminado(HOY, ZONA), '2026-11');
    // El 1/1 a las 0:30 en Buenos Aires (3:30 UTC) ya es enero: el predeterminado es diciembre.
    assert.equal(mesPredeterminado(new Date('2027-01-01T03:30:00Z'), ZONA), '2026-12');
    // El 31/12 a las 22:00 en Buenos Aires (1:00 UTC del 1/1) todavía es diciembre.
    assert.equal(mesPredeterminado(new Date('2027-01-01T01:00:00Z'), ZONA), '2026-11');
    assert.equal(esMesFuturo('2027-01', HOY, ZONA), true);
    assert.equal(esMesFuturo('2026-12', HOY, ZONA), false);
    assert.equal(mesDeClave('2026-13'), null);
    assert.equal(mesDeClave('2026-1'), null);
    assert.deepEqual(mesDeClave('2026-02'), { anio: 2026, mes: 2 });
});

test('planilla: el período que cierra en el mes', () => {
    assert.equal(periodoQueCierraEn('Mensual', '2026-11')?.clave, '2026-11');
    assert.equal(periodoQueCierraEn('Mensual', '2028-02')?.fin, '2028-02-29');
    assert.equal(periodoQueCierraEn('Trimestral', '2026-11'), null);
    assert.equal(periodoQueCierraEn('Trimestral', '2026-12')?.clave, '2026-T4');
    assert.equal(periodoQueCierraEn('Trimestral', '2026-03')?.clave, '2026-T1');
    assert.equal(periodoQueCierraEn('Semestral', '2026-06')?.clave, '2026-S1');
    assert.equal(periodoQueCierraEn('Semestral', '2026-09'), null);
    assert.equal(periodoQueCierraEn('Anual', '2026-12')?.clave, '2026');
    assert.equal(periodoQueCierraEn('Anual', '2026-11'), null);
    assert.equal(periodoQueCierraEn('Mensual', 'noviembre'), null);
});

test('planilla: períodos de un mensual (el del mes y los atrasados)', () => {
    const claves = (l: ReturnType<typeof periodosDePlanilla>) => l.map(p => `${p.periodo.clave}${p.atrasado ? '!' : ''}`);
    // Al día: solo noviembre (aunque ya tenga valor, para corregirlo).
    assert.deepEqual(claves(periodosDePlanilla({ frecuencia: 'Mensual', mes: '2026-11', registrados: ['2026-11', '2026-10', '2026-09'], desde: '2026-09-01' })), ['2026-11']);
    // Le faltan septiembre y octubre: van antes, como atrasados.
    assert.deepEqual(
        claves(periodosDePlanilla({ frecuencia: 'Mensual', mes: '2026-11', registrados: [], desde: '2026-09-15' })),
        ['2026-09!', '2026-10!', '2026-11']
    );
    // Creado después de que terminó el mes: no se le pide.
    assert.deepEqual(claves(periodosDePlanilla({ frecuencia: 'Mensual', mes: '2026-11', registrados: [], desde: '2026-12-05' })), []);
    // Sin fecha de alta: como mucho 12 atrasados.
    const sinDesde = periodosDePlanilla({ frecuencia: 'Mensual', mes: '2026-11', registrados: [], desde: null });
    assert.equal(sinDesde.length, 13);
    assert.equal(sinDesde[0].periodo.clave, '2025-11');
    // El mes en curso también se puede cargar.
    assert.deepEqual(claves(periodosDePlanilla({ frecuencia: 'Mensual', mes: '2026-12', registrados: ['2026-11'], desde: '2026-11-01' })), ['2026-12']);
});

test('planilla: trimestrales, anuales y frecuencias que no entran', () => {
    const claves = (l: ReturnType<typeof periodosDePlanilla>) => l.map(p => `${p.periodo.clave}${p.atrasado ? '!' : ''}`);
    // Noviembre no cierra trimestre: solo el T3 si falta.
    assert.deepEqual(claves(periodosDePlanilla({ frecuencia: 'Trimestral', mes: '2026-11', registrados: [], desde: '2026-07-01' })), ['2026-T3!']);
    assert.deepEqual(claves(periodosDePlanilla({ frecuencia: 'Trimestral', mes: '2026-11', registrados: ['2026-T3'], desde: '2026-07-01' })), []);
    // Diciembre cierra el T4.
    assert.deepEqual(claves(periodosDePlanilla({ frecuencia: 'Trimestral', mes: '2026-12', registrados: ['2026-T3'], desde: '2026-07-01' })), ['2026-T4']);
    assert.deepEqual(claves(periodosDePlanilla({ frecuencia: 'Anual', mes: '2026-12', registrados: [], desde: '2025-03-01' })), ['2025!', '2026']);
    assert.deepEqual(periodosDePlanilla({ frecuencia: 'Semanal', mes: '2026-11', registrados: [], desde: null }), []);
    assert.deepEqual(periodosDePlanilla({ frecuencia: 'Diario', mes: '2026-11', registrados: [], desde: null }), []);
});

test('planilla: estado de una celda', () => {
    const menor = { sentido: 'menor', valorObjetivo: 2, valorMinimoAceptable: null, valorMaximoEsperado: 4, tipoValor: 'entero' };
    assert.deepEqual(estadoCelda('', '', menor), { valor: null, error: null, cumplimiento: null, faltaObservacion: false });
    assert.deepEqual(estadoCelda('  ', '', menor).error, null);
    assert.equal(estadoCelda('1,5', '', menor).error, 'Va sin decimales');
    assert.equal(estadoCelda('abc', '', menor).error, 'Escribí un número');
    const cumple = estadoCelda('2', '', menor);
    assert.equal(cumple.valor, 2);
    assert.equal(cumple.cumplimiento?.estado, 'Cumple');
    assert.equal(cumple.faltaObservacion, false);
    assert.equal(estadoCelda('3', '', menor).cumplimiento?.estado, 'En Riesgo');
    // No cumple: pide observación (al menos 5 caracteres).
    assert.equal(estadoCelda('6', '', menor).faltaObservacion, true);
    assert.equal(estadoCelda('6', 'demo', menor).faltaObservacion, true);
    assert.equal(estadoCelda('6', 'Demoras de logística', menor).faltaObservacion, false);
    const porcentaje = { sentido: 'mayor', valorObjetivo: 95, valorMinimoAceptable: null, valorMaximoEsperado: null, tipoValor: 'porcentaje' };
    assert.equal(estadoCelda('101', '', porcentaje).error, 'Un porcentaje va de 0 a 100');
    assert.equal(estadoCelda('96,5 %', '', porcentaje).valor, 96.5);
    // Formato de Excel en castellano.
    assert.equal(estadoCelda('1.234,56', '', { ...porcentaje, tipoValor: 'moneda' }).valor, 1234.56);
});

test('planilla: pegar desde una planilla de cálculo', () => {
    assert.deepEqual(celdasPegadas('12'), [['12']]);
    assert.deepEqual(celdasPegadas('12\n13,5\n\n14\n'), [['12'], ['13,5'], [''], ['14']]);
    assert.deepEqual(celdasPegadas('12\r\n13\r\n'), [['12'], ['13']]);
    assert.deepEqual(celdasPegadas('12\tok\n13\tdemora'), [['12', 'ok'], ['13', 'demora']]);
});
