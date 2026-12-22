import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agregarOrdenes, agregarProyectos, filtrosDeBusqueda, finDeMes, FILTROS_TABLERO_INICIALES as F, opcionesTablero, type DatosTablero } from '@/lib/dashboard/agregacion';
import { estadoResumen, MAXIMO_LISTA_RESUMEN, resumirIndicadores } from '@/lib/okr/resumen';
import type { KpiFila, OkrFila, PlanFila } from '@/lib/okr/tipos';

const proyecto = (id: string, o: Record<string, unknown> = {}) => ({
    id, nombre: `Proyecto ${id}`, codigoProyecto: `PRY-${id}`, clientId: 'c1', cliente: 'Acme', estado: 'activo', activo: true,
    noEnMetricas: false, proyectoFijo: false, horasEstimadas: 100, horasConsumidas: 100, createdAt: '2026-10-10T12:00:00.000Z', ...o,
});

const datos = (o: Partial<DatosTablero> = {}): DatosTablero => ({
    projects: [
        proyecto('a', { horasEstimadas: 120, horasConsumidas: 100 }), // TPI 1,2: eficiente, ahorro 20
        proyecto('b', { horasEstimadas: 100, horasConsumidas: 100, createdAt: '2026-11-05T12:00:00.000Z' }), // exacto
        proyecto('c', { horasEstimadas: 80, horasConsumidas: 100, clientId: 'c2', cliente: 'Beta', createdAt: '2026-11-30T18:00:00.000Z' }), // desvío, exceso 20
        proyecto('d', { estado: 'finalizado', horasEstimadas: 50, horasConsumidas: 40 }),
        proyecto('e', { noEnMetricas: true, proyectoFijo: true, horasConsumidas: 30 }),
        proyecto('f', { activo: false }),
    ],
    operators: [{ id: 'o1', nombreCompleto: 'Ana', activo: true }, { id: 'o2', nombreCompleto: 'Luis', activo: false }],
    plannings: [{ blocks: [{ projectId: 'a', operatorNames: ['Ana', 'Luis'] }, { projectId: 'c', operatorNames: ['Ana'] }, { projectId: 'd', operatorNames: ['Luis'] }] }],
    clientDelays: [
        { projectId: 'a', area: 'Compras', motivo: 'Materiales', duracion: 6, fecha: '2026-10-02' },
        { projectId: 'c', area: 'Calidad', motivo: 'Permisos', duracion: 4, fecha: '2026-11-15' },
        { projectId: 'd', area: 'Compras', motivo: 'Acceso', duracion: 9, fecha: '2026-11-20' }, // proyecto finalizado: no cuenta con "active"
    ],
    ordenesServicio: [],
    ...o,
});

test('tablero: TPI ponderado, ahorro, clasificación y orden del balance', () => {
    const r = agregarProyectos(datos(), F);
    assert.equal(r.kpis.totalProjects, 3, 'sin finalizados, sin "NO en métricas" ni inactivos');
    assert.equal(r.kpis.avgIPT, 1, '(120 + 100 + 80) / 300');
    assert.equal(r.kpis.totalSavings, 0);
    assert.deepEqual(r.performance.classification, { eficiente: 1, exacto: 1, desvio: 1 });
    assert.deepEqual(r.performance.porProyecto.map(p => p.id), ['c', 'b', 'a'], 'del mayor exceso al mayor ahorro');
    assert.equal(r.performance.porProyecto[0].classification, 'desvio');
    assert.deepEqual(r.performance.trend, [{ label: '2026-10', ipt: 1.2 }, { label: '2026-11', ipt: 0.9 }]);
    assert.deepEqual(r.topClients, [{ id: 'c1', name: 'Acme', count: 2 }, { id: 'c2', name: 'Beta', count: 1 }], 'el cliente va con su id');
    assert.deepEqual(r.topOperators, [{ name: 'Ana', count: 2 }, { name: 'Luis', count: 1 }]);
    assert.equal(r.delays.totalHours, 10);
    assert.deepEqual(r.delays.topAreas, [{ name: 'Compras', hours: 6 }, { name: 'Calidad', hours: 4 }]);
});

test('tablero: filtros', () => {
    assert.equal(agregarProyectos(datos(), { ...F, estado: 'all' }).kpis.totalProjects, 4);
    assert.equal(agregarProyectos(datos(), { ...F, estado: 'finished' }).kpis.totalProjects, 1);
    const fijos = agregarProyectos(datos(), { ...F, estado: 'fijo' });
    assert.deepEqual(fijos.performance.hoursConsumption.map(p => p.id), ['e'], 'los fijos incluyen los "NO en métricas"');
    assert.equal(agregarProyectos(datos(), { ...F, clienteId: 'c2' }).kpis.totalProjects, 1);
    assert.equal(agregarProyectos(datos(), { ...F, operador: 'Luis' }).kpis.totalProjects, 1, 'solo los proyectos donde está planificado');
    assert.deepEqual(agregarProyectos(datos(), { ...F, clasificacion: 'desvio' }).performance.porProyecto.map(p => p.id), ['c']);
    const area = agregarProyectos(datos(), { ...F, area: 'Calidad' });
    assert.equal(area.delays.totalHours, 4);
    // "hasta" incluye todo el día: el proyecto c se creó el 30/11 a las 18:00.
    const nov = agregarProyectos(datos(), { ...F, desde: '2026-11-01', hasta: finDeMes('2026-11') });
    assert.deepEqual(nov.performance.porProyecto.map(p => p.id).sort(), ['b', 'c']);
    assert.equal(finDeMes('2026-02'), '2026-02-28');
    assert.equal(finDeMes('2028-02-10'), '2028-02-29');
    assert.equal(finDeMes('2026-11'), '2026-11-30', 'antes se usaba el 31 aunque el mes no lo tenga');
});

test('tablero: órdenes de servicio, sin inventar fechas de pago', () => {
    const os = (o: Record<string, unknown>) => ({
        projectId: 'a', project: { clientId: 'c1', codigoProyecto: 'PRY-a' }, fechaCreacion: '2026-11-03T12:00:00.000Z', cobroGenerado: true,
        cobroTotalFinal: 1000, cobroValorManoObra: 400, materiales: [], operadores: [{ operadorId: 'o1', horas: 4 }], firma: { fechaFirma: '2026-11-03T12:00:00.000Z' },
        cobroFechaGeneracion: '2026-11-05T12:00:00.000Z', cobroFechaPago: '2026-11-15T12:00:00.000Z', ...o,
    });
    const r = agregarOrdenes(datos({ ordenesServicio: [os({}), os({ cobroFechaPago: null, operadores: [{ operadorId: 'o1', horas: 2 }] }), os({ cobroGenerado: false, cobroFechaGeneracion: null, firma: null })] }), F);
    assert.equal(r.kpis.totalOrdenes, 3);
    assert.equal(r.kpis.facturadoTotal, 2000);
    assert.equal(r.kpis.globalAvgBillingTicket, 666.67);
    assert.equal(r.kpis.ocSinPago, 1);
    assert.deepEqual(r.trends.processTimes, [
        { name: 'Firma a Generación OC', days: 2, count: 2 },
        { name: 'Generación OC a Pago', days: 10, count: 1 },
    ], 'la OC sin pago no cuenta en el promedio');
    assert.deepEqual(r.trends.revenue.at(-1), { label: '2026-11', total: 2000, materiales: 1200, mo: 800 });
});

test('tablero: opciones y filtros de la URL', () => {
    const o = opcionesTablero(datos());
    assert.deepEqual(o.areas, ['Calidad', 'Compras']);
    assert.deepEqual(o.operadores, ['Ana', 'Luis']);
    assert.equal(o.proyectos.length, 5, 'sin el inactivo');
    const f = filtrosDeBusqueda(new URLSearchParams('estado=all&desde=2026-01-01&hasta=nada&clasificacion=otra&cliente=c1'));
    assert.deepEqual(f, { ...F, estado: 'all', desde: '2026-01-01', hasta: '', clasificacion: '', clienteId: 'c1' });
    assert.equal(filtrosDeBusqueda(new URLSearchParams('')).estado, 'active');
});

// ── Resumen de indicadores ────────────────────────────────────────

const kpi = (codigo: string, o: Partial<KpiFila> = {}): KpiFila => ({
    id: codigo, codigoKpi: codigo, nombre: codigo, estado: 'Activo', eliminadoEn: null, automatico: false, area: null, estadoCumplimiento: 'Cumple',
    pendiente: null, faltantes: 0, desactualizado: null, actualizacion: null, desvioSinTratar: false, ...o,
}) as KpiFila;
const periodo = { clave: '2026-11', inicio: '2026-11-01', fin: '2026-11-30', etiqueta: 'noviembre 2026' };
const plan = (id: string, o: Partial<PlanFila> = {}): PlanFila => ({ id, estado: 'Pendiente', eficacia: null, vencimiento: { estado: 'a_tiempo', dias: 10, texto: '' }, ...o }) as PlanFila;
const okr = (o: Partial<OkrFila> = {}): OkrFila => ({ estado: 'Activo', conDatos: 1, porcentajeAvance: 80, motivos: [], ...o }) as OkrFila;

test('resumen: conteos, matriz por área y listas', () => {
    const ops = { id: 'a1', nombre: 'Operaciones' };
    const cal = { id: 'a2', nombre: 'Calidad' };
    const r = resumirIndicadores({
        okrs: [okr({ porcentajeAvance: 90 }), okr({ porcentajeAvance: 60, motivos: [{ tipo: 'avance', texto: '' }] }), okr({ conDatos: 0, porcentajeAvance: 0 }), okr({ estado: 'Cerrado' })],
        kpis: [
            kpi('K1', { area: ops as any }),
            kpi('K2', { area: ops as any, estadoCumplimiento: 'No Cumple', desvioSinTratar: true }),
            kpi('K3', { area: cal as any, estadoCumplimiento: 'En Riesgo', pendiente: periodo, faltantes: 1 }),
            kpi('K4', { estadoCumplimiento: null, pendiente: periodo, faltantes: 3 }),
            kpi('K5', { automatico: true, estadoCumplimiento: null, actualizacion: { estado: 'error' } as any, desactualizado: periodo, pendiente: periodo }),
            kpi('K6', { estado: 'Inactivo', estadoCumplimiento: 'No Cumple', desvioSinTratar: true }),
        ],
        planes: [
            plan('P1', { vencimiento: { estado: 'vencido', dias: -2, texto: '' } }),
            plan('P2', { estado: 'En Curso', vencimiento: { estado: 'vencido', dias: -9, texto: '' } }),
            plan('P3'),
            plan('P4', { estado: 'Cerrado', eficacia: 'Pendiente', vencimiento: { estado: 'cerrado_a_tiempo', dias: null, texto: '' } }),
        ],
    });
    assert.deepEqual(r.objetivos, { activos: 3, avancePromedio: 75, requierenAtencion: 1 }, 'el promedio es de los que tienen datos');
    assert.deepEqual(r.indicadores, { cumple: 1, enRiesgo: 1, noCumple: 1, sinDatos: 2, total: 5 }, 'sin el inactivo');
    assert.equal(r.desviosSinTratar, 1);
    assert.equal(r.pendientes, 2, 'el automático no cuenta como pendiente de registrar');
    assert.deepEqual(r.listas.pendientes.map(k => k.codigoKpi), ['K4', 'K3'], 'los que más deben primero');
    assert.equal(r.conError, 1);
    assert.equal(r.desactualizados, 1);
    assert.deepEqual([r.planesAbiertos, r.planesVencidos, r.planesPorVerificar], [3, 2, 1]);
    assert.deepEqual(r.listas.planesVencidos.map(p => p.id), ['P2', 'P1'], 'el más atrasado primero');
    assert.deepEqual(r.matriz.map(f => [f.area?.nombre ?? 'Sin área', f.cumple, f.enRiesgo, f.noCumple, f.sinDatos]), [
        ['Calidad', 0, 1, 0, 0],
        ['Operaciones', 1, 0, 1, 0],
        ['Sin área', 0, 0, 0, 2],
    ]);
    assert.equal(estadoResumen({ estadoCumplimiento: null }), 'sinDatos');
});

test('resumen: listas cortas con el total aparte', () => {
    const kpis = Array.from({ length: 12 }, (_, i) => kpi(`K${String(i).padStart(2, '0')}`, { estadoCumplimiento: 'No Cumple', desvioSinTratar: true }));
    const r = resumirIndicadores({ okrs: [], kpis, planes: [] });
    assert.equal(r.listas.desvios.length, MAXIMO_LISTA_RESUMEN);
    assert.equal(r.totales.desvios, 12);
    assert.equal(r.objetivos.avancePromedio, null, 'sin objetivos con datos no hay promedio');
});

// ── Períodos rápidos ──────────────────────────────────────────────

test('tablero: períodos rápidos', async () => {
    const { rangoDePeriodo, periodoDeRango, rangoDeMes, textoRango, etiquetaMes } = await import('@/lib/dashboard/periodo');
    const hoy = '2026-12-22';
    assert.deepEqual(rangoDePeriodo('mes', hoy), { desde: '2026-12-01', hasta: '' });
    assert.deepEqual(rangoDePeriodo('mes_anterior', hoy), { desde: '2026-11-01', hasta: '2026-11-30' });
    assert.deepEqual(rangoDePeriodo('6m', hoy), { desde: '2026-07-01', hasta: '' });
    assert.deepEqual(rangoDePeriodo('12m', '2026-01-15'), { desde: '2025-02-01', hasta: '' });
    assert.deepEqual(rangoDePeriodo('anio', hoy), { desde: '2026-01-01', hasta: '' });
    assert.equal(rangoDePeriodo('personalizado', hoy), null);
    assert.equal(periodoDeRango('', '', hoy), 'todo');
    assert.equal(periodoDeRango('2026-07-01', '', hoy), '6m');
    assert.equal(periodoDeRango('2026-03-01', '2026-03-31', hoy), 'personalizado');
    assert.deepEqual(rangoDeMes('2026-02'), { desde: '2026-02-01', hasta: '2026-02-28' });
    assert.equal(textoRango('2026-11-01', '2026-11-30'), 'nov 2026');
    assert.equal(textoRango('2026-06-01', ''), 'desde 01/06/26');
    assert.equal(textoRango('2026-06-01', '2026-07-15'), '01/06/26 – 15/07/26');
    assert.equal(etiquetaMes('2026-01'), 'ene 2026');
});
