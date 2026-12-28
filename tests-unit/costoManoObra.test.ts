import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costoBase, factorExtraEn, margen, recargoEn, resumirManoObra, vigenteEn, type RegistroHoras, type TablaCostos } from '@/lib/manoObra/costo';

const tabla = (c: Partial<TablaCostos> = {}): TablaCostos => ({
    condiciones: new Map(), posicionActual: new Map(), posiciones: new Map(), recargosCliente: [], recargosProyecto: [], factoresExtra: [], ...c,
});
const reg = (operatorId: string, fecha: string, horas: number, c: Partial<RegistroHoras> = {}): RegistroHoras => ({ operatorId, fecha, horas, extra: false, devolucion: false, ...c });
const POS = new Map([
    ['ayudante', [{ vigenteDesde: '2026-10-01', costoHora: 5000 }, { vigenteDesde: '2026-12-01', costoHora: 6000 }]],
    ['oficial', [{ vigenteDesde: '2026-10-01', costoHora: 9000 }]],
]);

test('vigenteEn toma la última que empezó, aunque vengan desordenadas', () => {
    const filas = [{ vigenteDesde: '2026-12-01' }, { vigenteDesde: '2026-10-01' }];
    assert.equal(vigenteEn(filas, '2026-11-30')?.vigenteDesde, '2026-10-01');
    assert.equal(vigenteEn(filas, '2026-12-01')?.vigenteDesde, '2026-12-01');
    assert.equal(vigenteEn(filas, '2026-09-30'), null);
});

test('sin costo propio vale el de la posición que tenía ese día', () => {
    const t = tabla({ posiciones: POS, condiciones: new Map([['ana', [
        { vigenteDesde: '2026-10-01', categoriaId: 'ayudante', costoHora: null },
        { vigenteDesde: '2026-11-15', categoriaId: 'oficial', costoHora: null },
    ]]]) });
    assert.equal(costoBase(t, 'ana', '2026-11-14').costoHora, 5000);
    assert.equal(costoBase(t, 'ana', '2026-11-15').costoHora, 9000);
});

test('el costo propio gana sobre el de la posición', () => {
    const t = tabla({ posiciones: POS, condiciones: new Map([['ana', [{ vigenteDesde: '2026-11-01', categoriaId: 'ayudante', costoHora: 7500 }]]]) });
    assert.deepEqual(costoBase(t, 'ana', '2026-12-10'), { costoHora: 7500, origen: 'persona', categoriaId: 'ayudante', aproximado: false });
});

test('antes del primer costo usa el primero y lo marca aproximado', () => {
    const t = tabla({ posiciones: POS, posicionActual: new Map([['ana', 'ayudante']]) });
    const c = costoBase(t, 'ana', '2026-01-10');
    assert.equal(c.costoHora, 5000);
    assert.equal(c.aproximado, true);
});

test('un aumento no cambia las horas anteriores', () => {
    const t = tabla({ posiciones: POS, posicionActual: new Map([['ana', 'ayudante']]) });
    const r = resumirManoObra([reg('ana', '2026-11-30', 10), reg('ana', '2026-12-01', 10)], t, () => 0);
    assert.equal(r.costo, 110000);
    assert.equal(r.personas[0].costoHora, 5500);
});

test('el recargo del proyecto reemplaza al del cliente, también si es 0', () => {
    const cliente = [{ vigenteDesde: '2026-10-01', porcentaje: 20 }];
    assert.deepEqual(recargoEn(tabla({ recargosCliente: cliente }), '2026-11-01'), { porcentaje: 20, origen: 'cliente' });
    assert.deepEqual(recargoEn(tabla({ recargosCliente: cliente, recargosProyecto: [{ vigenteDesde: '2026-10-15', porcentaje: 0 }] }), '2026-11-01'), { porcentaje: 0, origen: 'proyecto' });
    assert.equal(recargoEn(tabla({ recargosCliente: cliente }), '2026-09-30'), null);
});

test('IFF: 20 % de recargo sobre horas normales y extras', () => {
    const t = tabla({ posiciones: POS, posicionActual: new Map([['ana', 'oficial']]), recargosCliente: [{ vigenteDesde: '2026-10-01', porcentaje: 20 }] });
    const r = resumirManoObra([reg('ana', '2026-11-03', 8), reg('ana', '2026-11-03', 2, { extra: true })], t, () => 20000);
    assert.equal(r.costo, 8 * 9000 * 1.2 + 2 * 2 * 9000 * 1.2);
    assert.equal(r.venta, 8 * 20000 + 2 * 2 * 20000);
    assert.equal(r.horas, 10);
    assert.equal(r.personas[0].costoHora, 10800);
});

test('el factor de extras es 2 si no se configuró y respeta su vigencia', () => {
    assert.equal(factorExtraEn([], '2026-11-01'), 2);
    assert.equal(factorExtraEn([{ vigenteDesde: '2026-11-01', factor: 1.5 }], '2026-10-31'), 2);
    assert.equal(factorExtraEn([{ vigenteDesde: '2026-11-01', factor: 1.5 }], '2026-11-01'), 1.5);
});

test('sin costo cargado las horas quedan avisadas, no en $0 calladas', () => {
    const r = resumirManoObra([reg('ana', '2026-11-03', 8), reg('leo', '2026-11-03', 4)], tabla({ posiciones: POS, posicionActual: new Map([['leo', 'oficial']]) }), () => 1000);
    assert.equal(r.horasSinCosto, 8);
    assert.equal(r.costo, 36000);
    assert.equal(r.personas.find((p) => p.operatorId === 'ana')?.costoHora, null);
});

test('las devoluciones no se cobran ni se costean', () => {
    const r = resumirManoObra([reg('ana', '2026-11-03', 8), reg('ana', '2026-11-04', 3, { devolucion: true })], tabla({ posiciones: POS, posicionActual: new Map([['ana', 'oficial']]) }), () => 1000);
    assert.equal(r.horas, 8);
    assert.equal(r.horasDevolucion, 3);
    assert.equal(r.venta, 8000);
    assert.equal(r.costo, 72000);
});

test('margen sobre la venta', () => {
    assert.deepEqual(margen(1000, 600), { importe: 400, porcentaje: 0.4 });
    assert.deepEqual(margen(0, 600), { importe: -600, porcentaje: null });
});
