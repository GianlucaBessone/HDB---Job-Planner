/**
 * Integración: panel de rentabilidad (fase 4). Mismos números que la ficha de cada proyecto, permisos, alertas,
 * proyección al cierre y margen mínimo, llamando a las rutas reales.
 *
 *   DATABASE_URL=<base de PRUEBA> npx tsx scripts/test-panel-rentabilidad.ts
 *
 * Crea sus propios datos y los borra al terminar. No correr contra una base con datos reales.
 */
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import { GET, PUT } from '../app/api/costos/panel/route';
import { GET as cuentaGET } from '../app/api/projects/[id]/cost/route';
import { hoyArgentina, sumarDias } from '../lib/presupuestosServicio/calculos';
import type { FilaPanel, RespuestaPanel } from '../lib/costos/panel';

const sx = Date.now().toString().slice(-6);
const hoy = hoyArgentina();
const req = (url: string, userId: string, method = 'GET', body?: unknown) =>
    new NextRequest(`http://localhost${url}`, { method, headers: { 'x-user-id': userId, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
let pasos = 0;
const ok = (t: string) => { pasos++; console.log(`  ✓ ${t}`); };

async function main() {
    const persona = (nombre: string, role: string) => prisma.operator.create({ data: { nombreCompleto: `TEST ${nombre} ${sx}`, etiquetas: [], role } });
    const [admin, supervisor, qa] = await Promise.all([persona('Admin', 'admin'), persona('Super', 'supervisor'), persona('Qa', 'qa')]);
    const minimoAntes = await prisma.configOption.findMany({ where: { category: 'COSTOS_MARGEN_MINIMO' } });
    const clientes = await Promise.all(['A', 'B'].map((n) => prisma.hdbClient.create({ data: { nombre: `TEST ${n} ${sx}` } })));
    const proyecto = (nombre: string, data: object = {}) => prisma.project.create({ data: { nombre: `TEST ${nombre} ${sx}`, clientId: clientes[0].id, estado: 'activo', ...data } });
    const [enCurso, terminado, otroCliente, vacio, interno, archivado] = await Promise.all([
        proyecto('en curso', { horasEstimadas: 40 }), proyecto('terminado', { estado: 'finalizado' }), proyecto('otro cliente', { clientId: clientes[1].id }),
        proyecto('vacio'), proyecto('interno', { noEnMetricas: true }), proyecto('archivado', { estado: 'archivado' }),
    ]);
    const propios = [enCurso, terminado, otroCliente, vacio, interno, archivado].map((p) => p.id);
    const panel = async (como = admin.id) => (await (await GET(req('/api/costos/panel', como))).json()) as RespuestaPanel;
    const fila = async (id: string) => (await panel()).filas.find((f) => f.id === id) as FilaPanel;

    try {
        // Valor hora 1000 en los dos primeros; costo hora 600, con 50 % de recargo solo para el cliente B
        await prisma.operadorCondicion.create({ data: { operatorId: supervisor.id, vigenteDesde: sumarDias(hoy, -90), costoHora: 600 } });
        await prisma.recargoCostoHora.create({ data: { clientId: clientes[1].id, vigenteDesde: sumarDias(hoy, -90), porcentaje: 50 } });
        await prisma.proyectoTarifa.createMany({ data: [enCurso, terminado, otroCliente].map((p) => ({ projectId: p.id, operatorId: supervisor.id, valorHora: 1000 })) });
        const horas = (projectId: string, operatorId: string, n: number, fecha = hoy) => prisma.timeEntry.create({ data: { projectId, operatorId, fecha, horasTrabajadas: n } });
        await horas(enCurso.id, supervisor.id, 10, sumarDias(hoy, -10));
        await horas(terminado.id, supervisor.id, 10, sumarDias(hoy, -30));
        await horas(terminado.id, qa.id, 5, sumarDias(hoy, -20)); // sin costo cargado
        await horas(otroCliente.id, supervisor.id, 10);
        await prisma.proyectoTarea.createMany({ data: [{ projectId: enCurso.id, descripcion: 'x', horasEstimadas: 10, completada: true }, { projectId: enCurso.id, descripcion: 'y', horasEstimadas: 30 }] });

        // ── Permisos ──
        for (const p of [supervisor, qa]) {
            const r = await GET(req('/api/costos/panel', p.id));
            assert.equal(r.status, 403);
            assert.equal('filas' in (await r.json()), false);
            assert.equal((await PUT(req('/api/costos/panel', p.id, 'PUT', { margenMinimo: 5 }))).status, 403);
        }
        const permitir = (clave: string, efecto = 'permitir') => prisma.operatorPermiso.create({ data: { operatorId: supervisor.id, clave, efecto } });
        await permitir('funcion:mano_obra.costos_ver');
        const habilitado = await panel(supervisor.id);
        assert.ok(habilitado.filas.length >= 4);
        assert.equal(habilitado.puedeConfigurar, false);
        await permitir('funcion:proyectos.costos', 'denegar');
        assert.equal((await GET(req('/api/costos/panel', supervisor.id))).status, 403);
        ok('permisos: solo quien ve el costo de mano de obra; se habilita y se quita desde el gestor de permisos');

        // ── Qué proyectos entran ──
        const { filas } = await panel();
        const ids = new Set(filas.map((f) => f.id));
        assert.deepEqual(propios.map((id) => ids.has(id)), [true, true, true, true, false, false]);
        ok('no entran los internos ni los archivados');

        // ── Mismos números que la ficha, para todos los proyectos de la base ──
        for (const f of filas) {
            const c = await (await cuentaGET(req(`/api/projects/${f.id}/cost`, admin.id), { params: Promise.resolve({ id: f.id }) })).json();
            assert.deepEqual([f.venta, f.costo, f.previsto, f.horas, f.finalizado], [c.cuenta.venta, c.cuenta.costo, c.cuenta.previsto?.costo ?? null, c.resumen.horas, c.finalizado], f.nombre);
        }
        ok(`panel igual a la ficha en ${filas.length} proyectos`);

        // ── Proyección, recargo por cliente y datos faltantes ──
        const a = await fila(enCurso.id);
        assert.deepEqual([a.venta, a.costo, a.avance], [10000, 6000, 0.25]);
        assert.deepEqual(a.proyeccion, { costo: 24000, metodo: 'tareas' });
        assert.deepEqual([a.referencia.tipo, a.referencia.porcentaje, a.confianza], ['a_la_fecha', 0.4, 'completo']);
        assert.deepEqual([a.desde, a.hasta], [sumarDias(hoy, -10), hoy]);
        assert.equal((await fila(otroCliente.id)).costo, 9000);
        const b = await fila(terminado.id);
        assert.deepEqual([b.proyeccion, b.referencia.tipo, b.confianza, b.hasta], [null, 'final', 'incompleto', sumarDias(hoy, -20)]);
        assert.match(b.motivos[0], /^5 h/);
        const v = await fila(vacio.id);
        assert.deepEqual([v.confianza, v.alertas], ['sin_movimiento', []]);
        ok('proyección por avance, recargo de cada cliente y horas sin costo');

        // ── Margen mínimo ──
        const poner = (margenMinimo: unknown) => PUT(req('/api/costos/panel', admin.id, 'PUT', { margenMinimo }));
        for (const malo of [-1, 100, '20', null]) assert.equal((await poner(malo)).status, 400);
        assert.equal((await poner(39)).status, 200);
        assert.deepEqual((await fila(enCurso.id)).alertas, []);
        assert.equal((await poner(41)).status, 200);
        assert.equal((await panel()).margenMinimo, 41);
        assert.deepEqual((await fila(enCurso.id)).alertas, ['margen_bajo']);
        assert.equal(await prisma.configOption.count({ where: { category: 'COSTOS_MARGEN_MINIMO' } }), 1);
        await prisma.project.update({ where: { id: otroCliente.id }, data: { horasEstimadas: 8 } });
        await prisma.proyectoTarifa.updateMany({ where: { projectId: otroCliente.id }, data: { valorHora: 800 } });
        assert.deepEqual((await fila(otroCliente.id)).alertas, ['perdida', 'horas_excedidas']);
        ok('margen mínimo configurable y alertas de pérdida y horas');
    } finally {
        await prisma.configOption.deleteMany({ where: { category: 'COSTOS_MARGEN_MINIMO' } });
        if (minimoAntes.length) await prisma.configOption.createMany({ data: minimoAntes });
        await prisma.timeEntry.deleteMany({ where: { projectId: { in: propios } } });
        await prisma.project.deleteMany({ where: { id: { in: propios } } });
        await prisma.hdbClient.deleteMany({ where: { id: { in: clientes.map((c) => c.id) } } });
        await prisma.operator.deleteMany({ where: { id: { in: [admin.id, supervisor.id, qa.id] } } });
    }
    console.log(`\nOK: ${pasos} pasos`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
