import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    calcularLiquidacion, causaANovedad, controlAutomatico, controlDia, diasHabilesSinDatos, filaVacia, horasPorProyecto,
    type ControlHorarioRow, type TramoDia,
} from '@/lib/controlHorario';
import { hojasControlHorario } from '@/lib/controlHorarioExcel';
import { columnaExcel, partesLibro } from '@/lib/excelEstilos';

const LUNES = '2026-12-07';
const tramo = (ingreso: string, egreso: string, horas: number, extra = false, proyecto = 'Obra A', cliente = 'Cliente 1'): TramoDia =>
    ({ ingreso, egreso, horas, extra, proyecto, projectId: proyecto, cliente });
const dia = (tramos: TramoDia[], cambios: Partial<ControlHorarioRow> = {}, fecha = LUNES): ControlHorarioRow => ({
    ...filaVacia('op1', 'Ana', fecha),
    registro: tramos.length ? {
        ingreso: tramos[0].ingreso, egreso: tramos[tramos.length - 1].egreso,
        horas: tramos.reduce((a, t) => a + t.horas, 0), horasExtra: tramos.filter(t => t.extra).reduce((a, t) => a + t.horas, 0),
        registros: tramos.length, causas: [], novedades: [], tramos,
    } : null,
    ...cambios,
});
const gps = (ingreso: string, egreso: string, horas: number) => ({ ingreso, egreso, horas, fichadas: 1, abierta: false, tramos: [tramo(ingreso, egreso, horas)] });
const ajuste = (horaIngreso: string, horaEgreso: string, horas: number, horasExtra: number | null) =>
    ({ horaIngreso, horaEgreso, horas, horasExtra, tramos: null, observacion: null, ajustadoPorNombre: 'Jefe', updatedAt: '' });
const novedad = (tipo: any, horasPagables: number) => ({ tipo, horasPagables, observacion: null, marcadoPorNombre: 'Jefe', updatedAt: '' });
const soloCausa = (causa: string, tipo: any, horas = 0) =>
    ({ ingreso: null, egreso: null, horas: 0, horasExtra: 0, registros: 1, causas: [], tramos: [], novedades: [{ causa, tipo, horas }] });

test('sin control valen las horas normales y extra del registro', () => {
    const c = controlDia(dia([tramo('08:00', '17:00', 9), tramo('17:00', '19:00', 2, true)]));
    assert.deepEqual([c.controlado, c.normales, c.extra, c.pagables], [false, 9, 2, 11]);
});

test('el control manda sobre el registro, también en las extra', () => {
    const c = controlDia(dia([tramo('08:00', '17:00', 9), tramo('17:00', '19:00', 2, true)], { ajuste: ajuste('08:00', '18:00', 10, 1) }));
    assert.deepEqual([c.controlado, c.normales, c.extra, c.pagables], [true, 9, 1, 10]);
    // Un ajuste viejo, sin extra guardadas, usa las del registro
    assert.equal(controlDia(dia([tramo('17:00', '19:00', 2, true)], { ajuste: ajuste('17:00', '18:00', 1, null) })).extra, 1);
});

test('falta y permiso no pagan; carpeta médica propone la jornada de 9 h aunque se haya cargado otra cosa', () => {
    assert.equal(controlDia(dia([], { novedad: novedad('falta', 0) })).pagables, 0);
    assert.equal(controlDia(dia([], { registro: soloCausa('Permiso', 'permiso') })).pagables, 0);
    assert.equal(controlDia(dia([], { registro: soloCausa('Carpeta Médica', 'carpeta_medica', 6) })).pagables, 9);
    assert.equal(controlDia(dia([], { novedad: novedad('carpeta_medica', 4.5) })).pagables, 4.5);
});

test('trabajar en vacaciones o con carpeta médica no paga dos veces la jornada', () => {
    assert.equal(controlDia(dia([tramo('08:00', '17:00', 9)], { vacaciones: true })).pagables, 9);
    assert.equal(controlDia(dia([tramo('08:00', '12:00', 4)], { vacaciones: true })).pagables, 9);
    assert.equal(controlDia(dia([], { vacaciones: true }, '2026-12-05')).pagables, 0);
});

test('causas del registro', () => {
    assert.equal(causaANovedad('Carpeta Médica'), 'carpeta_medica');
    assert.equal(causaANovedad('Falta'), 'falta');
    assert.equal(causaANovedad('Permiso'), 'permiso');
    assert.equal(causaANovedad('Administrativo'), null);
});

test('el control en bloque solo toma días sin nada que revisar y no cambia las horas', () => {
    const ok = dia([tramo('08:00', '17:00', 9)], { gps: gps('08:03', '17:01', 8.97) });
    assert.deepEqual(controlAutomatico(ok)?.tramos, [{ ingreso: '08:00', egreso: '17:00' }]);
    assert.equal(controlAutomatico(dia([tramo('08:00', '17:00', 9)])), null, 'sin fichada');
    assert.equal(controlAutomatico(dia([tramo('08:00', '17:00', 9)], { gps: gps('08:30', '17:00', 8.5) })), null, 'con diferencia');
    assert.equal(controlAutomatico(dia([tramo('08:00', '17:00', 8.9)], { gps: gps('08:00', '17:00', 9) })), null, 'las horas no salen del horario');
    assert.equal(controlAutomatico({ ...ok, ajuste: ajuste('08:00', '17:00', 9, 0) }), null, 'ya controlado');
    assert.equal(controlAutomatico(dia([], { vacaciones: true }))?.novedad?.horasPagables, 9);
});

test('la suma por proyecto coincide con las horas controladas', () => {
    const rows = [
        dia([tramo('08:00', '12:00', 4), tramo('12:00', '17:00', 5, false, 'Obra B', 'Cliente 2'), tramo('17:00', '19:00', 2, true)], { ajuste: ajuste('08:00', '18:00', 10, 1) }),
        dia([], { gps: gps('08:00', '17:00', 9), ajuste: ajuste('08:00', '17:00', 9, 0) }, '2026-12-08'),
        dia([], { ajuste: ajuste('08:00', '12:00', 4, 0) }, '2026-12-09'),
    ];
    const t = calcularLiquidacion(rows);
    const p = horasPorProyecto(rows);
    const suma = (k: 'controladasNormales' | 'controladasExtra') => p.reduce((a, x) => a + x[k], 0);
    assert.ok(Math.abs(suma('controladasNormales') - t.normales) < 0.03);
    assert.ok(Math.abs(suma('controladasExtra') - t.extra) < 0.03);
    assert.equal(t.trabajadas, 23);
});

test('días hábiles sin datos: no cuenta fines de semana ni días que no pasaron', () => {
    assert.deepEqual(diasHabilesSinDatos([dia([tramo('08:00', '17:00', 9)])], '2026-12-04', '2026-12-10', '2026-12-09'), ['2026-12-04', '2026-12-08']);
});

test('Excel: hojas separadas, totales iguales a la liquidación y texto escapado', () => {
    const rows = [dia([tramo('08:00', '17:00', 9, false, 'Obra <A> & B'), tramo('17:00', '19:00', 2, true)]), dia([], { novedad: novedad('falta', 0) }, '2026-12-08')];
    const hojas = hojasControlHorario(rows, { from: '2026-12-01', to: '2026-12-15' }, 'Admin', new Date('2026-12-16T12:00:00Z'));
    assert.deepEqual(hojas.map(h => h.nombre), ['Liquidación', 'Detalle por día', 'Novedades', 'Proyectos y clientes']);
    const total = hojas[0].filas.at(-1)!.map((c: any) => c?.v);
    assert.deepEqual(total.slice(1, 8), [9, 2, 0, 0, 0, 11, 1]);
    const partes = partesLibro(hojas);
    assert.ok(partes['xl/worksheets/sheet2.xml'].includes('Obra &lt;A&gt; &amp; B'));
    assert.equal(columnaExcel(27), 'AB');
});
