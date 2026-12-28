import test from 'node:test';
import assert from 'node:assert/strict';
import {
    claveComprobante, contrastarFacturas, esNotaDeCredito, estadoAsignacion, importeConSigno, netoFactura, pareceLaMisma, posiblesRepetidas, sugerirDestino,
    type AsignacionCuenta,
} from '../lib/costos/facturas';

const base = { tipoComprobante: 'Factura', letraComprobante: 'A', iva21: 0, iva10_5: 0, iva27: 0, percepcionesIva: 0, percepcionesIibb: 0, total: 0 };

test('netoFactura: descuenta IVA y percepciones, no los impuestos que son costo', () => {
    // 100.000 + 21.000 IVA + 3.000 percepciones + 2.000 no gravado
    assert.equal(netoFactura({ ...base, iva21: 21000, percepcionesIibb: 2000, percepcionesIva: 1000, total: 126000 }), 102000);
    assert.equal(netoFactura({ ...base, iva21: 2100, iva10_5: 1050, total: 23150 }), 20000);
});

test('netoFactura: en B y C el IVA no se recupera, aunque esté informado', () => {
    assert.equal(netoFactura({ ...base, letraComprobante: 'B', iva21: 21000, total: 121000 }), 121000);
    assert.equal(netoFactura({ ...base, letraComprobante: '', tipoComprobante: 'Factura C', total: 5000 }), 5000);
    assert.equal(netoFactura({ ...base, letraComprobante: '', tipoComprobante: 'Ticket', total: 900 }), 900);
});

test('netoFactura: con importes imposibles usa el total, y siempre es positivo', () => {
    assert.equal(netoFactura({ ...base, iva21: 5000, total: 1000 }), 1000);
    assert.equal(netoFactura({ ...base, iva21: -21, total: -121 }), 100);
});

test('nota de crédito: resta', () => {
    assert.equal(esNotaDeCredito({ tipoComprobante: 'Nota de Crédito' }), true);
    assert.equal(esNotaDeCredito({ tipoComprobante: 'NOTA DE CREDITO A' }), true);
    assert.equal(esNotaDeCredito({ tipoComprobante: 'Factura' }), false);
    assert.equal(importeConSigno({ tipoComprobante: 'Nota de Crédito' }, 50), -50);
    assert.equal(importeConSigno({ tipoComprobante: null }, 50), 50);
});

test('estadoAsignacion', () => {
    assert.equal(estadoAsignacion(100, []), 'sin_asignar');
    assert.equal(estadoAsignacion(100, [{ modo: 'suma', importe: 60 }]), 'parcial');
    assert.equal(estadoAsignacion(100, [{ modo: 'suma', importe: 60 }, { modo: 'general', importe: 39.5 }]), 'asignada');
    assert.equal(estadoAsignacion(100, [{ modo: 'general', importe: 100 }]), 'general');
});

const a = (d: Partial<AsignacionCuenta>): AsignacionCuenta => ({ modo: 'respalda', rubro: null, proyectoCostoId: null, viajeId: null, importe: 0, ...d });

test('contrastarFacturas: compara contra lo cargado y suma varias facturas', () => {
    const cargas = [{ id: 'elev', total: 90000, enCurso: false }, { id: 'abierto', total: 50000, enCurso: true }, { id: 'sola', total: 10, enCurso: false }];
    const c = contrastarFacturas([
        a({ proyectoCostoId: 'elev', importe: 60000 }), a({ proyectoCostoId: 'elev', importe: 45000 }),
        a({ proyectoCostoId: 'abierto', importe: 30000 }),
        a({ viajeId: 'v', importe: 800 }),
        a({ rubro: 'materiales', importe: 7000 }),
        a({ modo: 'suma', rubro: 'materiales', importe: 999999 }),
    ], cargas, [{ id: 'v', total: 1000 }], 5000);
    assert.deepEqual(c.cargas.elev, { facturado: 105000, cargado: 90000, diferencia: 15000, estado: 'de_mas' });
    // Un alquiler en curso se factura por partes: no es una diferencia
    assert.equal(c.cargas.abierto.estado, 'parcial');
    assert.equal('sola' in c.cargas, false);
    assert.equal(c.viajes.v.estado, 'parcial');
    assert.deepEqual(c.materiales, { facturado: 7000, cargado: 5000, diferencia: 2000, estado: 'de_mas' });
});

test('contrastarFacturas: hasta 1 % coincide; una nota de crédito descuenta', () => {
    const uno = (importes: number[], total = 100000) => contrastarFacturas(importes.map((importe) => a({ proyectoCostoId: 'x', importe })), [{ id: 'x', total, enCurso: false }], [], 0).cargas.x.estado;
    assert.equal(uno([100900]), 'coincide');
    assert.equal(uno([98000]), 'de_menos');
    assert.equal(uno([120000, -20000]), 'coincide');
});

test('claveComprobante: ignora el punto de venta y los ceros', () => {
    assert.equal(claveComprobante('FA 0003-00012345'), '12345');
    assert.equal(claveComprobante('12345'), '12345');
    assert.equal(claveComprobante('0001'), null);
    assert.equal(claveComprobante('remito'), null);
    assert.equal(claveComprobante(null), null);
});

test('pareceLaMisma: manda el número; sin número, el proveedor', () => {
    const f = { proveedorId: 'p', numeroComprobante: '00012345' };
    assert.equal(pareceLaMisma(f, { proveedorId: null, comprobante: 'A 3-12345' }), true);
    assert.equal(pareceLaMisma(f, { proveedorId: 'p', comprobante: '99999' }), false);
    assert.equal(pareceLaMisma(f, { proveedorId: 'p', comprobante: null }), true);
    assert.equal(pareceLaMisma(f, { proveedorId: null, comprobante: null }), false);
});

test('sugerirDestino: comprobante, viaje, orden de compra y proveedor, en ese orden', () => {
    const f = { proveedorId: 'p', numeroComprobante: '777', neto: 100, conOrdenDeCompra: false };
    const carga = (id: string, d = {}) => ({ id, proveedorId: 'p', comprobante: null, total: 100, conFactura: false, ...d });
    assert.deepEqual(sugerirDestino(f, [carga('prov'), carga('num', { comprobante: '777' })], []), { tipo: 'carga', id: 'num' });
    assert.deepEqual(sugerirDestino(f, [carga('prov')], [{ id: 'v', comprobantes: ['0777'] }]), { tipo: 'viaje', id: 'v' });
    assert.deepEqual(sugerirDestino({ ...f, conOrdenDeCompra: true }, [carga('prov')], []), { tipo: 'materiales' });
    // Entre varias del proveedor, la de importe más parecido; las que ya tienen factura no se proponen
    assert.deepEqual(sugerirDestino(f, [carga('lejos', { total: 500 }), carga('cerca', { total: 110 }), carga('usada', { conFactura: true })], []), { tipo: 'carga', id: 'cerca' });
    assert.equal(sugerirDestino(f, [carga('otro', { proveedorId: 'z' })], []), null);
});

test('posiblesRepetidas: solo las sumadas que se parecen a algo sin respaldo', () => {
    const f = { proveedorId: 'p', numeroComprobante: '777' };
    const c = { id: 'c', proveedorId: 'p', comprobante: null };
    assert.equal(posiblesRepetidas([f], [c], [], new Set()), 1);
    assert.equal(posiblesRepetidas([f], [c], [], new Set(['c'])), 0);
    assert.equal(posiblesRepetidas([f], [], ['0003-00000777'], new Set()), 1);
    assert.equal(posiblesRepetidas([], [c], ['777'], new Set()), 0);
});
