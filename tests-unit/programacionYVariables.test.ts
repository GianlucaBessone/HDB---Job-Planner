import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    describirProgramacion,
    describirProgramacionLarga,
    errorProgramacion,
    leerProgramacion,
    programacionDeDataset,
    programacionDesdeLegado,
    proximaEjecucion,
    proximasEjecuciones,
    type Programacion,
} from '@/lib/datos/programacion';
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

/** La programación vieja convertida a la nueva da los mismos horarios que antes. */
function legado(frecuencia: string, hora: string | null, desde: Date): Date {
    const p = programacionDesdeLegado({ tipoEjecucion: 'Programada', frecuencia, horaEjecucion: hora });
    assert.ok(p, `sin programación para ${frecuencia}`);
    const t = proximaEjecucion(p, AR, desde);
    assert.ok(t);
    return t;
}

const iso = (fechas: Date[]) => fechas.map(f => f.toISOString());

test('legado diario: hoy si la hora no pasó, mañana si ya pasó (en hora de Argentina)', () => {
    // 05:00 AR = 08:00 UTC
    assert.equal(legado('Diario', '06:00', new Date('2026-12-18T08:00:00Z')).toISOString(), '2026-12-18T09:00:00.000Z');
    // 06:00 AR exacto: ya no cuenta, pasa a mañana
    assert.equal(legado('Diario', '06:00', new Date('2026-12-18T09:00:00Z')).toISOString(), '2026-12-19T09:00:00.000Z');
    // 23:00 AR del 18 = 02:00 UTC del 19
    assert.equal(legado('Diario', '23:00', new Date('2026-12-18T20:00:00Z')).toISOString(), '2026-12-19T02:00:00.000Z');
});

test('legado semanal: domingo siguiente y nunca una fecha pasada', () => {
    assert.equal(legado('Semanal', '09:00', new Date('2026-12-18T13:00:00Z')).toISOString(), '2026-12-20T12:00:00.000Z');
    assert.equal(legado('Semanal', '09:00', new Date('2026-12-20T11:00:00Z')).toISOString(), '2026-12-20T12:00:00.000Z');
    assert.equal(legado('Semanal', '09:00', new Date('2026-12-20T13:00:00Z')).toISOString(), '2026-12-27T12:00:00.000Z');
});

test('legado mensual y cada hora', () => {
    assert.equal(legado('Mensual', '07:30', new Date('2026-12-18T13:00:00Z')).toISOString(), '2027-01-01T10:30:00.000Z');
    assert.equal(legado('Mensual', '07:30', new Date('2027-01-01T09:00:00Z')).toISOString(), '2027-01-01T10:30:00.000Z');
    assert.equal(legado('Cada hora', null, new Date('2026-12-18T13:20:00Z')).toISOString(), '2026-12-18T14:00:00.000Z');
    // Hora inválida: 06:00. Manual: sin programación.
    assert.equal(legado('Diario', '25:00', new Date('2026-12-18T08:00:00Z')).toISOString(), '2026-12-18T09:00:00.000Z');
    assert.equal(programacionDesdeLegado({ tipoEjecucion: 'Manual', frecuencia: 'Diario', horaEjecucion: '06:00' }), null);
    // La nueva tiene prioridad sobre las columnas viejas.
    const nueva = programacionDeDataset({
        programacion: { tipo: 'semanal', dias: ['lun'], horas: ['08:00'] },
        tipoEjecucion: 'Programada', frecuencia: 'Diario', horaEjecucion: '06:00',
    });
    assert.equal(nueva?.tipo, 'semanal');
});

test('semanal con varios días: lunes, miércoles y viernes 06:00', () => {
    const p: Programacion = { tipo: 'semanal', dias: ['lun', 'mie', 'vie'], horas: ['06:00'] };
    // Lunes 21/12/2026 07:00 AR: ya pasó la del lunes.
    assert.deepEqual(iso(proximasEjecuciones(p, AR, new Date('2026-12-21T10:00:00Z'), 4)), [
        '2026-12-23T09:00:00.000Z', '2026-12-25T09:00:00.000Z', '2026-12-28T09:00:00.000Z', '2026-12-30T09:00:00.000Z',
    ]);
    assert.equal(describirProgramacion(p), 'Lun, mié y vie 06:00');
    assert.equal(describirProgramacionLarga(p, AR), 'Lunes, miércoles y viernes a las 06:00 (hora de Argentina). Desde hoy, sin fecha de fin.');
});

test('diaria de lunes a viernes 23:00 salta el fin de semana', () => {
    const p: Programacion = { tipo: 'diaria', horas: ['23:00'], soloHabiles: true };
    // Viernes 25/12/2026 23:30 AR → lunes 28/12 23:00 AR (29/12 02:00 UTC).
    assert.equal(proximaEjecucion(p, AR, new Date('2026-12-26T02:30:00Z'))?.toISOString(), '2026-12-29T02:00:00.000Z');
    assert.equal(describirProgramacion(p), 'Lun a vie 23:00');
    assert.equal(describirProgramacionLarga(p, AR), 'De lunes a viernes a las 23:00 (hora de Argentina). Desde hoy, sin fecha de fin.');
});

test('varias horas por día, ordenadas y sin repetir', () => {
    const p = leerProgramacion({ tipo: 'diaria', horas: ['18:00', '06:00', '06:00'], soloHabiles: false })!;
    assert.deepEqual(p.tipo === 'diaria' && p.horas, ['06:00', '18:00']);
    assert.deepEqual(iso(proximasEjecuciones(p, AR, new Date('2026-12-21T10:00:00Z'), 3)), [
        '2026-12-21T21:00:00.000Z', '2026-12-22T09:00:00.000Z', '2026-12-22T21:00:00.000Z',
    ]);
    assert.equal(describirProgramacion(p), 'Todos los días 06:00 y 18:00');
});

test('cada N horas dentro de una franja y solo algunos días', () => {
    const p: Programacion = { tipo: 'cada_horas', cadaHoras: 3, desde: '07:00', hasta: '19:00', dias: ['lun', 'mar', 'mie', 'jue', 'vie'] };
    // Viernes 25/12 18:00 AR: queda la de las 19:00 y después el lunes 07:00.
    assert.deepEqual(iso(proximasEjecuciones(p, AR, new Date('2026-12-25T21:00:00Z'), 3)), [
        '2026-12-25T22:00:00.000Z', '2026-12-28T10:00:00.000Z', '2026-12-28T13:00:00.000Z',
    ]);
    assert.equal(describirProgramacion(p), 'Cada 3 h de 07:00 a 19:00, lun a vie');
    const cadaHora: Programacion = { tipo: 'cada_horas', cadaHoras: 1, desde: '00:00', hasta: null, dias: ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'] };
    assert.equal(describirProgramacion(cadaHora), 'Cada hora');
    // Sin "hasta", llega hasta el final del día: cada 5 h desde 00:00 → 00, 05, 10, 15, 20.
    const cinco: Programacion = { ...cadaHora, cadaHoras: 5 };
    assert.equal(proximasEjecuciones(cinco, AR, new Date('2026-12-21T03:00:00Z'), 10).length, 10);
    assert.deepEqual(iso(proximasEjecuciones(cinco, AR, new Date('2026-12-21T22:30:00Z'), 2)), ['2026-12-21T23:00:00.000Z', '2026-12-22T03:00:00.000Z']);
});

test('mensual: día fijo, días que no existen, último día y reglas de calendario', () => {
    const dia31: Programacion = { tipo: 'mensual', regla: { modo: 'dia', dia: 31 }, horas: ['08:00'] };
    // Desde el 1/2/2027: 28/2 (febrero no tiene 31), 31/3, 30/4.
    assert.deepEqual(iso(proximasEjecuciones(dia31, AR, new Date('2027-02-01T12:00:00Z'), 3)), [
        '2027-02-28T11:00:00.000Z', '2027-03-31T11:00:00.000Z', '2027-04-30T11:00:00.000Z',
    ]);
    const dia29: Programacion = { tipo: 'mensual', regla: { modo: 'dia', dia: 29 }, horas: ['08:00'] };
    assert.equal(proximaEjecucion(dia29, AR, new Date('2028-02-01T12:00:00Z'))?.toISOString(), '2028-02-29T11:00:00.000Z');
    assert.equal(describirProgramacion(dia29), 'Día 29 de cada mes 08:00');
    assert.ok(describirProgramacionLarga(dia29, AR).includes('(o el último, si el mes es más corto)'));

    const ultimo: Programacion = { tipo: 'mensual', regla: { modo: 'dia', dia: 'ultimo' }, horas: ['22:00'] };
    assert.equal(proximaEjecucion(ultimo, AR, new Date('2026-12-21T12:00:00Z'))?.toISOString(), '2027-01-01T01:00:00.000Z');
    assert.equal(describirProgramacion(ultimo), 'Último día del mes 22:00');

    const primerLunes: Programacion = { tipo: 'mensual', regla: { modo: 'ordinal', ordinal: 1, dia: 'lun' }, horas: ['07:00'] };
    assert.deepEqual(iso(proximasEjecuciones(primerLunes, AR, new Date('2026-12-21T12:00:00Z'), 2)), [
        '2027-01-04T10:00:00.000Z', '2027-02-01T10:00:00.000Z',
    ]);
    assert.equal(describirProgramacion(primerLunes), 'Primer lunes del mes 07:00');

    const ultimoViernes: Programacion = { tipo: 'mensual', regla: { modo: 'ordinal', ordinal: 'ultimo', dia: 'vie' }, horas: ['07:00'] };
    assert.equal(proximaEjecucion(ultimoViernes, AR, new Date('2026-12-21T12:00:00Z'))?.toISOString(), '2026-12-25T10:00:00.000Z');

    // Primer día hábil de enero de 2027: el 1 es viernes. Último día hábil: el 29 (31 es domingo).
    const primerHabil: Programacion = { tipo: 'mensual', regla: { modo: 'ordinal', ordinal: 1, dia: 'habil' }, horas: ['06:00'] };
    assert.equal(proximaEjecucion(primerHabil, AR, new Date('2026-12-21T12:00:00Z'))?.toISOString(), '2027-01-01T09:00:00.000Z');
    const tercerHabil: Programacion = { tipo: 'mensual', regla: { modo: 'ordinal', ordinal: 3, dia: 'habil' }, horas: ['06:00'] };
    // Hábiles de enero de 2027: vie 1, lun 4, mar 5.
    assert.equal(proximaEjecucion(tercerHabil, AR, new Date('2026-12-21T12:00:00Z'))?.toISOString(), '2027-01-05T09:00:00.000Z');
    const ultimoHabil: Programacion = { tipo: 'mensual', regla: { modo: 'ordinal', ordinal: 'ultimo', dia: 'habil' }, horas: ['06:00'] };
    assert.equal(proximaEjecucion(ultimoHabil, AR, new Date('2027-01-02T12:00:00Z'))?.toISOString(), '2027-01-29T09:00:00.000Z');
    assert.equal(describirProgramacion(ultimoHabil), 'Último día hábil del mes 06:00');
});

test('una sola vez: futura, pasada y fuera de vigencia', () => {
    const p: Programacion = { tipo: 'una_vez', fecha: '2026-12-24', hora: '08:00' };
    assert.equal(proximaEjecucion(p, AR, new Date('2026-12-21T12:00:00Z'))?.toISOString(), '2026-12-24T11:00:00.000Z');
    assert.equal(proximaEjecucion(p, AR, new Date('2026-12-24T11:00:00Z')), null);
    assert.equal(describirProgramacion(p), 'Una vez: 24/12/2026 08:00');
    assert.equal(describirProgramacionLarga(p, AR), 'Una sola vez, el 24/12/2026 a las 08:00 (hora de Argentina).');
});

test('vigencia: empieza en la fecha de inicio y termina en la de fin (inclusive)', () => {
    const p: Programacion = { tipo: 'diaria', horas: ['06:00'], soloHabiles: false, inicio: '2027-01-10', fin: '2027-01-12' };
    assert.deepEqual(iso(proximasEjecuciones(p, AR, new Date('2026-12-21T12:00:00Z'), 10)), [
        '2027-01-10T09:00:00.000Z', '2027-01-11T09:00:00.000Z', '2027-01-12T09:00:00.000Z',
    ]);
    assert.equal(proximaEjecucion(p, AR, new Date('2027-01-12T10:00:00Z')), null);
    assert.equal(describirProgramacionLarga(p, AR), 'Todos los días a las 06:00 (hora de Argentina). Desde el 10/01/2027 hasta el 12/01/2027.');
});

test('zonas con horario de verano: la hora local se respeta en el cambio', () => {
    const p: Programacion = { tipo: 'diaria', horas: ['06:00'], soloHabiles: false };
    // Nueva York pasa a horario de verano el 14/3/2027: 06:00 local es 11:00 UTC antes y 10:00 UTC después.
    assert.deepEqual(iso(proximasEjecuciones(p, 'America/New_York', new Date('2027-03-13T00:00:00Z'), 2)), [
        '2027-03-13T11:00:00.000Z', '2027-03-14T10:00:00.000Z',
    ]);
    assert.equal(describirProgramacionLarga(p, 'America/New_York').includes('hora de Estados Unidos (Nueva York)'), true);
    assert.equal(describirProgramacionLarga(p, 'UTC').includes('(UTC)'), true);
});

test('validación: mensajes en palabras', () => {
    assert.equal(errorProgramacion({ tipo: 'semanal', dias: [], horas: ['06:00'] }), 'Elegí al menos un día');
    assert.equal(errorProgramacion({ tipo: 'diaria', horas: [], soloHabiles: false }), 'Elegí al menos una hora');
    assert.equal(errorProgramacion({ tipo: 'diaria', horas: ['6:00'] }), 'La hora debe tener el formato HH:MM');
    assert.equal(errorProgramacion({ tipo: 'cada_horas', cadaHoras: 30, desde: '07:00', dias: ['lun'] }), 'Cada 1 a 23 horas');
    assert.equal(errorProgramacion({ tipo: 'cada_horas', cadaHoras: 2, desde: '19:00', hasta: '07:00', dias: ['lun'] }), 'La hora "hasta" es anterior a la hora "desde"');
    assert.equal(errorProgramacion({ tipo: 'diaria', horas: ['06:00'], inicio: '2027-02-01', fin: '2027-01-01' }), 'La fecha de fin es anterior a la de inicio');
    assert.equal(errorProgramacion({ tipo: 'nada' }), 'Elegí cómo se repite la programación');
    assert.equal(errorProgramacion({ tipo: 'mensual', regla: { modo: 'dia', dia: 32 }, horas: ['06:00'] }), 'Día 1 a 31');
    assert.equal(errorProgramacion({ tipo: 'semanal', dias: ['lun'], horas: ['06:00'], inicio: '' }), null);
    assert.equal(leerProgramacion('Diario'), null);
});

test('el resultado siempre es posterior al momento de cálculo', () => {
    const programaciones: Programacion[] = [
        { tipo: 'cada_horas', cadaHoras: 1, desde: '00:00', hasta: null, dias: ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'] },
        { tipo: 'diaria', horas: ['06:00', '18:30'], soloHabiles: true },
        { tipo: 'semanal', dias: ['dom'], horas: ['06:00'] },
        { tipo: 'mensual', regla: { modo: 'dia', dia: 1 }, horas: ['06:00'] },
        { tipo: 'mensual', regla: { modo: 'ordinal', ordinal: 'ultimo', dia: 'habil' }, horas: ['06:00'] },
    ];
    const inicio = new Date('2026-12-14T00:00:00Z').getTime();
    for (const p of programaciones) {
        for (let h = 0; h < 24 * 8; h += 1) {
            const desde = new Date(inicio + h * 3600_000 + 7 * 60_000);
            const proxima = proximaEjecucion(p, AR, desde);
            assert.ok(proxima && proxima > desde, `${p.tipo} desde ${desde.toISOString()} dio ${proxima?.toISOString()}`);
        }
    }
});
