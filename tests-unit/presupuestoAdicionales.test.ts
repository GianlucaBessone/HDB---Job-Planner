import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularPresupuesto, OPCIONES_DOCUMENTO_DEFECTO, type NivelDocumento } from '../lib/presupuestosServicio/calculos';
import { armarDocumento, TITULO_ADICIONALES } from '../lib/presupuestosServicio/documento';
import { costoAdicionales, lineasDeViaje, precioDesdeCosto } from '../lib/presupuestosServicio/adicionales';
import { armarCuenta } from '../lib/costos/calculo';
import { costoDePosicion } from '../lib/manoObra/costo';
import { TARIFA_INICIAL } from '../lib/viajes';

const linea = (horas: number, valorHora: number) => ({ categoriaNombre: 'Oficial', modo: 'costo' as const, horas, valorHora, importe: 0, ivaPorcentaje: 21 });
const tareas = [{ descripcion: 'Montaje', etiqueta: null, manoObra: [linea(10, 12100)] }];
const materiales = [{ sku: 'A', descripcion: 'Cable', unidad: 'M', cantidad: 10, precioUnitario: 1210, ivaPorcentaje: 21 }];
const ad = (rubro: string, cantidad: number, precioUnitario: number, unidad = 'dia') => ({ rubro, descripcion: `Ítem ${rubro}`, unidad, cantidad, precioUnitario, ivaPorcentaje: 21 });

test('los adicionales suman al total, con IVA incluido y con descuento', () => {
    const r = calcularPresupuesto({ ivaDiscriminado: false, tareas, materiales, adicionales: [ad('equipo', 3, 121000), ad('viatico', 2, 0)] });
    assert.equal(r.subtotalAdicionales, 363000);
    assert.equal(r.total, 121000 + 12100 + 363000);
    assert.equal(r.netoAdicionales, 300000);
    assert.deepEqual(r.netoRubros, { equipo: 300000 });
    assert.equal(r.netoManoObra + r.netoMateriales + r.netoAdicionales, r.neto);

    const d = calcularPresupuesto({ ivaDiscriminado: true, descuentoPorcentaje: 10, tareas, materiales, adicionales: [ad('equipo', 3, 100000), ad('vehiculo', 100, 500, 'km')] });
    assert.deepEqual(d.netoRubros, { equipo: 270000, vehiculo: 45000 });
    assert.equal(d.netoManoObra + d.netoMateriales + d.netoAdicionales, d.neto);
});

test('sin adicionales, el cálculo es el de siempre', () => {
    const a = calcularPresupuesto({ ivaDiscriminado: true, descuentoPorcentaje: 5, tareas, materiales });
    const b = calcularPresupuesto({ ivaDiscriminado: true, descuentoPorcentaje: 5, tareas, materiales, adicionales: [] });
    assert.deepEqual(a, b);
    assert.equal(a.netoAdicionales, 0);
    assert.equal(a.neto, 126445); // (121.000 + 12.100) × 0,95
});

test('el documento muestra lo que se cobra y nunca lo interno', () => {
    const version = {
        version: 1, alcance: null, condiciones: null, fechaInicioTentativa: null, fechaFinTentativa: null, operariosSimultaneos: 1, validezDias: 15, listaPrecioNombre: null,
        ivaDiscriminado: true, descuentoPorcentaje: 10, tareas, materiales,
        adicionales: [{ ...ad('equipo', 3, 100000), costoUnitario: 777 }, { ...ad('vehiculo', 100, 0, 'km'), descripcion: 'Hilux interna', costoUnitario: 888 }, ad('subcontrato', 1, 50000, 'total')],
    };
    const doc = (nivel: NivelDocumento) => armarDocumento(version, { ...OPCIONES_DOCUMENTO_DEFECTO, nivel });
    for (const n of [1, 2, 3, 4] as const) {
        const texto = JSON.stringify(doc(n));
        assert.ok(!/interna|777|888/.test(texto), `nivel ${n}`);
        assert.equal(doc(n).totales[0].importe, 121000 + 12100 + 350000);
    }
    const s = doc(1).secciones.find((x) => x.titulo === TITULO_ADICIONALES)!;
    assert.deepEqual(s.filas.map((f) => [f.cantidad, f.unidad, f.unitario, f.importe]), [[3, 'días', 100000, 300000], [null, null, 50000, 50000]]);
    assert.equal(doc(2).secciones.find((x) => x.titulo === TITULO_ADICIONALES)!.columnas.unitario, false);
    assert.equal(doc(3).resumen.find((x) => x.descripcion === TITULO_ADICIONALES)!.importe, 350000);
    assert.equal(doc(4).resumen.length, 0);
});

test('el costo previsto informa las líneas sin costo en vez de sumar $ 0', () => {
    const c = costoAdicionales([{ rubro: 'equipo', cantidad: 3, costoUnitario: 90000 }, { rubro: 'vehiculo', cantidad: 100, costoUnitario: null }, { rubro: 'viatico', cantidad: 2, costoUnitario: 24000 }]);
    assert.equal(c.porRubro.equipo, 270000);
    assert.equal(c.porRubro.viatico, 48000);
    assert.equal(c.sinCosto, 1);
});

test('el precio sale del costo más el recargo, con o sin IVA según la lista', () => {
    assert.equal(precioDesdeCosto(1000, 20, 21, true), 1200);
    assert.equal(precioDesdeCosto(1000, 20, 21, false), 1452);
});

test('el viaje arma traslados, comidas y hotel con los valores de referencia', () => {
    const l = lineasDeViaje(TARIFA_INICIAL, { personas: 3, dias: 5, noches: 4, viajes: 2, medioTransporte: 'vehiculo_nafta', kmIda: 100, idaYVuelta: true, desayuno: false, comidasPorDia: 2, lugarComidas: 'viaje', hoteleria: true });
    assert.deepEqual(l.map((x) => [x.unidad, x.cantidad, x.costoUnitario]), [['km', 400, 380], ['unidad', 15, 48000], ['unidad', 12, 25000]]);
    assert.deepEqual(lineasDeViaje(TARIFA_INICIAL, { personas: 1, dias: 1, noches: 0, viajes: 1, medioTransporte: null, kmIda: 50, idaYVuelta: true, desayuno: false, comidasPorDia: 0, lugarComidas: 'viaje', hoteleria: true }), []);
});

test('la cuenta compara el costo previsto con el real y lo oculta si falta permiso', () => {
    const filas = [{ id: 'mano_obra', label: '', venta: 1000, costo: 700, previsto: 600 }, { id: 'equipo', label: '', venta: null, costo: 100, previsto: 50 }];
    const c = armarCuenta(filas, true);
    assert.deepEqual(c.previsto, { costo: 650, margen: { importe: 350, porcentaje: 0.35 } });
    assert.equal(c.margen!.importe, 200);
    assert.equal(armarCuenta([{ ...filas[0], costo: null, previsto: null }, filas[1]], true).previsto, null);
    assert.equal(armarCuenta(filas).previsto, null);
});

test('la posición se cotiza con el costo que regía; antes del primero usa el primero', () => {
    const t = { posiciones: new Map([['of', [{ vigenteDesde: '2026-10-01', costoHora: 100 }, { vigenteDesde: '2026-12-01', costoHora: 130 }]]]) };
    assert.equal(costoDePosicion(t, 'of', '2026-11-15'), 100);
    assert.equal(costoDePosicion(t, 'of', '2026-12-15'), 130);
    assert.equal(costoDePosicion(t, 'of', '2026-01-01'), 100);
    assert.equal(costoDePosicion(t, 'ay', '2026-12-15'), null);
});
