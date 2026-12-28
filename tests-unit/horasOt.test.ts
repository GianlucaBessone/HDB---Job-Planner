import test from 'node:test';
import assert from 'node:assert/strict';
import { conRegistradas, horasSinRegistro, ordenDeRegistro, ventaConOrdenes, type RegistroVenta } from '../lib/ot/horas';

test('horas de la orden: el ajuste se conserva cuando cambia lo registrado', () => {
    const ajustada = { horas: 6, horasRegistradas: 10, motivoAjuste: 'Retrabajo' };
    assert.deepEqual(conRegistradas(ajustada, 18), { horas: 14, horasRegistradas: 18, motivoAjuste: 'Retrabajo' });
    assert.deepEqual(conRegistradas(ajustada, 18, true), { horas: 18, horasRegistradas: 18, motivoAjuste: null });
    // Nunca se cobran horas negativas
    assert.equal(conRegistradas(ajustada, 2).horas, 0);
    assert.deepEqual(conRegistradas({ horas: 10, horasRegistradas: 10, motivoAjuste: null }, 12), { horas: 12, horasRegistradas: 12, motivoAjuste: null });
});

test('orden de un registro', () => {
    assert.equal(ordenDeRegistro({ ordenTrabajoId: 'x', sinOrdenTrabajo: false }), 'en_ot');
    assert.equal(ordenDeRegistro({ ordenTrabajoId: null, sinOrdenTrabajo: true }), 'sin_ot');
    assert.equal(ordenDeRegistro({ ordenTrabajoId: null, sinOrdenTrabajo: false }), 'sin_elegir');
});

const reg = (operatorId: string, horas: number, orden: RegistroVenta['orden'], d: Partial<RegistroVenta> = {}): RegistroVenta => ({ operatorId, horas, extra: false, devolucion: false, orden, ...d });

test('venta: la orden manda y las horas de afuera van a su valor hora', () => {
    const v = ventaConOrdenes(
        [reg('a', 8, 'en_ot'), reg('a', 2, 'sin_ot'), reg('b', 4, 'sin_elegir'), reg('b', 1, 'sin_ot', { extra: true }), reg('b', 5, 'sin_ot', { devolucion: true })],
        [{ operatorId: 'a', horas: 6, horasRegistradas: 8, importe: 600 }],
        () => 100, 2
    );
    assert.equal(v.enOt, 600);
    assert.equal(v.fueraDeOt, 200 + 400 + 200);
    assert.equal(v.venta, 1400);
    assert.equal(v.horasFuera, 7);
    assert.equal(v.horasAMano, 0);
});

test('venta: las horas cargadas a mano en la orden no se cobran dos veces', () => {
    const v = ventaConOrdenes([reg('a', 50, 'sin_elegir'), reg('a', 3, 'sin_ot')], [{ operatorId: 'a', horas: 54, horasRegistradas: 0, importe: 5400 }, { operatorId: 'z', horas: 5, horasRegistradas: 0, importe: 500 }], () => 100, 2);
    assert.equal(v.horasAMano, 50);
    assert.equal(v.venta, 5400 + 500 + 300);
    // Si se registró más de lo cargado a mano, el resto sigue pendiente de cobro
    const mas = ventaConOrdenes([reg('a', 60, 'sin_elegir')], [{ operatorId: 'a', horas: 54, horasRegistradas: 0, importe: 5400 }], () => 100, 2);
    assert.equal(mas.fueraDeOt, 600);
});

test('órdenes de servicio: avisa solo por las horas de esta orden sin registro', () => {
    assert.deepEqual(horasSinRegistro([{ operadorId: 'a', horas: 8 }], [], [{ operadorId: 'a', horas: 8 }]), []);
    assert.deepEqual(horasSinRegistro([{ operadorId: 'a', horas: 8 }], [{ operadorId: 'a', horas: 6 }], [{ operadorId: 'a', horas: 8 }]), [{ operadorId: 'a', enEsta: 8, otras: 6, registro: 8, faltan: 6 }]);
    assert.equal(horasSinRegistro([{ operadorId: 'a', horas: 2 }], [{ operadorId: 'a', horas: 30 }], [])[0].faltan, 2);
    assert.deepEqual(horasSinRegistro([{ operadorId: '', horas: 5 }], [], []), []);
});
