/**
 * Integración: costos de mano de obra (fase 1). Permisos, vigencias, recargos, valores por proyecto y margen,
 * llamando a las rutas reales.
 *
 *   DATABASE_URL=<base de PRUEBA> npx tsx scripts/test-costos-mano-obra.ts
 *
 * Crea sus propios datos y los borra al terminar (salvo el proyecto cotizado: su presupuesto aceptado no se borra). Reemplaza temporalmente los factores de horas extra: no correr
 * contra una base con datos reales.
 */
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import { GET as costosGET, POST as costosPOST, DELETE as costosDELETE } from '../app/api/mano-obra/costos/route';
import { GET as recargosGET } from '../app/api/mano-obra/recargos/route';
import { GET as costoProyectoGET } from '../app/api/projects/[id]/cost/route';
import { GET as valoresGET, PUT as valoresPUT } from '../app/api/projects/[id]/valores-hora/route';
import { PATCH as operadorPATCH, GET as operadoresGET } from '../app/api/operators/route';
import { hoyArgentina, sumarDias } from '../lib/presupuestosServicio/calculos';

const sx = Date.now().toString().slice(-6);
const hoy = hoyArgentina();
const dia = (n: number) => sumarDias(hoy, n);
const req = (url: string, userId: string, method = 'GET', body?: unknown) =>
    new NextRequest(`http://localhost${url}`, { method, headers: { 'x-user-id': userId, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
let pasos = 0;
const ok = (t: string) => { pasos++; console.log(`  ✓ ${t}`); };

async function main() {
    const persona = (nombre: string, role: string, categoria?: string) =>
        prisma.operator.create({ data: { nombreCompleto: `TEST ${nombre} ${sx}`, etiquetas: [], role, manoObraCategoriaId: categoria } });
    const [oficial, ayudante] = await Promise.all(
        [['Oficial', 20000], ['Ayudante', 12000]].map(([n, v]) => prisma.manoObraCategoria.create({ data: { nombre: `TEST ${n} ${sx}`, valorHora: v as number } }))
    );
    const [admin, supervisor, ana, leo] = await Promise.all([persona('Admin', 'admin'), persona('Super', 'supervisor'), persona('Ana', 'operador', ayudante.id), persona('Leo', 'operador')]);
    const iff = await prisma.hdbClient.create({ data: { nombre: `TEST IFF ${sx}` } });
    const [obra, cotizada] = await Promise.all(['Obra', 'Cotizada'].map((n) => prisma.project.create({ data: { nombre: `TEST ${n} ${sx}`, clientId: iff.id } })));
    const factores = await prisma.factorCostoExtra.findMany();
    await prisma.factorCostoExtra.deleteMany();

    const cargar = async (json: Record<string, unknown>, como = admin.id) => {
        const r = await costosPOST(req('/api/mano-obra/costos', como, 'POST', json));
        return { status: r.status, body: await r.json() };
    };
    const costo = async (id = obra.id, como = admin.id) => (await costoProyectoGET(req(`/api/projects/${id}/cost`, como), ctx(id))).json();
    const horas = (operatorId: string, fecha: string, h: number, c = {}, projectId = obra.id) =>
        prisma.timeEntry.create({ data: { operatorId, projectId, fecha, horasTrabajadas: h, ...c } });

    try {
        await horas(ana.id, dia(-20), 8);
        await horas(ana.id, dia(-1), 8);
        await horas(ana.id, dia(-1), 2, { isExtra: true });
        await horas(ana.id, dia(-1), 3, { isDevolucion: true });
        await horas(leo.id, dia(-1), 5);

        let c = await costo();
        assert.equal(c.costoManoObra.total, 0);
        assert.equal(c.costoManoObra.horasSinCosto, 23);
        assert.equal(c.resumen.ventaManoObra, 20 * 12000);
        ok('sin costos cargados: horas avisadas y venta con el valor general (extras dobles, sin devoluciones)');

        // ── Permisos ──
        assert.equal((await cargar({ tipo: 'posicion', categoriaId: ayudante.id, costoHora: 1, vigenteDesde: hoy }, supervisor.id)).status, 403);
        assert.equal((await costosGET(req('/api/mano-obra/costos', supervisor.id))).status, 403);
        assert.equal((await recargosGET(req(`/api/mano-obra/recargos?projectId=${obra.id}`, supervisor.id))).status, 403);
        ok('un supervisor no ve ni carga costos por defecto');

        // ── Vigencias ──
        assert.equal((await cargar({ tipo: 'posicion', categoriaId: ayudante.id, costoHora: 5000, vigenteDesde: dia(-30) })).status, 200);
        assert.equal((await cargar({ tipo: 'posicion', categoriaId: ayudante.id, costoHora: 6000, vigenteDesde: dia(-5) })).status, 200);
        c = await costo();
        assert.equal(c.costoManoObra.total, 8 * 5000 + 12 * 6000);
        assert.equal(c.costoManoObra.horasSinCosto, 5);
        ok('cada hora se costea con lo que regía ese día');

        // ── Ascenso desde Usuarios ──
        assert.equal((await operadorPATCH(req(`/api/operators?id=${ana.id}`, supervisor.id, 'PATCH', { manoObraCategoriaId: oficial.id }))).status, 200);
        await cargar({ tipo: 'posicion', categoriaId: oficial.id, costoHora: 9000, vigenteDesde: dia(-30) });
        assert.equal((await costo()).costoManoObra.total, 112000);
        await horas(ana.id, hoy, 1);
        assert.equal((await costo()).costoManoObra.total, 121000);
        ok('un ascenso rige desde hoy y no cambia lo trabajado');

        // ── Costo propio ──
        assert.equal((await cargar({ tipo: 'persona', operatorId: leo.id, categoriaId: ayudante.id, costoHora: null, vigenteDesde: dia(5) })).status, 400);
        await cargar({ tipo: 'persona', operatorId: leo.id, categoriaId: null, costoHora: 7000, vigenteDesde: dia(-3) });
        c = await costo();
        assert.equal(c.costoManoObra.total, 156000);
        assert.equal(c.costoManoObra.horasSinCosto, 0);
        ok('costo propio de una persona; un cambio de posición a futuro se rechaza');

        // ── Recargo de cliente y de proyecto ──
        await cargar({ tipo: 'recargo_cliente', clientId: iff.id, porcentaje: 20, vigenteDesde: dia(-60) });
        assert.equal((await costo()).costoManoObra.total, 156000 * 1.2);
        await cargar({ tipo: 'recargo_proyecto', projectId: obra.id, porcentaje: 10, vigenteDesde: dia(-60) });
        c = await costo();
        assert.equal(Math.round(c.costoManoObra.total), 171600);
        assert.deepEqual(c.costoManoObra.recargo, { porcentaje: 10, origen: 'proyecto' });
        const rec = await (await recargosGET(req(`/api/mano-obra/recargos?projectId=${obra.id}`, admin.id))).json();
        await costosDELETE(req(`/api/mano-obra/costos?tipo=recargo&id=${rec.historial[0].id}`, admin.id, 'DELETE'));
        assert.equal((await costo()).costoManoObra.total, 187200);
        ok('recargo del cliente (IFF +20 %); el del proyecto lo reemplaza y al quitarlo vuelve');

        // ── Extras y aumento ──
        await cargar({ tipo: 'factor_extra', factor: 1.5, vigenteDesde: dia(-60) });
        assert.equal(Math.round((await costo()).costoManoObra.total), Math.round((156000 - 6000) * 1.2));
        await cargar({ tipo: 'factor_extra', factor: 2, vigenteDesde: dia(-60) });
        const antes = (await costo()).costoManoObra.total;
        assert.equal((await cargar({ tipo: 'aumento', porcentaje: 10, alcance: 'todo', vigenteDesde: dia(-4) })).status, 409);
        assert.equal((await cargar({ tipo: 'aumento', porcentaje: 10, alcance: 'todo', vigenteDesde: dia(1) })).status, 200);
        assert.equal((await cargar({ tipo: 'aumento', porcentaje: 10, alcance: 'todo', vigenteDesde: dia(1) })).status, 409);
        assert.equal((await costo()).costoManoObra.total, antes);
        const g = await (await costosGET(req('/api/mano-obra/costos', admin.id))).json();
        assert.equal(g.posiciones.find((p: any) => p.id === ayudante.id).historial[0].costoHora, 6600);
        assert.equal(g.personas.find((p: any) => p.id === leo.id).historial[0].costoHora, 7700);
        ok('factor de extras configurable; el aumento no toca lo anterior ni se aplica dos veces');

        // ── Valores hora del proyecto ──
        const put = (id: string, json: unknown) => valoresPUT(req(`/api/projects/${id}/valores-hora`, supervisor.id, 'PUT', json), ctx(id));
        assert.equal((await put(obra.id, { posiciones: [{ id: oficial.id, valorHora: 25000 }], personas: [{ id: leo.id, valorHora: 18000 }] })).status, 200);
        c = await costo();
        assert.equal(c.resumen.ventaManoObra, 21 * 25000 + 5 * 18000);
        assert.equal(c.personas.find((p: any) => p.id === leo.id).origenTarifa, 'proyecto_persona');
        await put(obra.id, { personas: [{ id: leo.id, valorHora: null }] });
        const v = await (await valoresGET(req(`/api/projects/${obra.id}/valores-hora`, supervisor.id), ctx(obra.id))).json();
        assert.equal(v.personas.find((p: any) => p.id === leo.id).valorProyecto, null);
        ok('valor hora del proyecto por posición y persona, y vuelta al general');

        // ── Proyecto con presupuesto ──
        await horas(ana.id, hoy, 10, {}, cotizada.id);
        const pres = await prisma.presupuestoServicio.create({ data: { numero: `TEST-${sx}`, clienteNombre: 'x', titulo: 'x', estado: 'aceptado', proyectoId: cotizada.id, versiones: { create: { version: 1 } } }, include: { versiones: true } });
        await prisma.presupuestoServicioSnapshot.create({ data: { presupuestoId: pres.id, versionId: pres.versiones[0].id, numeroVersion: 1, hashSha256: 'x', fechaAceptacion: hoy, datos: { totales: { netoManoObra: 300000, horasTotales: 12 } } } });
        assert.equal((await put(cotizada.id, { posiciones: [{ id: oficial.id, valorHora: 1 }] })).status, 409);
        c = await costo(cotizada.id);
        assert.equal(c.resumen.ventaManoObra, 300000);
        assert.equal(c.costoManoObra.total, 108000);
        assert.equal(c.costoManoObra.margen.porcentaje, 0.64);
        ok('con presupuesto la venta es la cotizada, no se editan valores y el margen sale del costo real');

        // ── Fugas ──
        for (const id of [obra.id, cotizada.id]) {
            const s = await costo(id, supervisor.id);
            assert.equal(s.costoManoObra, null);
            assert.equal(s.cuenta.costo, null);
            assert.equal(s.cuenta.margen, null);
            assert.equal(s.cuenta.costoVisible, 0);
            assert.equal(s.cuenta.filas.find((f: any) => f.id === 'mano_obra').costo, null);
            assert.equal(s.faltantes.horasSinCosto, 0);
            assert.ok(s.personas.length > 0 && !/costo|aproximado|horasSinCosto/i.test(JSON.stringify(s.personas)));
        }
        assert.ok(!/costoHora|condicionesLaborales/.test(JSON.stringify(await (await operadoresGET(req('/api/operators', ana.id))).json())));
        const logs = await prisma.auditLog.findMany({ where: { entity: 'COSTO_MANO_OBRA', userId: admin.id } });
        assert.ok(logs.length > 5 && !/costoHora/.test(JSON.stringify(logs)));
        ok('sin permiso no viaja ningún costo, ni en usuarios ni en auditoría');

        await prisma.operatorPermiso.create({ data: { operatorId: supervisor.id, clave: 'funcion:mano_obra.costos_ver', efecto: 'permitir' } });
        assert.ok((await costo(obra.id, supervisor.id)).costoManoObra.total > 0);
        assert.equal((await cargar({ tipo: 'factor_extra', factor: 3, vigenteDesde: hoy }, supervisor.id)).status, 403);
        ok('con el permiso especial, el supervisor ve los costos pero no los carga');
        console.log(`\n${pasos} pasos OK`);
    } finally {
        const presupuestos = await prisma.presupuestoServicio.findMany({ where: { numero: `TEST-${sx}` } });
        if (!presupuestos.length) await prisma.project.deleteMany({ where: { id: { in: [obra.id, cotizada.id] } } });
        await prisma.project.deleteMany({ where: { id: obra.id } });
        await prisma.auditLog.deleteMany({ where: { userId: { in: [admin.id, supervisor.id] } } });
        await prisma.operator.deleteMany({ where: { id: { in: [admin.id, supervisor.id, ana.id, leo.id] } } });
        await prisma.manoObraCategoria.deleteMany({ where: { id: { in: [oficial.id, ayudante.id] } } });
        await prisma.factorCostoExtra.deleteMany();
        await prisma.factorCostoExtra.createMany({ data: factores });
    }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
