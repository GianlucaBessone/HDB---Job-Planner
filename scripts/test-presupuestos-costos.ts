/**
 * Integración: presupuestos completos (fase 3 de costos). Vehículos, equipos y viáticos cotizados, costo previsto,
 * permisos, revisiones, copia congelada y comparación con el costo real del proyecto, llamando a las rutas reales.
 *
 *   DATABASE_URL=<base de PRUEBA> npx tsx scripts/test-presupuestos-costos.ts
 *
 * Crea sus propios datos y los borra al terminar. No correr contra una base con datos reales.
 */
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import { POST as crearPOST } from '../app/api/presupuestos-servicio/route';
import { GET as verGET, PUT as editarPUT } from '../app/api/presupuestos-servicio/[id]/route';
import { POST as estadoPOST } from '../app/api/presupuestos-servicio/[id]/estado/route';
import { POST as revisionPOST } from '../app/api/presupuestos-servicio/[id]/revisiones/route';
import { POST as duplicarPOST } from '../app/api/presupuestos-servicio/[id]/duplicar/route';
import { GET as pdfGET } from '../app/api/presupuestos-servicio/[id]/pdf/route';
import { POST as previstoPOST } from '../app/api/presupuestos-servicio/costo-previsto/route';
import { GET as recursosGET } from '../app/api/presupuestos-servicio/recursos/route';
import { GET as cuentaGET } from '../app/api/projects/[id]/cost/route';
import { GET as pvrGET } from '../app/api/projects/[id]/presupuesto-vs-real/route';
import { hashDatos, verificarSnapshot } from '../lib/presupuestosServicio/servicio';
import { crearProyectoWizard, wizardSchema } from '../lib/proyectos/wizard';
import { hoyArgentina, sumarDias } from '../lib/presupuestosServicio/calculos';

const sx = Date.now().toString().slice(-6);
const hoy = hoyArgentina();
const dia = (n: number) => sumarDias(hoy, n);
const req = (url: string, userId: string, method = 'GET', body?: unknown) =>
    new NextRequest(`http://localhost${url}`, { method, headers: { 'x-user-id': userId, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
let pasos = 0;
const ok = (t: string) => { pasos++; console.log(`  ✓ ${t}`); };
const P = '/api/presupuestos-servicio';

async function main() {
    const persona = (nombre: string, role: string, extra = {}) => prisma.operator.create({ data: { nombreCompleto: `TEST ${nombre} ${sx}`, etiquetas: [], role, ...extra } });
    const [oficial, ayudante, sinNada] = await Promise.all(['Oficial', 'Ayudante', 'SinCosto'].map((n) => prisma.manoObraCategoria.create({ data: { nombre: `TEST ${n} ${sx}`, valorHora: 20000 } })));
    const [admin, supervisor, qa, limitado, ana] = await Promise.all([
        persona('Admin', 'admin'), persona('Super', 'supervisor'), persona('Qa', 'qa'), persona('Limitado', 'operador'), persona('Ana', 'operador', { manoObraCategoriaId: ayudante.id }),
    ]);
    // Puede armar presupuestos pero no ver costos
    await prisma.operatorPermiso.createMany({ data: ['presupuestos.ver', 'presupuestos.gestionar'].map((c) => ({ operatorId: limitado.id, clave: `funcion:${c}`, efecto: 'permitir' })) });
    const cliente = await prisma.hdbClient.create({ data: { nombre: `TEST IFF ${sx}` } });
    const lista = await prisma.listaPrecio.create({ data: { codigo: `TEST_${sx}`, nombre: 'TEST', ivaDiscriminado: false } });
    await prisma.costoHoraCategoria.create({ data: { categoriaId: oficial.id, vigenteDesde: dia(-60), costoHora: 10000 } });
    // La posición Ayudante no tiene costo: se cotiza con el propio de Ana
    await prisma.operadorCondicion.create({ data: { operatorId: ana.id, categoriaId: ayudante.id, costoHora: 6000, vigenteDesde: dia(-60) } });
    await prisma.recargoCostoHora.create({ data: { clientId: cliente.id, porcentaje: 20, vigenteDesde: dia(-60) } });
    const elevador = await prisma.recursoCosto.create({ data: { nombre: `TEST Elevador ${sx}`, clase: 'equipo', propiedad: 'alquilado', unidad: 'dia', costos: { create: { vigenteDesde: dia(-60), costo: 90000 } } } });
    const proveedor = await prisma.proveedorVentas.create({ data: { codigo: `T${sx}`, razonSocial: `TEST ${sx}` } });
    const producto = await prisma.producto.create({ data: { sku: `9${sx}`, descripcion: 'TEST cable', precioBase: 1000, proveedores: { create: { proveedorId: proveedor.id, costo: 700 } } } });
    const presupuestos: string[] = [];
    let proyectoId = '';

    const mo = (categoriaId: string, horas: number) => ({ categoriaId, categoriaNombre: 'x', modo: 'costo', horas, valorHora: 24200, importe: 0, ivaPorcentaje: 21 });
    const adicionales = [
        { rubro: 'equipo', recursoId: elevador.id, descripcion: 'Elevador tijera', unidad: 'dia', cantidad: 3, costoUnitario: 90000, precioUnitario: 145200, ivaPorcentaje: 21 },
        { rubro: 'viatico', recursoId: null, descripcion: 'Comidas internas', unidad: 'unidad', cantidad: 10, costoUnitario: 24000, precioUnitario: 0, ivaPorcentaje: 21 },
    ];
    const contenido = {
        clienteId: cliente.id, titulo: `TEST completo ${sx}`, listaPrecioId: lista.id, operariosSimultaneos: 2,
        tareas: [{ descripcion: 'Montaje', manoObra: [mo(oficial.id, 10), mo(ayudante.id, 10)] }],
        materiales: [{ productoId: producto.id, sku: producto.sku, descripcion: 'Cable', unidad: 'M', cantidad: 100, precioUnitario: 1210, ivaPorcentaje: 21 }],
        adicionales,
    };
    const crear = async (json: object, como = admin.id) => {
        const r = await crearPOST(req(P, como, 'POST', json));
        const b = await r.json();
        if (r.status === 201) presupuestos.push(b.presupuesto.id);
        return { status: r.status, id: b.presupuesto?.id as string, error: b.error };
    };
    const ver = async (id: string, como = admin.id) => (await verGET(req(`${P}/${id}`, como), ctx(id))).json();
    const estado = async (id: string, json: object, como = admin.id) => (await estadoPOST(req(`${P}/${id}/estado`, como, 'POST', json), ctx(id))).json();
    const previsto = async (id: string | null, como = admin.id) => {
        const r = await previstoPOST(req(`${P}/costo-previsto`, como, 'POST', {
            presupuestoId: id, clienteId: cliente.id,
            manoObra: [{ categoriaId: oficial.id, horas: 10 }, { categoriaId: ayudante.id, horas: 10 }, { categoriaId: sinNada.id, horas: 4 }, { categoriaId: null, horas: 1 }],
            materiales: [{ productoId: producto.id, cantidad: 100 }, { productoId: null, cantidad: 5 }],
        }));
        return { status: r.status, body: await r.json() };
    };

    try {
        // ── Alta ──
        const a = await crear(contenido);
        assert.equal(a.status, 201, a.error);
        let p = await ver(a.id);
        let v = p.versiones[0];
        assert.equal(v.adicionales.length, 2);
        assert.equal(v.total, 484000 + 121000 + 435600);
        assert.equal(v.neto, 400000 + 100000 + 360000);
        assert.equal((await crear({ ...contenido, tareas: [], materiales: [] })).status, 201);
        assert.equal((await crear({ ...contenido, tareas: [], materiales: [], adicionales: [] })).status, 400);
        assert.equal((await crear({ ...contenido, adicionales: [{ ...adicionales[0], cantidad: 0 }] })).status, 400);
        ok('se cotizan vehículos, equipos y viáticos, y suman al total');

        // ── Costo previsto ──
        let c = await previsto(a.id);
        assert.equal(c.body.manoObra.costo, (10 * 10000 + 10 * 6000) * 1.2);
        assert.equal(c.body.manoObra.horasSinCosto, 5);
        assert.equal(c.body.manoObra.recargo.porcentaje, 20);
        assert.deepEqual([c.body.materiales.costo, c.body.materiales.sinCosto], [70000, 1]);
        for (const como of [supervisor.id, qa.id]) {
            c = await previsto(a.id, como);
            assert.equal(c.body.manoObra, null);
            assert.equal(c.body.materiales.costo, 70000);
        }
        assert.equal((await previsto(a.id, limitado.id)).status, 403);
        ok('costo previsto por posición (o promedio de su gente), con el recargo del cliente; mano de obra solo con permiso');

        // ── Sin permiso para ver costos ──
        p = await ver(a.id, limitado.id);
        assert.equal(p.versiones[0].adicionales.length, 2);
        assert.ok(!/costoUnitario/.test(JSON.stringify(p)));
        const rec = await (await recursosGET(req(`${P}/recursos`, limitado.id))).json();
        assert.ok(rec.recursos.some((r: any) => r.id === elevador.id) && !/"costo"/.test(JSON.stringify(rec)) && rec.tarifa === null);
        assert.equal((await (await recursosGET(req(`${P}/recursos`, admin.id))).json()).recursos.find((r: any) => r.id === elevador.id).costo, 90000);
        // Edita cantidades y agrega una línea del listado: los costos se conservan o salen del listado, no del navegador
        const lineas = p.versiones[0].adicionales.map((x: any) => ({ ...x, costoUnitario: 1 }));
        lineas[0].cantidad = 4;
        lineas.push({ ...adicionales[0], costoUnitario: 1, cantidad: 1 }, { ...adicionales[1], descripcion: 'Flete', costoUnitario: 1 });
        const r = await editarPUT(req(`${P}/${a.id}`, limitado.id, 'PUT', { ...contenido, adicionales: lineas }), ctx(a.id));
        assert.equal(r.status, 200);
        assert.ok(!/costoUnitario/.test(await r.text()));
        v = (await ver(a.id)).versiones[0];
        assert.deepEqual(v.adicionales.map((x: any) => [x.cantidad, x.costoUnitario]), [[4, 90000], [10, 24000], [1, 90000], [10, null]]);
        ok('quien no ve costos puede cotizar igual: no los recibe ni los puede pisar');

        // ── Un cliente viejo que no manda el campo no los borra ──
        const { adicionales: _a, ...sinCampo } = contenido;
        await editarPUT(req(`${P}/${a.id}`, admin.id, 'PUT', sinCampo), ctx(a.id));
        v = (await ver(a.id)).versiones[0];
        assert.equal(v.adicionales.length, 4);
        assert.equal(v.adicionales[0].costoUnitario, 90000);
        await editarPUT(req(`${P}/${a.id}`, admin.id, 'PUT', contenido), ctx(a.id));
        assert.equal((await ver(a.id)).versiones[0].adicionales.length, 2);
        ok('guardar sin mandar los adicionales los conserva');

        // ── Envío, revisión y duplicado ──
        await estado(a.id, { accion: 'enviar' });
        const rev = await (await revisionPOST(req(`${P}/${a.id}/revisiones`, limitado.id, 'POST', { nota: 'x' }), ctx(a.id))).json();
        assert.ok(!/costoUnitario/.test(JSON.stringify(rev)));
        p = await ver(a.id);
        assert.deepEqual(p.versiones.map((x: any) => [x.version, x.adicionales.map((y: any) => y.costoUnitario)]), [[2, [90000, 24000]], [1, [90000, 24000]]]);
        const dup = await (await duplicarPOST(req(`${P}/${a.id}/duplicar`, limitado.id, 'POST'), ctx(a.id))).json();
        presupuestos.push(dup.presupuesto.id);
        assert.deepEqual((await ver(dup.presupuesto.id)).versiones[0].adicionales.map((x: any) => x.costoUnitario), [90000, 24000]);
        ok('la nueva revisión y el duplicado conservan líneas y costos');

        const pdf = await pdfGET(req(`${P}/${a.id}/pdf`, admin.id), ctx(a.id));
        assert.equal(pdf.status, 200);
        assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
        ok('el PDF se genera');

        // ── Aceptación ──
        await estado(a.id, { accion: 'enviar' });
        const ac = await estado(a.id, { accion: 'aceptar', fechaAceptacion: hoy });
        assert.equal(ac.presupuesto.snapshot.integra, true);
        const s = await prisma.presupuestoServicioSnapshot.findUniqueOrThrow({ where: { presupuestoId: a.id } });
        const d = s.datos as any;
        assert.equal(d.adicionales.length, 1);
        assert.ok(!/costoUnitario|Comidas internas/.test(JSON.stringify(d)));
        assert.deepEqual(d.totales.netoRubros, { equipo: 360000 });
        // Una copia 1.0, sin los campos nuevos, se sigue verificando
        const vieja = structuredClone(d);
        delete vieja.adicionales; delete vieja.totales.netoAdicionales; delete vieja.totales.netoRubros;
        assert.ok(verificarSnapshot({ datos: vieja, hashSha256: hashDatos(vieja) }));
        ok('la copia congelada tiene lo cotizado, sin costos ni lo que no se cobra');

        // ── Proyecto: previsto contra real ──
        const proj = await crearProyectoWizard(
            wizardSchema.parse({ presupuestoId: a.id, nombre: `TEST obra ${sx}`, clientId: cliente.id, fechaInicio: hoy, fechaFin: hoy, tareas: [{ descripcion: 'Montaje', horasEstimadas: 20 }] }) as any,
            { id: admin.id, nombre: admin.nombreCompleto }, { puedeConvertir: true }
        );
        proyectoId = proj.id;
        const cuenta = async (como: string) => (await cuentaGET(req(`/api/projects/${proj.id}/cost`, como), ctx(proj.id))).json();
        const fila = (x: any, id: string) => x.cuenta.filas.find((f: any) => f.id === id);
        let k = await cuenta(admin.id);
        assert.deepEqual([fila(k, 'mano_obra').previsto, fila(k, 'materiales').previsto, fila(k, 'equipo').previsto, fila(k, 'viatico').previsto], [192000, 70000, 270000, 240000]);
        assert.deepEqual([fila(k, 'equipo').venta, fila(k, 'viatico').venta], [360000, null]);
        assert.equal(k.cuenta.venta, 860000);
        assert.deepEqual(k.cuenta.previsto, { costo: 772000, margen: { importe: 88000, porcentaje: 88000 / 860000 } });
        assert.deepEqual(k.faltantes.rubrosSinCargar, ['Equipos y alquileres', 'Viajes y viáticos']);
        await prisma.proyectoCosto.create({ data: { projectId: proj.id, rubro: 'equipo', recursoId: elevador.id, descripcion: 'Elevador', fecha: hoy, cantidad: 5, unidad: 'dia', costoUnitario: 90000 } });
        k = await cuenta(admin.id);
        assert.equal(fila(k, 'equipo').costo, 450000);
        assert.deepEqual(k.faltantes.rubrosSinCargar, ['Viajes y viáticos']);
        ok('el proyecto compara lo cotizado, el costo previsto y el real, y avisa lo previsto sin cargar');

        k = await cuenta(supervisor.id);
        assert.deepEqual([fila(k, 'mano_obra').previsto, fila(k, 'mano_obra').costo, k.cuenta.previsto, k.cuenta.margen, k.faltantesPrevisto.horasSinCosto], [null, null, null, null, 0]);
        assert.equal(fila(k, 'equipo').previsto, 270000);
        assert.ok(!/192000|772000/.test(JSON.stringify(k)));
        ok('sin permiso de mano de obra no se ve su costo previsto ni el margen');

        // ── Un aumento posterior no cambia lo previsto ──
        await prisma.costoHoraCategoria.create({ data: { categoriaId: oficial.id, vigenteDesde: dia(1), costoHora: 99000 } });
        await prisma.productoProveedorVentas.updateMany({ where: { productoId: producto.id }, data: { costo: 5000 } });
        await prisma.productoHistorial.create({ data: { productoId: producto.id, campo: 'costo', valorAnterior: '700', valorNuevo: '5000', tipo: 'CAMBIO_COSTO', origen: 'EDICION_DIRECTA' } });
        k = await cuenta(admin.id);
        assert.equal(k.cuenta.previsto.costo, 772000);
        ok('los aumentos posteriores al envío no cambian el costo previsto');

        const pvr = await (await pvrGET(req(`/api/projects/${proj.id}/presupuesto-vs-real`, qa.id), ctx(proj.id))).json();
        assert.deepEqual(pvr.monto.presupuestado, { manoObra: 400000, materiales: 100000, total: 500000, adicionales: 360000, cotizado: 860000 });
        ok('presupuestado vs. real separa los adicionales de lo comparable');
        console.log(`\n${pasos} pasos OK`);
    } finally {
        await prisma.$transaction([
            prisma.$executeRawUnsafe('ALTER TABLE "PresupuestoServicioSnapshot" DISABLE TRIGGER USER'),
            prisma.presupuestoServicioSnapshot.deleteMany({ where: { presupuestoId: { in: presupuestos } } }),
            prisma.$executeRawUnsafe('ALTER TABLE "PresupuestoServicioSnapshot" ENABLE TRIGGER USER'),
        ]);
        await prisma.presupuestoServicio.deleteMany({ where: { id: { in: presupuestos } } });
        if (proyectoId) await prisma.project.delete({ where: { id: proyectoId } });
        await prisma.recursoCosto.delete({ where: { id: elevador.id } });
        await prisma.producto.delete({ where: { id: producto.id } });
        await prisma.proveedorVentas.delete({ where: { id: proveedor.id } });
        await prisma.listaPrecio.delete({ where: { id: lista.id } });
        await prisma.hdbClient.delete({ where: { id: cliente.id } });
        const ids = [admin, supervisor, qa, limitado, ana].map((o) => o.id);
        await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
        await prisma.operator.deleteMany({ where: { id: { in: ids } } });
        await prisma.manoObraCategoria.deleteMany({ where: { id: { in: [oficial.id, ayudante.id, sinNada.id] } } });
    }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
