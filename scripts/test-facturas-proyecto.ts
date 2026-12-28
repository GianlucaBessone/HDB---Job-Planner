/**
 * Integración: facturas de proveedores asignadas a proyectos (fase 5), llamando a las rutas reales.
 *
 *   DATABASE_URL=<base de PRUEBA> npx tsx scripts/test-facturas-proyecto.ts
 *
 * Crea sus propios datos y los borra al terminar. No correr contra una base con datos reales.
 */
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import { GET as facturasGET } from '../app/api/costos/facturas/route';
import { GET as facturaGET, PUT as facturaPUT } from '../app/api/costos/facturas/[id]/route';
import { GET as destinosGET } from '../app/api/costos/facturas/[id]/destinos/route';
import { DELETE as gastoDELETE } from '../app/api/administracion/gastos/[id]/route';
import { DELETE as costoDELETE } from '../app/api/projects/[id]/costos/[costoId]/route';
import { POST as facturadoPOST } from '../app/api/projects/[id]/costos/[costoId]/facturado/route';
import { GET as cuentaGET } from '../app/api/projects/[id]/cost/route';
import { GET as panelGET } from '../app/api/costos/panel/route';

const sx = Date.now().toString().slice(-6);
const req = (url: string, userId: string, method = 'GET', body?: unknown) =>
    new NextRequest(`http://localhost${url}`, { method, headers: { 'x-user-id': userId, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const ctx = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
let pasos = 0;
const ok = (t: string) => { pasos++; console.log(`  ✓ ${t}`); };

async function main() {
    const persona = (nombre: string, role: string) => prisma.operator.create({ data: { nombreCompleto: `TEST ${nombre} ${sx}`, etiquetas: [], role } });
    const [admin, supervisor, qa, operador] = await Promise.all([persona('Admin', 'admin'), persona('Super', 'supervisor'), persona('QA', 'qa'), persona('Ope', 'operador')]);
    const [obra, otra] = await Promise.all([0, 1].map((i) => prisma.project.create({ data: { nombre: `TEST ${i} ${sx}` } })));
    const [prov, prov2] = await Promise.all([0, 1].map((i) => prisma.proveedorVentas.create({ data: { codigo: `T${i}${sx}`, razonSocial: `TEST ${i} ${sx}` } })));
    const recurso = await prisma.recursoCosto.create({ data: { nombre: `TEST Elevador ${sx}`, clase: 'equipo', propiedad: 'alquilado', unidad: 'dia', proveedorId: prov.id } });
    const carga = (d: object) => prisma.proyectoCosto.create({ data: { projectId: obra.id, rubro: 'equipo', descripcion: 'TEST elevador', fecha: '2026-11-01', cantidad: 3, unidad: 'dia', costoUnitario: 30000, ...d } });
    const elevador = await carga({ recursoId: recurso.id });
    const viaje = await prisma.viaje.create({
        data: {
            codigo: `TST-${sx}`, motivo: 'TEST', origen: 'a', destino: 'b', fechaInicio: new Date('2026-11-01'), fechaFin: new Date('2026-11-02'), fechaFinOriginal: new Date('2026-11-02'), responsableId: supervisor.id, projectId: obra.id,
            gastos: { create: { fecha: new Date('2026-11-01'), categoria: 'hospedaje', numeroComprobante: '0002-00004321', monto: 50000 } },
        },
    });
    const factura = (numeroComprobante: string, neto: number, d: object = {}) => prisma.facturaConsumo.create({
        data: { fechaEmision: new Date('2026-11-05'), proveedorId: prov.id, tipoComprobante: 'Factura', letraComprobante: 'A', puntoVenta: '0001', numeroComprobante, netoGeneral: neto, neto21: neto, iva21: neto * 0.21, total: neto * 1.21, ...d },
    });
    const [alquiler, hotel, flete, credito, dolares] = await Promise.all([
        factura('00001001', 105000), factura('00004321', 50000, { proveedorId: prov2.id }), factura('00001003', 100000, { proveedorId: prov2.id }),
        factura('00001004', 10000, { tipoComprobante: 'Nota de Crédito' }), factura('00001005', 100, { moneda: 'USD' }),
    ]);
    const facturas = [alquiler, hotel, flete, credito, dolares].map((f) => f.id);

    const asignar = async (id: string, lineas: object[], como = supervisor.id) => {
        const r = await facturaPUT(req(`/api/costos/facturas/${id}`, como, 'PUT', { lineas }), ctx({ id }));
        return { status: r.status, body: await r.json() };
    };
    const cuenta = async (id = obra.id) => (await cuentaGET(req(`/api/projects/${id}/cost`, admin.id), ctx({ id }))).json();
    const costo = (c: any, rubro: string) => c.cuenta.filas.find((f: any) => f.id === rubro).costo;
    const destinos = async (id: string, projectId = obra.id) => (await destinosGET(req(`/api/costos/facturas/${id}/destinos?projectId=${projectId}`, supervisor.id), ctx({ id }))).json();
    const listada = async (id: string) => (await (await facturasGET(req('/api/costos/facturas', supervisor.id))).json()).facturas.find((f: any) => f.id === id);

    try {
        // ── Permisos ──
        assert.equal((await facturasGET(req('/api/costos/facturas', operador.id))).status, 403);
        assert.equal((await facturasGET(req('/api/costos/facturas', qa.id))).status, 200);
        assert.equal((await asignar(flete.id, [], qa.id)).status, 403);
        assert.equal((await destinosGET(req(`/x?projectId=${obra.id}`, qa.id), ctx({ id: flete.id }))).status, 403);
        await prisma.operatorPermiso.createMany({ data: ['gastos.ver', 'gastos.gestionar'].map((f) => ({ operatorId: supervisor.id, clave: `funcion:${f}`, efecto: 'denegar' })) });
        const sinGastos = await asignar(flete.id, []);
        await prisma.operatorPermiso.deleteMany({ where: { operatorId: supervisor.id } });
        assert.equal(sinGastos.status, 403);
        ok('permisos: QA ve las facturas pero no asigna; sin ver gastos no se asigna');

        // ── Respaldar lo cargado no suma ──
        const antes = await cuenta();
        assert.equal(costo(antes, 'equipo'), 90000);
        assert.deepEqual((await destinos(alquiler.id)).sugerido, { tipo: 'carga', id: elevador.id });
        assert.equal((await listada(alquiler.id)).neto, 105000);
        const respaldo = { modo: 'respalda', projectId: obra.id, importe: 105000, respalda: { tipo: 'carga', id: elevador.id } };
        assert.equal((await asignar(alquiler.id, [respaldo])).status, 200);
        let c = await cuenta();
        assert.equal(c.cuenta.costoVisible, antes.cuenta.costoVisible);
        assert.deepEqual(c.contraste.cargas[elevador.id], { facturado: 105000, cargado: 90000, diferencia: 15000, estado: 'de_mas' });
        assert.equal(c.faltantes.facturasDeMas, 1);
        ok('una factura que respalda un costo cargado no suma y muestra la diferencia');

        // ── Usar lo facturado ──
        const usar = (id: string, como = supervisor.id) => facturadoPOST(req('/x', como, 'POST'), ctx({ id: obra.id, costoId: id }));
        assert.equal((await usar(elevador.id, qa.id)).status, 403);
        assert.equal((await usar(elevador.id)).status, 200);
        c = await cuenta();
        assert.equal(costo(c, 'equipo'), 105000);
        assert.equal(c.contraste.cargas[elevador.id].estado, 'coincide');
        assert.equal(c.faltantes.facturasDeMas, 0);
        const abierto = await carga({ enCurso: true, cantidad: 0 });
        assert.equal((await usar(abierto.id)).status, 409);
        await prisma.proyectoCosto.delete({ where: { id: abierto.id } });
        ok('usar lo facturado corrige el costo; en curso no se puede');

        // ── Repetidas ──
        const suma = (rubro: string, importe: number, projectId = obra.id) => ({ modo: 'suma', projectId, rubro, importe });
        assert.deepEqual((await destinos(hotel.id)).sugerido, { tipo: 'viaje', id: viaje.id });
        await asignar(hotel.id, [suma('viatico', 50000)]);
        c = await cuenta();
        assert.equal(costo(c, 'viatico'), 100000);
        assert.equal(c.faltantes.facturasRepetidas, 1);
        await asignar(hotel.id, [{ modo: 'respalda', projectId: obra.id, importe: 50000, respalda: { tipo: 'viaje', id: viaje.id } }]);
        c = await cuenta();
        assert.equal(costo(c, 'viatico'), 50000);
        assert.equal(c.faltantes.facturasRepetidas, 0);
        assert.equal(c.contraste.viajes[viaje.id].estado, 'coincide');
        ok('avisa si una factura sumada ya está en un viaje, y respaldándolo no se duplica');

        // ── Reparto ──
        assert.equal((await asignar(flete.id, [suma('otro', 60000), suma('otro', 50000, otra.id)])).status, 400);
        assert.equal((await asignar(flete.id, [suma('otro', 60000), suma('materiales', 30000, otra.id)])).status, 200);
        assert.equal((await listada(flete.id)).estado, 'parcial');
        assert.equal((await asignar(flete.id, [suma('otro', 60000), suma('materiales', 30000, otra.id), { modo: 'general', importe: 10000 }])).status, 200);
        assert.equal((await listada(flete.id)).estado, 'asignada');
        assert.equal(costo(await cuenta(), 'otro'), 60000);
        assert.equal(costo(await cuenta(otra.id), 'materiales'), 30000);
        ok('una factura se reparte entre dos proyectos y gastos generales, sin pasarse del importe');

        // ── Nota de crédito ──
        await asignar(credito.id, [{ ...respaldo, importe: 10000 }]);
        assert.equal((await cuenta()).contraste.cargas[elevador.id].facturado, 95000);
        await asignar(credito.id, [suma('otro', 10000)]);
        assert.equal(costo(await cuenta(), 'otro'), 50000);
        ok('una nota de crédito resta');

        // ── Validaciones ──
        assert.equal((await asignar(dolares.id, [suma('otro', 50)])).status, 409);
        assert.equal((await asignar(alquiler.id, [{ ...respaldo, projectId: otra.id }])).status, 409);
        assert.equal((await asignar(alquiler.id, [suma('nada', 10)])).status, 400);
        assert.equal((await asignar(alquiler.id, [{ ...suma('otro', 10), respalda: { tipo: 'materiales' } }])).status, 400);
        assert.equal((await asignar(alquiler.id, [suma('otro', 0)])).status, 400);
        assert.equal((await asignar(alquiler.id, [suma('otro', 10, 'nada')])).status, 404);
        assert.equal((await asignar('nada', [])).status, 404);
        assert.equal((await listada(alquiler.id)).lineas.length, 1);
        ok('rechaza otra moneda, costos de otro proyecto e importes inválidos, sin tocar lo guardado');

        // Dos personas a la vez: gana una entera, nunca se suman
        await Promise.all([1, 2, 3, 4].map(() => asignar(flete.id, [suma('otro', 100000)])));
        assert.equal((await listada(flete.id)).asignado, 100000);
        ok('guardar varias veces a la vez no duplica');

        // ── Borrados ──
        assert.equal((await gastoDELETE(req('/x', admin.id, 'DELETE'), ctx({ id: alquiler.id }))).status, 409);
        assert.equal((await costoDELETE(req('/x', supervisor.id, 'DELETE'), ctx({ id: obra.id, costoId: elevador.id }))).status, 409);
        await prisma.viaje.update({ where: { id: viaje.id }, data: { projectId: otra.id } });
        assert.equal((await cuenta()).faltantes.facturasSueltas, 1);
        await asignar(alquiler.id, []);
        assert.equal((await gastoDELETE(req('/x', admin.id, 'DELETE'), ctx({ id: alquiler.id }))).status, 200);
        ok('no se borra una factura asignada ni un costo respaldado; avisa si el viaje cambió de proyecto');

        // ── Panel ──
        const panel = await (await panelGET(req('/api/costos/panel', admin.id))).json();
        assert.equal(panel.filas.find((f: any) => f.id === obra.id).costo, (await cuenta()).cuenta.costoVisible);
        assert.ok(panel.facturasPendientes.cantidad >= 1);
        assert.equal(await prisma.auditLog.count({ where: { entity: 'FACTURA_ASIGNACION', entityId: flete.id } }) > 0, true);
        const detalle = await (await facturaGET(req('/x', supervisor.id), ctx({ id: flete.id }))).json();
        assert.ok(detalle.proyectos.some((p: any) => p.id === obra.id));
        ok('el panel da el mismo costo que el proyecto y cuenta las facturas pendientes; queda en la auditoría');
    } finally {
        await prisma.facturaAsignacion.deleteMany({ where: { facturaId: { in: facturas } } });
        await prisma.facturaConsumo.deleteMany({ where: { id: { in: facturas } } });
        await prisma.viaje.delete({ where: { id: viaje.id } });
        await prisma.project.deleteMany({ where: { id: { in: [obra.id, otra.id] } } });
        await prisma.recursoCosto.delete({ where: { id: recurso.id } });
        await prisma.proveedorVentas.deleteMany({ where: { id: { in: [prov.id, prov2.id] } } });
        const ids = [admin.id, supervisor.id, qa.id, operador.id];
        await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
        await prisma.operator.deleteMany({ where: { id: { in: ids } } });
    }
    console.log(`\n${pasos} pasos correctos`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
