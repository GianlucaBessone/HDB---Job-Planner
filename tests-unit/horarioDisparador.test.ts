import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conHoraSiguiente, HORA_UTC_SIN_PROGRAMACIONES, horasUtcDeLlamado, MINUTO_LLAMADO } from '@/lib/datos/horarioDisparador';
import { disparadorAtrasado } from '@/lib/datos/latidoCron';
import { proximasEjecuciones, type Programacion } from '@/lib/datos/programacion';

const AR = 'America/Argentina/Buenos_Aires'; // UTC-3, sin horario de verano
const AHORA = new Date('2026-12-30T12:00:00Z');
const ds = (programacion: Programacion, zonaHoraria: string | null = AR) => ({ programacion, zonaHoraria });
const diaria = (...horas: string[]): Programacion => ({ tipo: 'diaria', horas, soloHabiles: false });

test('llama solo a las horas programadas, en UTC y sin repetir', () => {
    const horas = horasUtcDeLlamado([
        ds({ tipo: 'semanal', dias: ['dom'], horas: ['09:00'] }),
        ds({ tipo: 'mensual', regla: { modo: 'dia', dia: 'ultimo' }, horas: ['07:00'] }),
        ds(diaria('09:00')),
    ], AHORA);
    assert.deepEqual(horas, [10, 12]);
});

test('una hora con minutos se toma en el llamado siguiente, también al cruzar la medianoche', () => {
    assert.deepEqual(horasUtcDeLlamado([ds(diaria('09:30'))], AHORA), [13]);
    assert.deepEqual(horasUtcDeLlamado([ds(diaria('20:45'))], AHORA), [0]);
    assert.deepEqual(horasUtcDeLlamado([ds(diaria('09:02'))], AHORA), [12]);
});

test('cada N horas usa la franja, y cada hora todo el día llama las 24', () => {
    const cada = (cadaHoras: number, desde: string, hasta: string | null): Programacion => ({ tipo: 'cada_horas', cadaHoras, desde, hasta, dias: ['lun'] });
    assert.deepEqual(horasUtcDeLlamado([ds(cada(3, '07:00', '19:00'))], AHORA), [10, 13, 16, 19, 22]);
    assert.equal(horasUtcDeLlamado([ds(cada(1, '00:00', null))], AHORA).length, 24);
});

test('sin programaciones queda un llamado por día', () => {
    assert.deepEqual(horasUtcDeLlamado([], AHORA), [HORA_UTC_SIN_PROGRAMACIONES]);
    assert.deepEqual(horasUtcDeLlamado([{ programacion: null, zonaHoraria: AR }], AHORA), [HORA_UTC_SIN_PROGRAMACIONES]);
});

test('todas las ejecuciones de un año tienen un llamado dentro de la hora, con y sin horario de verano', () => {
    for (const zona of [AR, 'America/Santiago', 'Europe/Madrid', 'Asia/Kolkata', 'UTC']) {
        const p = diaria('00:00', '07:15', '18:00');
        const horas = horasUtcDeLlamado([ds(p, zona)], AHORA);
        for (const t of proximasEjecuciones(p, zona, AHORA, 3 * 365)) {
            const llamado = new Date(t);
            llamado.setUTCMinutes(MINUTO_LLAMADO, 0, 0);
            if (llamado < t) llamado.setUTCHours(llamado.getUTCHours() + 1);
            assert.ok(horas.includes(llamado.getUTCHours()), `${zona} ${t.toISOString()} sin llamado (${horas})`);
        }
    }
});

test('lo pospuesto suma la hora siguiente', () => {
    assert.deepEqual(conHoraSiguiente([10], AHORA), [10, 13]);
    assert.deepEqual(conHoraSiguiente([13], AHORA), [13]);
    assert.deepEqual(conHoraSiguiente([10], new Date('2026-12-30T23:02:00Z')), [0, 10]);
});

test('el disparador está atrasado si nunca llamó o hay una ejecución vencida sin tomar', () => {
    const haceUnDia = new Date('2026-12-29T12:00:00Z');
    assert.equal(disparadorAtrasado(null, null, AHORA), true);
    assert.equal(disparadorAtrasado(haceUnDia, new Date('2027-01-03T12:00:00Z'), AHORA), false);
    assert.equal(disparadorAtrasado(haceUnDia, null, AHORA), false);
    assert.equal(disparadorAtrasado(haceUnDia, new Date('2026-12-30T11:00:00Z'), AHORA), false);
    assert.equal(disparadorAtrasado(haceUnDia, new Date('2026-12-30T09:00:00Z'), AHORA), true);
});
