/**
 * Integración: costos reales de proyectos (fase 2). Vehículos y equipos, cargas, viajes, materiales a costo,
 * permisos y cuenta del proyecto, llamando a las rutas reales.
 *
 *   DATABASE_URL=<base de PRUEBA> npx tsx scripts/test-costos-reales.ts
 *
 * Crea sus propios datos y los borra al terminar. No correr contra una base con datos reales.
 */
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import { GET as recursosGET, POST as recursosPOST } from '../app/api/costos/recursos/route';
import { PATCH as recursoPATCH } from '../app/api/costos/recursos/[id]/route';
import { POST as vigenciaPOST, DELETE as vigenciaDELETE } from '../app/api/costos/recursos/[id]/vigencias/route';
import { POST as costosPOST } from '../app/api/projects/[id]/costos/route';
import { PUT as costoPUT, DELETE as costoDELETE } from '../app/api/projects/[id]/costos/[costoId]/route';
import { PUT as materialPUT } from '../app/api/projects/[id]/cost/material-costo/route';
import { GET as cuentaGET } from '../app/api/projects/[id]/cost/route';
import { hoyArgentina, sumarDias } from '../lib/presupuestosServicio/calculos';

const sx = Date.now().toString().slice(-6);
const hoy = hoyArgentina();
const dia = (n: number) => sumarDias(hoy, n);
const req = (url: string, userId: string, method = 'GET', body?: unknown) =>
    new NextRequest(`http://localhost${url}`, { method, headers: { 'x-user-id': userId, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const ctx = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
let pasos = 0;
const ok = (t: string) => { pasos++; console.log(`  ✓ ${t}`); };

async function main() {
    const persona = (nombre: string, role: string) => prisma.operator.create({ data: { nombreCompleto: `TEST ${nombre} ${sx}`, etiquetas: [], role } });
    const [admin, supervisor, operador] = await Promise.all([persona('Admin', 'admin'), persona('Super', 'supervisor'), persona('Ope', 'operador')]);
    const [conIva, neta] = await Promise.all([false, true].map((ivaDiscriminado, i) => prisma.listaPrecio.create({ data: { codigo: `TEST_${i}_${sx}`, nombre: 'TEST', ivaDiscriminado } })));
    const [obra, otra] = await Promise.all([conIva, neta].map((l, i) => prisma.project.create({ data: { nombre: `TEST ${i} ${sx}`, listaPrecioId: l.id } })));
    const proveedor = await prisma.proveedorVentas.create({ data: { codigo: `T${sx}`, razonSocial: `TEST ${sx}` } });
    const cod = `9${sx}`;
    const producto = await prisma.producto.create({ data: { sku: cod, descripcion: 'TEST cable', precioBase: 1000, proveedores: { create: { proveedorId: proveedor.id, costo: 700 } } } });
    const recursos: string[] = [];

    const cuenta = async (id = obra.id, como = admin.id) => (await cuentaGET(req(`/api/projects/${id}/cost`, como), ctx({ id }))).json();
    const fila = (c: any, id: string) => c.cuenta.filas.find((f: any) => f.id === id);
    const crear = async (json: object, como = admin.id) => {
        const r = await recursosPOST(req('/api/costos/recursos', como, 'POST', json));
        const body = await r.json();
        if (r.status === 201) recursos.push(body.id);
        return { status: r.status, id: body.id as string };
    };
    const cargar = async (json: object, como = supervisor.id, id = obra.id) => {
        const r = await costosPOST(req(`/api/projects/${id}/costos`, como, 'POST', json), ctx({ id }));
        return { status: r.status, body: await r.json() };
    };
    const base = { recursoId: null, fecha: hoy, cantidad: 1, unidad: 'total', costoUnitario: 1000, descripcion: 'x prueba' };

    try {
        // ── Catálogo ──
        const hilux = { nombre: `TEST Hilux ${sx}`, clase: 'vehiculo', propiedad: 'propio', unidad: 'km', costo: 400, vigenteDesde: dia(-60) };
        assert.equal((await crear(hilux, supervisor.id)).status, 403);
        const v = await crear(hilux);
        const e = await crear({ nombre: `TEST Elevador ${sx}`, clase: 'equipo', propiedad: 'alquilado', unidad: 'dia', proveedorId: proveedor.id, costo: 90000, vigenteDesde: dia(-60) });
        assert.equal(v.status, 201);
        assert.equal((await crear({ ...hilux, costo: 0 })).status, 400);
        assert.equal((await crear({ ...hilux, proveedorId: 'nada' })).status, 404);
        const vig = (json: object) => vigenciaPOST(req(`/api/costos/recursos/${v.id}/vigencias`, admin.id, 'POST', json), ctx({ id: v.id }));
        assert.equal((await vig({ costo: 500, vigenteDesde: dia(-5) })).status, 200);
        const lista = async () => (await (await recursosGET(req('/api/costos/recursos', supervisor.id))).json()).recursos.find((r: any) => r.id === v.id);
        assert.equal((await lista()).costo, 500);
        await vig({ costo: 600, vigenteDesde: dia(5) });
        assert.equal((await lista()).costo, 500);
        const futura = (await lista()).historial[0];
        assert.equal((await vigenciaDELETE(req(`/api/costos/recursos/${v.id}/vigencias?id=${futura.id}`, admin.id, 'DELETE'), ctx({ id: v.id }))).status, 200);
        assert.equal((await lista()).historial.length, 2);
        assert.equal((await recursoPATCH(req(`/api/costos/recursos/${v.id}`, admin.id, 'PATCH', { ...hilux, clase: undefined, costo: undefined, vigenteDesde: undefined, unidad: 'dia' }), ctx({ id: v.id }))).status, 409);
        assert.equal((await recursosGET(req('/api/costos/recursos', operador.id))).status, 403);
        ok('vehículos y equipos: permisos, costo por fecha, y la unidad no cambia con costos cargados');

        // ── Cargas ──
        assert.equal((await cargar(base, operador.id)).status, 403);
        const km = await cargar({ ...base, rubro: 'vehiculo', recursoId: v.id, descripcion: 'Hilux', cantidad: 120, unidad: 'km', costoUnitario: 500 });
        assert.equal(km.status, 201);
        const alq = { ...base, rubro: 'equipo', recursoId: e.id, descripcion: 'Elevador', unidad: 'dia', costoUnitario: 90000, fecha: dia(-3), enCurso: true, cantidad: 0 };
        const alquiler = await cargar(alq);
        await cargar({ ...base, rubro: 'subcontrato', descripcion: 'Pintor', costoUnitario: 200000 });
        let c = await cuenta();
        assert.equal(fila(c, 'vehiculo').costo, 60000);
        assert.equal(fila(c, 'equipo').costo, 4 * 90000);
        assert.equal(fila(c, 'subcontrato').costo, 200000);
        await vig({ costo: 9999, vigenteDesde: dia(-1) });
        assert.equal(fila(await cuenta(), 'vehiculo').costo, 60000);
        ok('cargas por km, alquiler abierto hasta hoy e importe único; cambiar el catálogo no las modifica');

        for (const malo of [{ ...base, rubro: 'vehiculo', unidad: 'km', enCurso: true }, { ...base, rubro: 'otro', cantidad: 0, unidad: 'dia' }, { ...base, rubro: 'otro', fechaHasta: dia(-1), unidad: 'dia' }, { ...base, rubro: 'vehiculo', recursoId: e.id }, { ...base, rubro: 'otro', costoUnitario: -5 }]) {
            assert.ok((await cargar(malo)).status >= 400 && (await cargar(malo)).status < 500, JSON.stringify(malo));
        }
        ok('rechaza cargas incoherentes');

        await prisma.project.update({ where: { id: obra.id }, data: { estado: 'finalizado' } });
        assert.equal((await cuenta()).faltantes.alquileresAbiertos, 1);
        const ruta = (id: string, costoId: string) => `/api/projects/${id}/costos/${costoId}`;
        assert.equal((await costoPUT(req(ruta(obra.id, alquiler.body.id), supervisor.id, 'PUT', { ...alq, enCurso: false, fechaHasta: dia(-2), cantidad: 2 }), ctx({ id: obra.id, costoId: alquiler.body.id }))).status, 200);
        c = await cuenta();
        assert.equal(fila(c, 'equipo').costo, 180000);
        assert.equal(c.faltantes.alquileresAbiertos, 0);
        assert.equal((await costoDELETE(req(ruta(otra.id, km.body.id), supervisor.id, 'DELETE'), ctx({ id: otra.id, costoId: km.body.id }))).status, 404);
        ok('avisa un alquiler abierto en un proyecto finalizado; se cierra; no se borra desde otro proyecto');

        // ── Viajes ──
        const f = new Date(`${dia(-2)}T00:00:00Z`);
        const gasto = (monto: number, categoria: string, x = {}) => ({ fecha: f, categoria, monto, ...x });
        await prisma.viaje.create({ data: {
            codigo: `TEST-${sx}`, motivo: 'x', origen: 'a', destino: 'b', fechaInicio: f, fechaFin: f, fechaFinOriginal: f, estado: 'finalizado', responsableId: operador.id, projectId: obra.id, kmIda: 60,
            gastos: { create: [gasto(10000, 'combustible', { estadoVerificacion: 'aprobado', montoAprobado: 8000 }), gasto(5000, 'comidas'), gasto(7000, 'otros', { estadoVerificacion: 'rechazado' })] },
        } });
        c = await cuenta();
        assert.equal(fila(c, 'viatico').costo, 13000);
        assert.equal(c.viajes[0].km, 120);
        assert.equal(c.faltantes.viajesSinRendir, 1);
        assert.equal(c.faltantes.combustibleRepetido, 8000);
        ok('los viajes suman solos lo aprobado, y avisa el combustible que puede repetirse');

        // ── Materiales ──
        const mat = (proyectoId: string, x: object) => prisma.materialProyecto.create({ data: { proyectoId, nombre: 'TEST cable', codigo: cod, cantidadEntregada: 10, precioVenta: 1210, ...x } });
        await Promise.all([mat(obra.id, { createdAt: new Date() }), mat(obra.id, { codigo: null, nombre: 'Suelto', cantidadEntregada: 1, precioVenta: 121 }), mat(otra.id, { codigo: `00${cod}`, createdAt: new Date('2026-08-01') })]);
        c = await cuenta();
        assert.equal(c.preciosConIva, true);
        assert.equal(fila(c, 'materiales').venta, 10100);
        assert.equal(fila(c, 'materiales').costo, 7000);
        assert.equal(c.faltantes.materialesSinCosto, 1);
        const o = await cuenta(otra.id);
        assert.equal(fila(o, 'materiales').venta, 12100);
        assert.equal(fila(o, 'materiales').costo, 7000);
        assert.equal(o.materials[0].aproximado, true);
        ok('materiales a costo de proveedor; la venta queda sin IVA según la lista; lo viejo, aproximado');

        await prisma.productoHistorial.create({ data: { productoId: producto.id, tipo: 'CAMBIO_COSTO', campo: 'costo', valorAnterior: '650', valorNuevo: '700', origen: 'TEST', createdAt: new Date(Date.now() + 60_000) } });
        assert.equal(fila(await cuenta(), 'materiales').costo, 6500);
        const manual = (clave: string, costoUnitario: number | null, como = supervisor.id) => materialPUT(req(`/api/projects/${obra.id}/cost/material-costo`, como, 'PUT', { clave, costoUnitario }), ctx({ id: obra.id }));
        assert.equal((await manual('Suelto', 80, operador.id)).status, 403);
        assert.equal((await manual('no está', 80)).status, 404);
        await manual('Suelto', 80);
        await manual(cod, 600);
        c = await cuenta();
        assert.equal(fila(c, 'materiales').costo, 6080);
        assert.equal(c.faltantes.materialesSinCosto, 0);
        await manual(cod, null);
        assert.equal(fila(await cuenta(), 'materiales').costo, 6580);
        ok('un cambio de costo posterior no mueve lo entregado; el costo se corrige a mano y se puede volver atrás');

        // ── Total y permisos ──
        c = await cuenta();
        assert.equal(c.cuenta.costo, 60000 + 180000 + 200000 + 13000 + 6580);
        assert.equal(c.cuenta.margen.importe, 10100 - c.cuenta.costo);
        const s = await cuenta(obra.id, supervisor.id);
        assert.equal(s.cuenta.costo, null);
        assert.equal(s.cuenta.margen, null);
        assert.equal(s.cuenta.costoVisible, c.cuenta.costo);
        assert.equal(fila(s, 'mano_obra').costo, null);
        assert.equal((await cuentaGET(req(`/api/projects/${obra.id}/cost`, operador.id), ctx({ id: obra.id }))).status, 403);
        ok('total y margen con todos los rubros; sin permiso de mano de obra no hay total ni margen');

        assert.ok((await prisma.auditLog.count({ where: { userId: supervisor.id, entity: 'PROYECTO_COSTO' } })) >= 5);
        ok('las cargas quedan en auditoría');
        console.log(`\n${pasos} pasos OK`);
    } finally {
        await prisma.viaje.deleteMany({ where: { codigo: `TEST-${sx}` } });
        await prisma.project.deleteMany({ where: { id: { in: [obra.id, otra.id] } } });
        await prisma.recursoCosto.deleteMany({ where: { id: { in: recursos } } });
        await prisma.producto.delete({ where: { id: producto.id } });
        await prisma.proveedorVentas.delete({ where: { id: proveedor.id } });
        await prisma.listaPrecio.deleteMany({ where: { id: { in: [conIva.id, neta.id] } } });
        await prisma.auditLog.deleteMany({ where: { userId: { in: [admin.id, supervisor.id, operador.id] } } });
        await prisma.operator.deleteMany({ where: { id: { in: [admin.id, supervisor.id, operador.id] } } });
    }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
