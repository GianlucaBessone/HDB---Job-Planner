import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { diasHabilesEntre, esDiaHabil, esFeriado, feriadoEn, fijarFeriados, normalizarFeriados, restarDiasHabiles } from '@/lib/feriados';
import { contarDiasHabiles, finSegunDiasHabiles, siguienteDiaHabil } from '@/lib/presupuestosServicio/calculos';
import { diasHabilesSinDatos } from '@/lib/controlHorario';
import { proximaEjecucion, type Programacion } from '@/lib/datos/programacion';

const NAVIDAD = { fecha: '2026-12-25', nombre: 'Navidad', tipo: 'inamovible' };
const ANIO_NUEVO = { fecha: '2027-01-01', nombre: 'Año nuevo', tipo: 'inamovible' };
const INMACULADA = { fecha: '2026-12-08', nombre: 'Inmaculada Concepción', tipo: 'inamovible' };
const PUENTE = { fecha: '2026-12-07', nombre: 'Puente turístico', tipo: 'puente' };
const NO_LAB = { fecha: '2026-12-10', nombre: 'Día de prueba', tipo: 'nolaborable' };

afterEach(() => fijarFeriados([]));

test('sin feriados cargados, hábil es de lunes a viernes', () => {
    assert.equal(esDiaHabil('2026-12-25'), true);
    assert.equal(esDiaHabil('2026-12-26'), false);
});

test('los feriados no son hábiles; los puentes y los no laborables sí', () => {
    fijarFeriados([NAVIDAD, PUENTE, INMACULADA, NO_LAB]);
    assert.equal(esDiaHabil('2026-12-25'), false);
    assert.equal(esDiaHabil('2026-12-07'), true);
    assert.equal(esDiaHabil('2026-12-10'), true);
    assert.equal(esFeriado('2026-12-10'), false);
    assert.equal(feriadoEn('2026-12-10')?.nombre, 'Día de prueba');
    assert.equal(diasHabilesEntre('2026-12-07', '2026-12-13'), 4);
});

test('umbral de ausentismo: un fin de semana largo no suma días', () => {
    fijarFeriados([ANIO_NUEVO]);
    // lunes 4/1: los 2 días hábiles anteriores son jueves 31 y miércoles 30
    assert.equal(restarDiasHabiles('2027-01-04', 2), '2026-12-30');
    assert.equal(restarDiasHabiles('2027-01-04', 0), '2027-01-04');
});

test('plazos: el inicio y el fin sugeridos saltan los feriados', () => {
    fijarFeriados([NAVIDAD, ANIO_NUEVO]);
    assert.equal(siguienteDiaHabil('2026-12-25'), '2026-12-28');
    assert.equal(finSegunDiasHabiles('2026-12-23', 3), '2026-12-28');
    assert.equal(contarDiasHabiles('2026-12-21', '2027-01-01'), 8);
});

test('control horario: un feriado sin datos no es una posible falta', () => {
    fijarFeriados([NAVIDAD]);
    assert.deepEqual(diasHabilesSinDatos([], '2026-12-24', '2026-12-28', '2026-12-30'), ['2026-12-24', '2026-12-28']);
});

test('datasets: "primer día hábil" salta el feriado y "de lunes a viernes" no', () => {
    fijarFeriados([ANIO_NUEVO]);
    const zona = 'America/Argentina/Buenos_Aires';
    const desde = new Date('2026-12-31T12:00:00Z');
    const mensual = { tipo: 'mensual', horas: ['06:00'], regla: { modo: 'ordinal', ordinal: 1, dia: 'habil' } } as Programacion;
    assert.equal(proximaEjecucion(mensual, zona, desde)?.toISOString(), '2027-01-04T09:00:00.000Z');
    const diaria = { tipo: 'diaria', horas: ['06:00'], soloHabiles: true } as Programacion;
    assert.equal(proximaEjecucion(diaria, zona, desde)?.toISOString(), '2027-01-01T09:00:00.000Z');
});

test('normalizar: dos registros el mismo día dejan el feriado y juntan los nombres', () => {
    const r = normalizarFeriados(2026, [
        { fecha: '2026-04-03', tipo: 'inamovible', nombre: 'Viernes Santo' },
        { fecha: '2026-04-02', tipo: 'nolaborable', nombre: 'Jueves Santo' },
        { fecha: '2026-04-02', tipo: 'inamovible', nombre: 'Día del Veterano' },
    ]);
    assert.deepEqual(r, [
        { fecha: '2026-04-02', tipo: 'inamovible', nombre: 'Día del Veterano / Jueves Santo' },
        { fecha: '2026-04-03', tipo: 'inamovible', nombre: 'Viernes Santo' },
    ]);
});

test('normalizar: rechaza otro formato u otro año', () => {
    assert.throws(() => normalizarFeriados(2026, { error: 'x' }));
    assert.throws(() => normalizarFeriados(2026, [{ fecha: '2026-1-1', tipo: 'inamovible', nombre: 'x' }]));
    assert.throws(() => normalizarFeriados(2026, [{ fecha: '2025-01-01', tipo: 'inamovible', nombre: 'x' }]));
});
