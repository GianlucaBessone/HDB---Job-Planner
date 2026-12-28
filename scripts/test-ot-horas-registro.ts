/**
 * Integración: carga única de horas (la orden de trabajo las toma del registro de tiempos), llamando a las rutas reales.
 *
 *   DATABASE_URL=<base de PRUEBA> JWT_SECRET=<cualquiera> npx tsx scripts/test-ot-horas-registro.ts
 *
 * Crea sus propios datos y los borra al terminar. No correr contra una base con datos reales.
 */
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import { createPortalSession, hashPassword } from '../lib/portalAuth';
import { POST as horasPOST, PUT as horasPUT, DELETE as horasDELETE } from '../app/api/time-entries/route';
import { GET as paraHorasGET } from '../app/api/ordenes-trabajo/para-horas/route';
import { GET as registrosGET, POST as registrosPOST } from '../app/api/ordenes-trabajo/[id]/registros/route';
import { POST as opPOST, PATCH as opPATCH, DELETE as opDELETE } from '../app/api/ordenes-trabajo/[id]/operadores/route';
import { GET as otGET } from '../app/api/ordenes-trabajo/[id]/route';
import { POST as firmarPOST } from '../app/api/portal-clientes/firmar/route';
import { GET as portalOtGET } from '../app/api/portal-clientes/ordenes-trabajo/[id]/route';
import { GET as cuentaGET } from '../app/api/projects/[id]/cost/route';

const sx = Date.now().toString().slice(-6);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (url: string, userId: string, method = 'GET', body?: unknown) =>
    new NextRequest(`http://localhost${url}`, { method, headers: { 'x-user-id': userId, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
let pasos = 0;
const ok = (t: string) => { pasos++; console.log(`  ✓ ${t}`); };
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

async function main() {
    const persona = (nombre: string, role: string) => prisma.operator.create({ data: { nombreCompleto: `TEST ${nombre} ${sx}`, etiquetas: [], role } });
    const [admin, sup, ana, beto, caro] = await Promise.all([persona('Admin', 'admin'), persona('Super', 'supervisor'), persona('Ana', 'operador'), persona('Beto', 'operador'), persona('Caro', 'operador')]);
    const personas = [admin, sup, ana, beto, caro].map((p) => p.id);
    const cliente = await prisma.hdbClient.create({ data: { nombre: `TEST ${sx}` } });
    const [obra, otra, sinOt] = await Promise.all([0, 1, 2].map((i) => prisma.project.create({ data: { nombre: `TEST ${i} ${sx}`, clientId: cliente.id } })));
    await prisma.proyectoTarifa.create({ data: { projectId: obra.id, operatorId: ana.id, valorHora: 1000 } });
    // Valor hora de las órdenes: excepción del cliente
    await prisma.clientOperatorRate.createMany({ data: [ana, beto, caro].map((p) => ({ clientId: cliente.id, operatorId: p.id, valorHora: 1000 })) });
    const responsable = await prisma.clientResponsable.create({ data: { clientId: cliente.id, nombre: 'TEST', passwordHash: await hashPassword('clave-test'), proyectos: { create: { proyectoId: obra.id } } } });
    const token = await createPortalSession({ responsibleId: responsable.id, clientId: cliente.id, clientNombre: cliente.nombre, nombre: 'TEST' });
    const orden = (n: number, proyectoId: string, estado = 'ABIERTA') => prisma.ordenTrabajo.create({
        data: { numeroOT: `T${n}-${sx}`, numeroSecuencial: 900000 + n, anio: 1900, clienteId: cliente.id, proyectoId, reporteTrabajo: 'TEST tablero', creadorId: admin.id, responsableId: caro.id, estado, ciclos: { create: { numeroCiclo: 1, periodo: '1900-01' } } },
    });
    const [ot1, ot2, ajena] = await Promise.all([orden(1, obra.id), orden(2, obra.id), orden(3, otra.id)]);

    const cargar = async (quien: string, horas: number, d: object = {}, como = quien) => {
        const r = await horasPOST(req('/api/time-entries', como, 'POST', { operatorId: quien, fecha: hoy, projectId: obra.id, horaIngreso: '08:00', horaEgreso: `${String(8 + horas).padStart(2, '0')}:00`, ...d }));
        return { status: r.status, body: await r.json() };
    };
    const editar = async (id: string, d: object, como = sup.id) => {
        const r = await horasPUT(req('/api/time-entries', como, 'PUT', { id, ...d }));
        return { status: r.status, body: await r.json() };
    };
    const borrar = async (id: string, como = sup.id) => (await horasDELETE(req(`/api/time-entries?id=${id}`, como, 'DELETE'))).status;
    const ciclo = (otId: string) => prisma.otCiclo.findFirstOrThrow({ where: { ordenTrabajoId: otId }, orderBy: { numeroCiclo: 'desc' }, include: { operadores: true } });
    const fila = async (otId: string, quien: string) => (await ciclo(otId)).operadores.find((o) => o.operadorId === quien);
    const mover = async (otId: string, accion: string, ids: string[], reemplazar = false, como = sup.id) => (await registrosPOST(req('/x', como, 'POST', { accion, ids, reemplazar }), ctx(otId))).status;
    const cuenta = async (id = obra.id) => (await cuentaGET(req('/x', admin.id), ctx(id))).json();
    const firmar = async (otIds: string[], tipoCierre: string, totales = {}) => {
        const r = await firmarPOST(new NextRequest('http://localhost/x', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ otIds, tipoCierre, password: 'clave-test', totales }) }));
        return { status: r.status, body: await r.json() };
    };

    try {
        // ── Elegir la orden ──
        const elegibles = async (como: string) => (await (await paraHorasGET(req(`/x?proyectoId=${obra.id}`, como))).json()).map((o: any) => o.id).sort();
        assert.deepEqual(await elegibles(ana.id), [ot1.id, ot2.id].sort());
        assert.equal((await cargar(ana.id, 8, { ordenTrabajoId: null, sinOrdenTrabajo: false })).status, 400);
        assert.equal((await cargar(ana.id, 1, { projectId: sinOt.id, ordenTrabajoId: null, sinOrdenTrabajo: false })).status, 201);
        ok('con órdenes abiertas hay que elegir; sin órdenes no se pregunta');

        // ── La orden toma las horas sola ──
        const a1 = (await cargar(ana.id, 8, { ordenTrabajoId: ot1.id })).body;
        assert.equal(a1.ordenTrabajoId, ot1.id);
        let f = (await fila(ot1.id, ana.id))!;
        assert.deepEqual([f.horas, f.horasRegistradas, f.costoManoObra], [8, 8, 8000]);
        assert.equal((await ciclo(ot1.id)).totalGeneral, 8000);
        await editar(a1.id, { horaEgreso: '18:00' });
        assert.equal((await fila(ot1.id, ana.id))!.horas, 10);
        const dev = (await cargar(ana.id, 3, { ordenTrabajoId: ot1.id, isDevolucion: true, descripcionDevolucion: 'x' })).body;
        assert.equal((await fila(ot1.id, ana.id))!.horas, 10);
        assert.equal(await borrar(dev.id), 200);
        ok('alta, edición y devolución llegan a la orden con su valor hora');

        // ── Orden inválida: la hora no se pierde ──
        const mal = await cargar(beto.id, 2, { ordenTrabajoId: ajena.id });
        assert.equal(mal.status, 201);
        assert.equal(mal.body.ordenTrabajoId, null);
        assert.match(mal.body.aviso, /sin orden/);
        assert.equal((await editar(mal.body.id, { ordenTrabajoId: ajena.id })).status, 400);
        assert.equal(await borrar(mal.body.id), 200);
        ok('una orden que no corresponde no hace perder las horas: se guardan y se avisa');

        // ── Ajuste con motivo ──
        const ajustar = async (otId: string, itemId: string, horas: number, motivo: string | null, como = sup.id) => (await opPATCH(req('/x', como, 'PATCH', { itemId, horas, motivo }), ctx(otId))).status;
        assert.equal(await ajustar(ot1.id, f.id, 7, null), 400);
        assert.equal(await ajustar(ot1.id, f.id, 7, 'Retrabajo', ana.id), 403);
        assert.equal(await ajustar(ot1.id, f.id, 7, 'Retrabajo', caro.id), 200);
        const a2 = (await cargar(ana.id, 4, { ordenTrabajoId: ot1.id })).body;
        f = (await fila(ot1.id, ana.id))!;
        assert.deepEqual([f.horas, f.horasRegistradas, f.motivoAjuste], [11, 14, 'Retrabajo']);
        assert.equal((await opDELETE(req(`/x?itemId=${f.id}`, sup.id, 'DELETE'), ctx(ot1.id))).status, 400);
        ok('cobrar distinto pide motivo, lo hace el responsable y se conserva al sumar horas');

        // ── Cambiar de orden ──
        await editar(a2.id, { ordenTrabajoId: ot2.id });
        assert.equal((await fila(ot1.id, ana.id))!.horasRegistradas, 10);
        assert.equal((await fila(ot2.id, ana.id))!.horas, 4);
        await editar(a2.id, { ordenTrabajoId: null, sinOrdenTrabajo: true });
        assert.equal(await fila(ot2.id, ana.id), undefined);
        assert.equal((await ciclo(ot2.id)).totalGeneral, 0);
        await editar(a2.id, { projectId: sinOt.id });
        assert.equal((await prisma.timeEntry.findUniqueOrThrow({ where: { id: a2.id } })).sinOrdenTrabajo, false);
        await borrar(a2.id);
        ok('pasar horas a otra orden, a ninguna o a otro proyecto mueve lo que se cobra');

        // ── Horas cargadas a mano antes de este cambio ──
        const c1 = await ciclo(ot1.id);
        await prisma.otCicloOperador.create({ data: { cicloId: c1.id, operadorId: beto.id, horas: 9, valorHoraSnapshot: 1000, costoManoObra: 11000 } });
        const b1 = (await cargar(beto.id, 8)).body; // pantalla anterior: no manda la orden
        const b2 = (await cargar(beto.id, 5)).body;
        let c = await cuenta();
        assert.equal(c.faltantes.horasAMano, 9);
        assert.equal(c.faltantes.horasSinOrden, 13);
        assert.equal(c.personas.find((p: any) => p.id === beto.id).venta, 11000 + 4000);
        const lista = await (await registrosGET(req(`/x?desde=${hoy}&hasta=${hoy}`, sup.id), ctx(ot1.id))).json();
        assert.equal(lista.aMano[beto.id], 9);
        assert.deepEqual(lista.registros.filter((r: any) => r.operadorId === beto.id).map((r: any) => r.enLaOrden), [false, false]);
        assert.equal((await registrosGET(req(`/x?desde=${hoy}&hasta=${hoy}`, ana.id), ctx(ot1.id))).status, 403);
        assert.equal(await mover(ot1.id, 'traer', [b1.id], true), 200);
        f = (await fila(ot1.id, beto.id))!;
        assert.deepEqual([f.horas, f.horasRegistradas, f.costoManoObra], [8, 8, 8000]);
        assert.equal(await mover(ot2.id, 'traer', [b1.id]), 409);
        assert.equal(await mover(ot1.id, 'sin_orden', [b2.id]), 200);
        ok('las horas a mano se reemplazan por las registradas, sin contarlas dos veces, y corrigen el importe');

        // ── Costos ──
        c = await cuenta();
        assert.deepEqual([c.faltantes.horasAMano, c.faltantes.horasSinOrden], [0, 0]);
        const mo = c.cuenta.filas.find((x: any) => x.id === 'mano_obra');
        assert.equal(mo.venta, 7000 + 8000 + 5000); // ana ajustada a 7, beto 8 en la orden y 5 sin orden
        assert.equal(c.personas.find((p: any) => p.id === ana.id).horas, 10);
        assert.equal(c.ordenes.lista.find((o: any) => o.id === ot1.id).cobradas, 15);
        ok('la venta sale de las órdenes y el costo, de las horas trabajadas');

        // ── Horas sin registro ──
        const agregar = async (motivo?: string) => (await opPOST(req('/x', sup.id, 'POST', { operadorId: caro.id, horas: 2, motivo }), ctx(ot1.id))).status;
        assert.equal(await agregar(), 400);
        assert.equal(await agregar('Contratado'), 201);
        c = await cuenta();
        assert.deepEqual(c.ordenes.sinRegistro.map((x: any) => [x.id, x.horas]), [[caro.id, 2]]);
        assert.equal((await opDELETE(req(`/x?itemId=${(await fila(ot1.id, caro.id))!.id}`, sup.id, 'DELETE'), ctx(ot1.id))).status, 200);
        ok('cobrar horas sin registro pide motivo y se ve en los costos');

        // ── Pendiente de firma ──
        await prisma.ordenTrabajo.update({ where: { id: ot1.id }, data: { estado: 'PENDIENTE_FIRMA' } });
        assert.deepEqual(await elegibles(ana.id), [ot2.id]);
        assert.equal((await elegibles(sup.id)).length, 2);
        assert.equal((await editar(a1.id, { horaEgreso: '17:00' }, ana.id)).status, 400);
        assert.equal((await fila(ot1.id, ana.id))!.horasRegistradas, 10);
        const portal = await (await portalOtGET(new NextRequest('http://localhost/x', { headers: { authorization: `Bearer ${token}` } }), ctx(ot1.id))).json();
        assert.ok(portal.ciclos[0].operadores.length === 2 && portal.ciclos[0].operadores.every((o: any) => !('horasRegistradas' in o) && !('motivoAjuste' in o)));
        ok('esperando la firma solo cambia quien gestiona horas; el cliente no ve los ajustes');

        // ── Firma ──
        const total = (await ciclo(ot1.id)).totalGeneral;
        assert.equal((await firmar([ot1.id], 'PARCIAL', { [ot1.id]: total - 1 })).status, 409);
        assert.equal((await firmar([ot1.id], 'PARCIAL', { [ot1.id]: total })).status, 200);
        assert.ok((await prisma.timeEntry.findUniqueOrThrow({ where: { id: a1.id } })).otCicloId);
        assert.equal((await editar(a1.id, { ordenTrabajoId: ot2.id })).status, 400);
        assert.equal((await editar(a1.id, { projectId: sinOt.id })).status, 400);
        assert.equal(await borrar(a1.id), 400);
        assert.equal(await mover(ot1.id, 'quitar', [a1.id]), 409);
        const a3 = (await cargar(ana.id, 3, { ordenTrabajoId: ot1.id })).body;
        const c2 = await ciclo(ot1.id);
        assert.deepEqual([c2.numeroCiclo, c2.operadores.length, c2.totalHoras], [2, 1, 3]);
        assert.equal((await prisma.otCiclo.findUniqueOrThrow({ where: { id: c1.id } })).totalGeneral, total);
        // Corregir una hora firmada cambia el costo, no lo que el cliente firmó
        assert.equal((await editar(a1.id, { horaEgreso: '17:00' })).status, 200);
        assert.equal((await prisma.otCiclo.findUniqueOrThrow({ where: { id: c1.id } })).totalGeneral, total);
        c = await cuenta();
        assert.equal(c.cuenta.filas.find((x: any) => x.id === 'mano_obra').venta, 20000 + 3000);
        ok('al firmar queda fijo lo cobrado, y el ciclo siguiente solo lleva horas nuevas');

        // ── Orden cerrada ──
        assert.equal((await firmar([ot1.id], 'INCOMPLETO')).status, 200);
        const tarde = await cargar(beto.id, 1, { ordenTrabajoId: ot1.id });
        assert.equal(tarde.status, 201);
        assert.match(tarde.body.aviso, /cerrada/);
        assert.equal(await mover(ot1.id, 'traer', [tarde.body.id]), 400);
        assert.equal(await borrar(a3.id), 400);
        const detalle = await (await otGET(req('/x', sup.id), ctx(ot2.id))).json();
        assert.equal(detalle.horasSinElegir, 1);
        ok('una orden cerrada no toma más horas y el proyecto avisa lo que quedó sin orden');

        // ── Carga simultánea ──
        const juntas = await Promise.all([ana, beto, caro].flatMap((p) => [1, 2, 3].map((n) => cargar(p.id, n, { ordenTrabajoId: ot2.id }))));
        assert.ok(juntas.every((r) => r.status === 201));
        const fin = await ciclo(ot2.id);
        assert.deepEqual([fin.operadores.length, fin.totalHoras, fin.totalManoObra], [3, 18, 18000]);
        // Editar, borrar y mover a la vez que el cliente firma: nadie queda trabado y todo lo firmado queda marcado
        const [x, y, z] = juntas.map((r) => r.body.id);
        const cruce = await Promise.all([editar(x, { horaEgreso: '10:00' }), borrar(y).then((status) => ({ status })), mover(ot2.id, 'quitar', [z]).then((status) => ({ status })), firmar([ot2.id], 'PARCIAL')]);
        assert.ok(cruce.every((r) => r.status < 500), JSON.stringify(cruce.map((r) => r.status)));
        const firmado = await prisma.otCiclo.findFirstOrThrow({ where: { ordenTrabajoId: ot2.id, estado: 'FIRMADO' }, include: { registros: true } });
        assert.ok(firmado.registros.length >= 7);
        ok('varias cargas a la vez no pierden ni duplican horas');

        console.log(`\nOK: ${pasos} grupos de pruebas`);
    } finally {
        const proyectos = [obra.id, otra.id, sinOt.id];
        await prisma.timeEntry.deleteMany({ where: { projectId: { in: proyectos } } });
        await prisma.ordenTrabajo.deleteMany({ where: { proyectoId: { in: proyectos } } });
        await prisma.project.deleteMany({ where: { id: { in: proyectos } } });
        await prisma.hdbClient.delete({ where: { id: cliente.id } });
        await prisma.auditLog.deleteMany({ where: { userId: { in: [...personas, responsable.id] } } }).catch(() => {});
        await prisma.operator.deleteMany({ where: { id: { in: personas } } });
        await prisma.$disconnect();
    }
}

main().catch((e) => { console.error(e); process.exit(1); });
