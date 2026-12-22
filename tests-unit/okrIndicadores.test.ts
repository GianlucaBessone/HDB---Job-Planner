import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    calcularCumplimiento,
    errorDeValor,
    estadoCarga,
    explicarCumplimiento,
    formatearValor,
    parsearNumero,
    textoObjetivo,
    umbralRiesgo,
} from '@/lib/okr/indicadores';
import { claveDeRegistro, esPeriodoFuturo, etiquetaCorta, periodoDe, periodoDeClave, periodosFaltantes, periodosParaRegistrar, registroPendiente } from '@/lib/okr/periodos';

const ZONA = 'America/Argentina/Buenos_Aires';

test('cumplimiento: más es mejor (D1)', () => {
    const meta = { sentido: 'mayor', valorObjetivo: 80, valorMinimoAceptable: 70, valorMaximoEsperado: 100 };
    // Antes: 80 sobre un máximo de 100 mostraba 80 %; ahora el porcentaje es contra el objetivo.
    assert.deepEqual(calcularCumplimiento(80, meta), { estado: 'Cumple', porcentaje: 100 });
    assert.deepEqual(calcularCumplimiento(95, meta), { estado: 'Cumple', porcentaje: 118.75 });
    // El umbral de riesgo es el mínimo aceptable (antes, el 90 % fijo: 72).
    assert.equal(calcularCumplimiento(71, meta).estado, 'En Riesgo');
    assert.equal(calcularCumplimiento(69, meta).estado, 'No Cumple');
    // Sin mínimo: objetivo − 10 %.
    assert.equal(calcularCumplimiento(72, { valorObjetivo: 80 }).estado, 'En Riesgo');
    assert.equal(calcularCumplimiento(71.9, { valorObjetivo: 80 }).estado, 'No Cumple');
    // Producción: 79,77 sobre 80 con mínimo 75.
    assert.deepEqual(calcularCumplimiento(79.77, { valorObjetivo: 80, valorMinimoAceptable: 75 }), { estado: 'En Riesgo', porcentaje: 99.71 });
    // Objetivo 0.
    assert.deepEqual(calcularCumplimiento(0, { valorObjetivo: 0 }), { estado: 'Cumple', porcentaje: 100 });
    // Tope de 200 %.
    assert.equal(calcularCumplimiento(1000, { valorObjetivo: 10 }).porcentaje, 200);
    // Un mínimo mayor que el objetivo no sirve de umbral: se usa el ± 10 %.
    assert.equal(umbralRiesgo({ valorObjetivo: 80, valorMinimoAceptable: 90 }), 72);
});

test('cumplimiento: menos es mejor', () => {
    const meta = { sentido: 'menor', valorObjetivo: 2, valorMaximoEsperado: 3 };
    assert.deepEqual(calcularCumplimiento(1.5, meta), { estado: 'Cumple', porcentaje: 133.33 });
    assert.deepEqual(calcularCumplimiento(2, meta), { estado: 'Cumple', porcentaje: 100 });
    assert.deepEqual(calcularCumplimiento(2.5, meta), { estado: 'En Riesgo', porcentaje: 80 });
    assert.equal(calcularCumplimiento(4, meta).estado, 'No Cumple');
    assert.deepEqual(calcularCumplimiento(0, meta), { estado: 'Cumple', porcentaje: 100 });
    // Cero accidentes: cualquier valor mayor no cumple.
    assert.deepEqual(calcularCumplimiento(0, { sentido: 'menor', valorObjetivo: 0 }), { estado: 'Cumple', porcentaje: 100 });
    assert.deepEqual(calcularCumplimiento(1, { sentido: 'menor', valorObjetivo: 0 }), { estado: 'No Cumple', porcentaje: 0 });
    // Sin máximo: objetivo + 10 %.
    assert.equal(calcularCumplimiento(2.2, { sentido: 'menor', valorObjetivo: 2 }).estado, 'En Riesgo');
});

test('cumplimiento: dentro de un rango', () => {
    const meta = { sentido: 'rango', valorObjetivo: 20, valorMinimoAceptable: 18, valorMaximoEsperado: 22 };
    assert.deepEqual(calcularCumplimiento(18, meta), { estado: 'Cumple', porcentaje: 100 });
    assert.deepEqual(calcularCumplimiento(22, meta), { estado: 'Cumple', porcentaje: 100 });
    // Ancho 4: fuera por 0,4 o menos, en riesgo.
    assert.deepEqual(calcularCumplimiento(22.4, meta), { estado: 'En Riesgo', porcentaje: 90 });
    assert.deepEqual(calcularCumplimiento(16, meta), { estado: 'No Cumple', porcentaje: 50 });
    assert.deepEqual(calcularCumplimiento(10, meta), { estado: 'No Cumple', porcentaje: 0 });
    // Sin límites completos se mide como "más es mejor".
    assert.equal(calcularCumplimiento(20, { sentido: 'rango', valorObjetivo: 20, valorMinimoAceptable: 18 }).estado, 'Cumple');
});

test('formato y objetivo', () => {
    assert.equal(formatearValor(79.77, { tipoValor: 'porcentaje' }), '79,77 %');
    assert.equal(formatearValor(1250.5, { tipoValor: 'moneda' }), '$ 1.250,5');
    assert.equal(formatearValor(12.5, { tipoValor: 'horas' }), '12,5 h');
    assert.equal(formatearValor(3, { tipoValor: 'entero', unidadMedida: 'reclamos' }), '3 reclamos');
    assert.equal(formatearValor(95, { tipoValor: 'numero', unidadMedida: '%' }), '95 %');
    assert.equal(formatearValor(null, {}), '—');
    assert.equal(textoObjetivo({ valorObjetivo: 80 }, { tipoValor: 'porcentaje' }), '≥ 80 %');
    assert.equal(textoObjetivo({ sentido: 'menor', valorObjetivo: 2 }, { tipoValor: 'entero', unidadMedida: 'reclamos' }), '≤ 2 reclamos');
    assert.equal(textoObjetivo({ sentido: 'rango', valorObjetivo: 20, valorMinimoAceptable: 18, valorMaximoEsperado: 22 }, { unidadMedida: '°C' }), 'entre 18 y 22 °C');
    assert.equal(textoObjetivo({ sentido: 'rango', valorObjetivo: 15, valorMinimoAceptable: 10, valorMaximoEsperado: 20 }, { tipoValor: 'moneda' }), 'entre $ 10 y $ 20');
    assert.equal(explicarCumplimiento(85, { valorObjetivo: 80 }, { tipoValor: 'porcentaje' }), '85 % cumple el objetivo (≥ 80 %)');
    assert.equal(explicarCumplimiento(4, { sentido: 'menor', valorObjetivo: 2, valorMaximoEsperado: 3 }, {}), '4 pasa el objetivo (≤ 2) y el umbral de riesgo (3)');
    assert.equal(explicarCumplimiento(75, { valorObjetivo: 80, valorMinimoAceptable: 70 }, {}), '75 no llega al objetivo (≥ 80), pero está dentro del margen de riesgo (70)');
    assert.equal(explicarCumplimiento(25, { sentido: 'rango', valorObjetivo: 20, valorMinimoAceptable: 18, valorMaximoEsperado: 22 }, {}), '25 queda fuera del rango (entre 18 y 22)');
});

test('números escritos a mano', () => {
    assert.equal(parsearNumero('1,5'), 1.5);
    assert.equal(parsearNumero('1.234,5'), 1234.5);
    assert.equal(parsearNumero('1234.5'), 1234.5);
    assert.equal(parsearNumero('1.234.567'), 1234567);
    assert.equal(parsearNumero(' 80 % '), 80);
    assert.equal(parsearNumero('$ 1.200,00'), 1200);
    assert.equal(parsearNumero('-3'), -3);
    assert.equal(parsearNumero(''), null);
    assert.equal(parsearNumero('abc'), null);
    assert.equal(parsearNumero('1,2,3'), null);
    assert.equal(errorDeValor(2.5, 'entero'), 'Va sin decimales');
    assert.equal(errorDeValor(101, 'porcentaje'), 'Un porcentaje va de 0 a 100');
    assert.equal(errorDeValor(-1, 'horas'), 'Las horas no pueden ser negativas');
    assert.equal(errorDeValor(null, 'numero'), 'Escribí un número');
    assert.equal(errorDeValor(-5, 'numero'), null);
});

test('claves de período', () => {
    for (const [f, fecha, clave] of [
        ['Diario', { anio: 2026, mes: 11, dia: 18 }, '2026-11-18'],
        ['Semanal', { anio: 2026, mes: 11, dia: 18 }, '2026-W47'],
        ['Semanal', { anio: 2027, mes: 1, dia: 1 }, '2026-W53'], // 2026 tiene 53 semanas ISO
        ['Semanal', { anio: 2025, mes: 12, dia: 29 }, '2026-W01'],
        ['Mensual', { anio: 2026, mes: 11, dia: 18 }, '2026-11'],
        ['Trimestral', { anio: 2026, mes: 11, dia: 18 }, '2026-T4'],
        ['Semestral', { anio: 2026, mes: 11, dia: 18 }, '2026-S2'],
        ['Anual', { anio: 2026, mes: 11, dia: 18 }, '2026'],
    ] as const) {
        const p = periodoDe(f, fecha);
        assert.equal(p.clave, clave, `${f} ${clave}`);
        assert.deepEqual(periodoDeClave(f, clave), p, `ida y vuelta ${f} ${clave}`);
    }
    assert.equal(periodoDeClave('Semanal', '2026-W01')?.inicio, '2025-12-29');
    assert.equal(periodoDeClave('Semanal', '2025-W53'), null); // 2025 tiene 52 semanas
    assert.equal(periodoDeClave('Mensual', '2026-13'), null);
    assert.equal(periodoDeClave('Mensual', '2026-T4'), null);
    assert.equal(periodoDeClave('Diario', '2026-02-30'), null);
    assert.equal(etiquetaCorta('Mensual', periodoDe('Mensual', { anio: 2026, mes: 11, dia: 1 })), 'nov 2026');
    // Un registro sin período lo toma de su fecha.
    assert.equal(claveDeRegistro('Mensual', { periodo: null, fechaMedicion: new Date('2026-12-01T01:00:00Z') }, ZONA), '2026-11');
    assert.equal(claveDeRegistro('Mensual', { periodo: '2026-10', fechaMedicion: new Date('2026-12-01T01:00:00Z') }, ZONA), '2026-10');
});

test('períodos faltantes y pendiente por período', () => {
    const hoy = new Date('2026-12-22T15:00:00Z');
    const base = { frecuencia: 'Mensual', desde: new Date('2026-08-10T12:00:00Z'), hoy, zona: ZONA };
    // Agosto a noviembre cerrados; registrados agosto y octubre.
    assert.deepEqual(periodosFaltantes({ ...base, registrados: ['2026-08', '2026-10', '2026-12'] }).map(p => p.clave), ['2026-11', '2026-09']);
    assert.equal(registroPendiente({ ...base, registrados: ['2026-08'] })?.etiqueta, 'noviembre 2026');
    // El valor de diciembre (en curso) no cubre noviembre.
    assert.equal(registroPendiente({ ...base, registrados: ['2026-12'] })?.clave, '2026-11');
    assert.equal(registroPendiente({ ...base, registrados: ['2026-11'] }), null);
    // Alta en diciembre: noviembre no se le pide.
    assert.equal(registroPendiente({ ...base, desde: new Date('2026-12-05T12:00:00Z'), registrados: [] }), null);
    assert.equal(periodosFaltantes({ ...base, desde: null, registrados: [], maximo: 12 }).length, 12);
    const lista = periodosParaRegistrar('Mensual', hoy, ZONA, 3);
    assert.deepEqual(lista.map(p => p.clave), ['2026-12', '2026-11', '2026-10', '2026-09']);
    assert.equal(esPeriodoFuturo('Mensual', periodoDe('Mensual', { anio: 2027, mes: 1, dia: 1 }), hoy, ZONA), true);
    assert.equal(esPeriodoFuturo('Mensual', lista[0], hoy, ZONA), false);
});

test('estado de carga: manual pide el período; automático, la actualización', () => {
    const hoy = new Date('2026-12-22T15:00:00Z');
    const base = { activo: true, frecuencia: 'Mensual', desde: new Date('2026-01-10T12:00:00Z'), hoy, zona: ZONA };
    const manual = estadoCarga({ ...base, tipoRegistro: 'Manual', registrados: ['2026-10'], ultimaActualizacion: new Date('2026-11-02T12:00:00Z') });
    assert.equal(manual.pendiente?.clave, '2026-11');
    assert.equal(manual.faltantes, 10); // enero a noviembre menos octubre
    assert.equal(manual.desactualizado, null);
    // Automático actualizado el 18/12: al día aunque su registro sea del período en curso.
    const auto = estadoCarga({ ...base, tipoRegistro: 'Dataset', registrados: ['2026-12'], ultimaActualizacion: new Date('2026-12-18T13:44:00Z') });
    assert.deepEqual(auto, { pendiente: null, faltantes: 0, desactualizado: null });
    assert.equal(estadoCarga({ ...base, tipoRegistro: 'Dataset', registrados: [], ultimaActualizacion: new Date('2026-09-29T13:44:00Z') }).desactualizado?.clave, '2026-11');
    assert.deepEqual(estadoCarga({ ...base, activo: false, tipoRegistro: 'Manual', registrados: [], ultimaActualizacion: null }), { pendiente: null, faltantes: 0, desactualizado: null });
});
