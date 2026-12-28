import test from 'node:test';
import assert from 'node:assert/strict';
import { armarCuenta, type FilaCuenta } from '../lib/costos/calculo';
import { alertasProyecto, avanceTareas, confianzaDatos, enPeriodo, margenPorCliente, margenReferencia, proyectarCosto, totalesPanel, type FilaPanel } from '../lib/costos/panel';

const fila = (id: string, venta: number, costo: number | null, previsto?: number | null): FilaCuenta => ({ id, label: id, venta, costo, previsto });
const conPresupuesto = (moReal: number, matReal: number) => armarCuenta([fila('mano_obra', 1000, moReal, 400), fila('materiales', 500, matReal, 300)], true);
const sinPresupuesto = armarCuenta([fila('mano_obra', 1000, 600), fila('materiales', 200, 100)]);
const base = { finalizado: false, avance: null, horas: 0, horasEstimadas: 0 };

test('avance: pesa las tareas por sus horas', () => {
    assert.equal(avanceTareas([{ horasEstimadas: 30, completada: true }, { horasEstimadas: 10, completada: false }]), 0.75);
    assert.equal(avanceTareas([]), null);
    assert.equal(avanceTareas([{ horasEstimadas: 0, completada: true }]), null);
});

test('proyección con presupuesto: la mano de obra por avance y el resto al menos lo previsto', () => {
    assert.deepEqual(proyectarCosto({ ...base, cuenta: conPresupuesto(300, 50), avance: 0.5 }), { costo: 900, metodo: 'tareas' });
    // Avance muy chico o sin tareas: lo previsto, o lo gastado si ya lo pasó
    assert.deepEqual(proyectarCosto({ ...base, cuenta: conPresupuesto(300, 350), avance: 0.05 }), { costo: 750, metodo: 'previsto' });
    assert.equal(proyectarCosto({ ...base, cuenta: conPresupuesto(500, 0) })!.costo, 800);
    // Tareas hechas sin horas cargadas: no se proyecta en $ 0
    assert.equal(proyectarCosto({ ...base, cuenta: conPresupuesto(0, 0), avance: 0.8 })!.costo, 700);
});

test('proyección sin presupuesto: por tareas o por horas estimadas, nunca menos que lo gastado', () => {
    assert.deepEqual(proyectarCosto({ ...base, cuenta: sinPresupuesto, avance: 0.5 }), { costo: 1300, metodo: 'tareas' });
    assert.deepEqual(proyectarCosto({ ...base, cuenta: sinPresupuesto, horas: 50, horasEstimadas: 100 }), { costo: 1300, metodo: 'horas' });
    assert.equal(proyectarCosto({ ...base, cuenta: sinPresupuesto, horas: 150, horasEstimadas: 100 })!.costo, 700);
    assert.equal(proyectarCosto({ ...base, cuenta: sinPresupuesto, horas: 5, horasEstimadas: 100 }), null);
    assert.equal(proyectarCosto({ ...base, cuenta: sinPresupuesto }), null);
    assert.equal(proyectarCosto({ ...base, cuenta: sinPresupuesto, finalizado: true, avance: 1 }), null);
});

test('margen de referencia: proyectado solo con presupuesto y en curso', () => {
    const c = conPresupuesto(300, 50);
    const p = proyectarCosto({ ...base, cuenta: c, avance: 0.5 });
    assert.deepEqual(margenReferencia(c, false, p), { tipo: 'proyectado', venta: 1500, costo: 900, margen: 600, porcentaje: 0.4 });
    assert.equal(margenReferencia(c, true, null)!.margen, 1150);
    const s = margenReferencia(sinPresupuesto, false, proyectarCosto({ ...base, cuenta: sinPresupuesto, avance: 0.5 }))!;
    assert.deepEqual([s.tipo, s.costo], ['a_la_fecha', 700]);
    // Sin permiso para ver la mano de obra no hay margen ni proyección
    const oculta = armarCuenta([fila('mano_obra', 1000, null, null)], true);
    assert.equal(margenReferencia(oculta, false, null), null);
    assert.equal(proyectarCosto({ ...base, cuenta: oculta, avance: 0.5 }), null);
});

test('alertas: gravedad, umbral y previsto incompleto', () => {
    const ref = (margen: number, porcentaje: number | null) => ({ tipo: 'final' as const, venta: 100, costo: 100 - margen, margen, porcentaje });
    const d = { conMovimiento: true, referencia: ref(30, 0.3), costo: 70, previsto: null, proyectado: null, horas: 10, horasPrevistas: 20, margenMinimo: 20 };
    assert.deepEqual(alertasProyecto(d), []);
    assert.deepEqual(alertasProyecto({ ...d, referencia: ref(-5, -0.05) }), ['perdida']);
    assert.deepEqual(alertasProyecto({ ...d, referencia: ref(19, 0.19) }), ['margen_bajo']);
    assert.deepEqual(alertasProyecto({ ...d, referencia: ref(20, 0.2) }), []);
    assert.deepEqual(alertasProyecto({ ...d, previsto: 60, proyectado: 90, horas: 21 }), ['supera_previsto', 'horas_excedidas']);
    assert.deepEqual(alertasProyecto({ ...d, previsto: 80, proyectado: 90 }), ['proyeccion_alta']);
    assert.deepEqual(alertasProyecto({ ...d, previsto: 80, proyectado: 82 }), []);
    assert.deepEqual(alertasProyecto({ ...d, referencia: ref(-5, null), conMovimiento: false }), []);
});

test('confianza: incompleto si falta sumar, aproximado si puede cambiar', () => {
    const f = { horasSinCosto: 0, horasSinOrden: 0, horasAMano: 0, materialesSinCosto: 0, materialesAproximados: 0, viajesSinRendir: 0, alquileresAbiertos: 0, combustibleRepetido: 0, rubrosSinCargar: [] as string[], facturasDeMas: 0, facturasRepetidas: 0, facturasSueltas: 0 };
    const d = { finalizado: false, conMovimiento: true, costoManoObraAproximado: false, faltantes: f, faltantesPrevisto: null };
    assert.equal(confianzaDatos(d).nivel, 'completo');
    assert.equal(confianzaDatos({ ...d, conMovimiento: false }).nivel, 'sin_movimiento');
    assert.equal(confianzaDatos({ ...d, faltantes: { ...f, viajesSinRendir: 1 } }).nivel, 'aproximado');
    const mixto = confianzaDatos({ ...d, costoManoObraAproximado: true, faltantes: { ...f, horasSinCosto: 8 } });
    assert.deepEqual([mixto.nivel, mixto.motivos.length, mixto.motivos[0]], ['incompleto', 2, '8 h de personas sin costo']);
    // Un alquiler cotizado sin cargar es normal en una obra en curso, no en una terminada
    const sinCargar = { ...d, faltantes: { ...f, rubrosSinCargar: ['Vehículos'] } };
    assert.equal(confianzaDatos(sinCargar).nivel, 'completo');
    assert.equal(confianzaDatos({ ...sinCargar, finalizado: true }).nivel, 'incompleto');
});

const panel = (x: Partial<FilaPanel> & { venta: number; costoRef: number }): FilaPanel => ({
    id: 'p', codigo: null, nombre: 'P', clienteId: 'c', cliente: 'C', tipo: 'obra', estado: 'activo', finalizado: false, presupuesto: null, desde: '2026-11-10', hasta: '2026-12-10',
    avance: null, horas: 10, horasPrevistas: 0, previsto: null, costo: x.costoRef, proyeccion: null, margenPrevisto: null, rubros: [], alertas: [], confianza: 'completo', motivos: [],
    referencia: { tipo: 'final', venta: x.venta, costo: x.costoRef, margen: x.venta - x.costoRef, porcentaje: null }, ...x,
});

test('totales: margen ponderado, desvío solo con presupuesto y sin los que no tienen movimiento', () => {
    const t = totalesPanel([
        panel({ venta: 1000, costoRef: 900, previsto: 700, alertas: ['margen_bajo'] }),
        panel({ venta: 100, costoRef: 20, confianza: 'incompleto' }),
        panel({ venta: 5000, costoRef: 0, previsto: 3000, confianza: 'sin_movimiento' }),
    ]);
    assert.equal(t.porcentaje, 180 / 1100);
    assert.deepEqual(t.desvio, { importe: 200, previsto: 700, proyectos: 1 });
    assert.deepEqual([t.proyectos, t.conDatos, t.completos, t.incompletos, t.conAlertas], [3, 2, 1, 1, 1]);
    assert.equal(totalesPanel([]).porcentaje, null);
});

test('margen por cliente: del que menos deja al que más', () => {
    const c = margenPorCliente([panel({ venta: 100, costoRef: 20 }), panel({ venta: 100, costoRef: 150, clienteId: 'b', cliente: 'B' }), panel({ venta: 50, costoRef: 10 })]);
    assert.deepEqual(c.map((x) => [x.cliente, x.margen, x.proyectos]), [['B', -50, 1], ['C', 120, 2]]);
});

test('período: entra si se trabajó en algún momento', () => {
    const f = { desde: '2026-11-10', hasta: '2026-12-10' };
    assert.equal(enPeriodo(f, '', ''), true);
    assert.equal(enPeriodo(f, '2026-12-01', '2026-12-31'), true);
    assert.equal(enPeriodo(f, '2026-12-11', ''), false);
    assert.equal(enPeriodo(f, '', '2026-11-09'), false);
    assert.equal(enPeriodo({ desde: null, hasta: null }, '2026-01-01', ''), false);
});
