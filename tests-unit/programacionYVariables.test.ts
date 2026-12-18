import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularProximaEjecucion } from '@/lib/datos/programacion';
import { resolverVariables, variablesDeFecha } from '@/lib/datos/variables';

const AR = 'America/Argentina/Buenos_Aires'; // UTC-3, sin horario de verano

test('las variables de fecha usan el día de la zona del dataset', () => {
    // 18/12/2026 23:30 en Argentina = 19/12/2026 02:30 UTC.
    const ahora = new Date('2026-12-19T02:30:00Z');
    const v = variablesDeFecha({ zonaHoraria: AR, ahora });
    assert.equal(v.FECHA_ACTUAL, '2026-12-18');
    assert.equal(v.AYER, '2026-12-17');
    assert.equal(v.INICIO_MES, '2026-12-01');
    assert.equal(v.FIN_MES, '2026-12-31');
    assert.equal(v.HACE_7_DIAS, '2026-12-11');
    assert.equal(v.HACE_30_DIAS, '2026-11-18');
    assert.equal(v.INICIO_ANIO, '2026-01-01');
    // En UTC ya es el 19.
    assert.equal(variablesDeFecha({ zonaHoraria: 'UTC', ahora }).FECHA_ACTUAL, '2026-12-19');
});

test('fin de mes en febrero bisiesto y zona inválida', () => {
    const v = variablesDeFecha({ zonaHoraria: 'Zona/Inexistente', ahora: new Date('2028-02-10T15:00:00Z') });
    assert.equal(v.FIN_MES, '2028-02-29');
});

test('resuelve variables con y sin comillas, numéricas y personalizadas', () => {
    const ahora = new Date('2026-12-19T02:30:00Z');
    const sql = resolverVariables(
        `SELECT * FROM t WHERE f >= {{INICIO_MES}} AND g <= '{{FECHA_ACTUAL}}' AND m = {{MES_ACTUAL}} AND a = {{ANIO_ACTUAL}} AND s = {{SECTOR}}`,
        [{ nombre: 'SECTOR', tipo: 'personalizada', valorDefecto: "'Taller'" }],
        { zonaHoraria: AR, ahora }
    );
    assert.equal(sql, `SELECT * FROM t WHERE f >= '2026-12-01' AND g <= '2026-12-18' AND m = 12 AND a = 2026 AND s = 'Taller'`);
});

test('diario: hoy si la hora no pasó, mañana si ya pasó (en hora de Argentina)', () => {
    // 05:00 AR = 08:00 UTC
    assert.equal(calcularProximaEjecucion('Diario', '06:00', AR, new Date('2026-12-18T08:00:00Z')).toISOString(), '2026-12-18T09:00:00.000Z');
    // 06:00 AR exacto: ya no cuenta, pasa a mañana
    assert.equal(calcularProximaEjecucion('Diario', '06:00', AR, new Date('2026-12-18T09:00:00Z')).toISOString(), '2026-12-19T09:00:00.000Z');
    // 23:00 AR del 18 = 02:00 UTC del 19
    assert.equal(calcularProximaEjecucion('Diario', '23:00', AR, new Date('2026-12-18T20:00:00Z')).toISOString(), '2026-12-19T02:00:00.000Z');
});

test('semanal: domingo siguiente y nunca una fecha pasada', () => {
    // Viernes 18/12/2026 10:00 AR
    assert.equal(calcularProximaEjecucion('Semanal', '09:00', AR, new Date('2026-12-18T13:00:00Z')).toISOString(), '2026-12-20T12:00:00.000Z');
    // Domingo 20/12 08:00 AR, antes de la hora: ese mismo domingo
    assert.equal(calcularProximaEjecucion('Semanal', '09:00', AR, new Date('2026-12-20T11:00:00Z')).toISOString(), '2026-12-20T12:00:00.000Z');
    // Domingo 20/12 10:00 AR, después de la hora: el domingo siguiente (antes devolvía una fecha pasada)
    assert.equal(calcularProximaEjecucion('Semanal', '09:00', AR, new Date('2026-12-20T13:00:00Z')).toISOString(), '2026-12-27T12:00:00.000Z');
});

test('mensual: día 1 del mes siguiente', () => {
    assert.equal(calcularProximaEjecucion('Mensual', '07:30', AR, new Date('2026-12-18T13:00:00Z')).toISOString(), '2027-01-01T10:30:00.000Z');
    // 1/1 a las 06:00 AR, antes de la hora: ese mismo día
    assert.equal(calcularProximaEjecucion('Mensual', '07:30', AR, new Date('2027-01-01T09:00:00Z')).toISOString(), '2027-01-01T10:30:00.000Z');
});

test('cada hora: comienzo de la hora siguiente', () => {
    assert.equal(calcularProximaEjecucion('Cada hora', null, AR, new Date('2026-12-18T13:20:00Z')).toISOString(), '2026-12-18T14:00:00.000Z');
});

test('el resultado siempre es posterior al momento de cálculo', () => {
    const inicio = new Date('2026-12-14T00:00:00Z').getTime();
    for (const frecuencia of ['Cada hora', 'Diario', 'Semanal', 'Mensual', 'Otra']) {
        for (let h = 0; h < 24 * 8; h += 1) {
            const desde = new Date(inicio + h * 3600_000 + 7 * 60_000);
            const proxima = calcularProximaEjecucion(frecuencia, '06:00', AR, desde);
            assert.ok(proxima > desde, `${frecuencia} desde ${desde.toISOString()} dio ${proxima.toISOString()}`);
        }
    }
});
