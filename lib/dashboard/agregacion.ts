/**
 * Cálculos del Tablero general (fase 11 del rediseño de BI). Antes se hacían en el navegador con todos los
 * proyectos, operadores, planificaciones y órdenes; ahora los hace el servidor y la pantalla recibe solo números y
 * listas cortas. Las fórmulas son las de antes (TPI, ahorro, clasificación, demoras, facturación); los cambios están
 * marcados con "Cambio:".
 */

export type EstadoFiltro = 'active' | 'finished' | 'fijo' | 'all' | string;

export interface FiltrosTablero {
    estado: EstadoFiltro;
    clienteId: string;
    desde: string;
    hasta: string;
    proyectoId: string;
    clasificacion: string;
    operador: string;
    area: string;
}

export const FILTROS_TABLERO_INICIALES: FiltrosTablero = {
    estado: 'active',
    clienteId: '',
    desde: '',
    hasta: '',
    proyectoId: '',
    clasificacion: '',
    operador: '',
    area: '',
};

/** Lo que el servidor lee de la base (los proyectos ya con su estado de salud). */
export interface DatosTablero {
    projects: any[];
    operators: any[];
    plannings: any[];
    clientDelays: any[];
    ordenesServicio: any[];
}

export type Clasificacion = 'eficiente' | 'exacto' | 'desvio';

export interface RendimientoProyecto {
    id: string;
    nombre: string;
    codigoProyecto: string | null;
    horasEstimadas: number;
    horasConsumidas: number;
    ipt: number;
    savings: number;
    variation: number;
    classification: Clasificacion;
}

/** Último día del mes de una fecha YYYY-MM-DD (para "hasta" el fin de un mes). */
export function finDeMes(mes: string): string {
    const [a, m] = mes.split('-').map(Number);
    const dia = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return `${mes.slice(0, 7)}-${String(dia).padStart(2, '0')}`;
}

/** Mes anterior a uno YYYY-MM. */
export function mesAnterior(mes: string): string {
    const [a, m] = mes.split('-').map(Number);
    const d = new Date(Date.UTC(a, m - 2, 1));
    return d.toISOString().slice(0, 7);
}

/** Cambio: "hasta" incluye todo ese día (antes cortaba a las 00:00 y dejaba afuera lo creado ese día). */
function hastaFinDelDia(hasta: string): Date {
    return new Date(`${hasta}T23:59:59.999Z`);
}

function clasificar(ipt: number): Clasificacion {
    if (ipt > 1.05) return 'eficiente';
    if (ipt < 0.95) return 'desvio';
    return 'exacto';
}

/** Con un solo mes, agrega el anterior en cero para que la línea tenga dos puntos (como antes). */
function conDosPuntos<T extends { label: string }>(serie: T[], vacio: (label: string) => T): T[] {
    if (serie.length !== 1) return serie;
    return [vacio(mesAnterior(serie[0].label)), serie[0]];
}

function proyectosFiltrados(datos: DatosTablero, f: FiltrosTablero) {
    let projects = [...(datos.projects || [])].filter(p => p.activo !== false);
    // Los "NO en métricas" solo se ven en "Proyectos fijos".
    if (f.estado !== 'fijo') projects = projects.filter(p => p.noEnMetricas !== true);
    if (f.clienteId) projects = projects.filter(p => p.clientId === f.clienteId);
    if (f.estado === 'finished') projects = projects.filter(p => p.estado === 'finalizado');
    else if (f.estado === 'active') projects = projects.filter(p => p.estado !== 'finalizado');
    else if (f.estado === 'fijo') projects = projects.filter(p => p.proyectoFijo === true);
    else if (f.estado && f.estado !== 'all') projects = projects.filter(p => p.estado === f.estado);
    if (f.proyectoId) projects = projects.filter(p => p.id === f.proyectoId || p.codigoProyecto === f.proyectoId);

    if (f.operador) {
        const delOperador = new Set<string>();
        for (const pl of datos.plannings || []) {
            for (const b of (pl.blocks as any[]) || []) {
                if (b.operatorNames && b.operatorNames.includes(f.operador) && b.projectId) delOperador.add(b.projectId);
            }
        }
        projects = projects.filter(p => delOperador.has(p.id));
    }
    return projects;
}

export function agregarProyectos(datos: DatosTablero, f: FiltrosTablero) {
    const projects = proyectosFiltrados(datos, f);
    const operators = datos.operators || [];
    const plannings = datos.plannings || [];

    let clientDelays = [...(datos.clientDelays || [])];
    if (f.area) clientDelays = clientDelays.filter(d => d.area === f.area);
    if (f.desde) clientDelays = clientDelays.filter(d => d.fecha >= f.desde);
    if (f.hasta) clientDelays = clientDelays.filter(d => d.fecha <= f.hasta);

    const idsActivos = new Set(projects.map(p => p.id));

    // Asignaciones por persona en las planificaciones de los proyectos filtrados ("Mayor actividad").
    const usoPorOperador: Record<string, number> = {};
    for (const pl of plannings) {
        for (const b of (pl.blocks as any[]) || []) {
            if (b.projectId && !idsActivos.has(b.projectId)) continue;
            if (Array.isArray(b.operatorNames)) {
                for (const nombre of b.operatorNames as string[]) usoPorOperador[nombre] = (usoPorOperador[nombre] || 0) + 1;
            }
        }
    }
    const topOperators = Object.entries(usoPorOperador)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => ({ name, count }));

    const activeDelays = clientDelays.filter(d => idsActivos.has(d.projectId));

    const totalProjects = projects.length;
    const activeProjects = projects.filter(p => p.estado !== 'finalizado').length;
    const activeOperatorsCount = operators.filter((o: any) => o.activo).length;

    const totalEstimated = projects.reduce((acc, p) => acc + (p.horasEstimadas || 0), 0);
    const totalConsumed = projects.reduce((acc, p) => acc + (p.horasConsumidas || 0), 0);
    const overallEfficiency = totalEstimated > 0 ? (totalConsumed / totalEstimated) * 100 : 0;

    const statusDistribution = {
        por_hacer: projects.filter(p => p.estado === 'por_hacer').length,
        planificado: projects.filter(p => p.estado === 'planificado').length,
        activo: projects.filter(p => p.estado === 'activo').length,
        en_riesgo: projects.filter(p => p.estado === 'en_riesgo').length,
        atrasado: projects.filter(p => p.estado === 'atrasado').length,
        finalizado: projects.filter(p => p.estado === 'finalizado').length,
    };

    // Cambio: el cliente va con su id, para filtrar sin buscarlo por nombre.
    const porCliente: Record<string, { id: string | null; name: string; count: number }> = {};
    for (const p of projects) {
        const name = p.cliente || 'Sin Cliente';
        if (!porCliente[name]) porCliente[name] = { id: p.clientId ?? null, name, count: 0 };
        porCliente[name].count += 1;
    }
    const topClients = Object.values(porCliente)
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

    const criticalProjects = projects
        .filter(p => p.estado !== 'finalizado' && p.horasEstimadas > 0)
        .map(p => ({
            id: p.id,
            nombre: p.nombre,
            codigoProyecto: p.codigoProyecto,
            percentage: (p.horasConsumidas / p.horasEstimadas) * 100,
            estado: p.estado,
        }))
        .sort((a, b) => b.percentage - a.percentage)
        .slice(0, 5);

    let rendimiento = projects
        .filter(p => p.horasEstimadas > 0 && p.horasConsumidas > 0)
        .map(p => {
            const ipt = p.horasEstimadas / p.horasConsumidas;
            return {
                id: p.id,
                nombre: p.nombre,
                codigoProyecto: p.codigoProyecto ?? null,
                horasEstimadas: p.horasEstimadas,
                horasConsumidas: p.horasConsumidas,
                ipt,
                savings: p.horasEstimadas - p.horasConsumidas,
                variation: ((p.horasConsumidas - p.horasEstimadas) / p.horasEstimadas) * 100,
                classification: clasificar(ipt),
                createdAt: new Date(p.createdAt),
            };
        });

    if (f.clasificacion) rendimiento = rendimiento.filter(p => p.classification === f.clasificacion);
    if (f.desde) rendimiento = rendimiento.filter(p => p.createdAt >= new Date(f.desde));
    if (f.hasta) rendimiento = rendimiento.filter(p => p.createdAt <= hastaFinDelDia(f.hasta));

    // TPI ponderado: suma de estimadas / suma de consumidas (coincide con el ahorro total).
    const perfEstimadas = rendimiento.reduce((acc, p) => acc + p.horasEstimadas, 0);
    const perfConsumidas = rendimiento.reduce((acc, p) => acc + p.horasConsumidas, 0);
    const avgIPT = perfConsumidas > 0 ? perfEstimadas / perfConsumidas : 0;
    const totalSavings = perfEstimadas - perfConsumidas;

    const classification = {
        eficiente: rendimiento.filter(p => p.classification === 'eficiente').length,
        exacto: rendimiento.filter(p => p.classification === 'exacto').length,
        desvio: rendimiento.filter(p => p.classification === 'desvio').length,
    };

    const porMes: Record<string, { est: number; cons: number }> = {};
    for (const p of rendimiento) {
        const mes = p.createdAt.toISOString().slice(0, 7);
        if (!porMes[mes]) porMes[mes] = { est: 0, cons: 0 };
        porMes[mes].est += p.horasEstimadas;
        porMes[mes].cons += p.horasConsumidas;
    }
    const trend = conDosPuntos(
        Object.entries(porMes)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([label, d]) => ({ label, ipt: Number((d.cons > 0 ? d.est / d.cons : 0).toFixed(2)) }))
            .slice(-6),
        label => ({ label, ipt: 0 })
    );

    const totalDelayHours = activeDelays.reduce((acc, d) => acc + d.duracion, 0);
    const delayImpactPercent = (totalConsumed + totalDelayHours) > 0 ? (totalDelayHours / (totalConsumed + totalDelayHours)) * 100 : 0;

    const porArea: Record<string, number> = {};
    for (const d of activeDelays) porArea[d.area] = (porArea[d.area] || 0) + d.duracion;
    const topAreas = Object.entries(porArea).sort((a, b) => b[1] - a[1]).map(([name, hours]) => ({ name, hours }));

    const porMotivo: Record<string, number> = {};
    for (const d of activeDelays) porMotivo[d.motivo] = (porMotivo[d.motivo] || 0) + d.duracion;
    const reasons = Object.entries(porMotivo).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, value]) => ({ name, value }));

    const demorasPorMes: Record<string, number> = {};
    for (const d of activeDelays) {
        const mes = String(d.fecha).slice(0, 7);
        demorasPorMes[mes] = (demorasPorMes[mes] || 0) + d.duracion;
    }
    const delayTrend = conDosPuntos(
        Object.entries(demorasPorMes)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([label, hours]) => ({ label, hours }))
            .slice(-6),
        label => ({ label, hours: 0 })
    );

    const porProyecto: RendimientoProyecto[] = rendimiento
        .map(({ createdAt: _c, ...p }) => p)
        .sort((a, b) => a.savings - b.savings);

    return {
        kpis: {
            totalProjects,
            activeProjects,
            activeOperatorsCount,
            overallEfficiency: Math.round(overallEfficiency),
            avgIPT: Number(avgIPT.toFixed(2)),
            totalSavings,
            variation: Number((((totalConsumed - totalEstimated) / (totalEstimated || 1)) * 100).toFixed(1)),
        },
        statusDistribution,
        topClients,
        topOperators,
        criticalProjects,
        performance: {
            /** Todos los proyectos con horas estimadas y consumidas, del mayor exceso al mayor ahorro. */
            porProyecto,
            classification,
            trend,
            hoursConsumption: projects
                .map(p => ({ id: p.id, nombre: p.nombre, codigoProyecto: p.codigoProyecto, horasConsumidas: p.horasConsumidas, horasEstimadas: p.horasEstimadas }))
                .sort((a, b) => b.horasConsumidas - a.horasConsumidas),
        },
        delays: {
            totalHours: totalDelayHours,
            totalEvents: activeDelays.length,
            impactPercent: Math.round(delayImpactPercent),
            topAreas,
            reasons,
            trend: delayTrend,
        },
    };
}

const DIA_MS = 24 * 60 * 60 * 1000;

export function agregarOrdenes(datos: DatosTablero, f: FiltrosTablero) {
    let ordenes = [...(datos.ordenesServicio || [])];
    const operators = datos.operators || [];
    const projects = datos.projects || [];
    const dia = (v: unknown) => new Date(v as string).toISOString().split('T')[0];

    if (f.clienteId) ordenes = ordenes.filter(o => o.project?.clientId === f.clienteId);
    if (f.desde) ordenes = ordenes.filter(o => dia(o.fechaCreacion) >= f.desde);
    if (f.hasta) ordenes = ordenes.filter(o => dia(o.fechaCreacion) <= f.hasta);
    if (f.proyectoId) ordenes = ordenes.filter(o => o.projectId === f.proyectoId || o.project?.codigoProyecto === f.proyectoId);
    if (f.operador) {
        const op = operators.find((o: any) => o.nombreCompleto === f.operador || o.name === f.operador);
        if (op) ordenes = ordenes.filter(o => o.operadores?.some((x: any) => x.operadorId === op.id));
    }
    if (f.estado === 'finished') {
        const ids = new Set(projects.filter((p: any) => p.estado === 'finalizado').map((p: any) => p.id));
        ordenes = ordenes.filter(o => ids.has(o.projectId));
    } else if (f.estado === 'active') {
        const ids = new Set(projects.filter((p: any) => p.estado !== 'finalizado').map((p: any) => p.id));
        ordenes = ordenes.filter(o => ids.has(o.projectId));
    } else if (f.estado && f.estado !== 'all') {
        const ids = new Set(projects.filter((p: any) => p.estado === f.estado).map((p: any) => p.id));
        ordenes = ordenes.filter(o => ids.has(o.projectId));
    }

    const facturacion: Record<string, { total: number; materiales: number; mo: number }> = {};
    const horasPorMes: Record<string, { totalHours: number; count: number }> = {};
    let firmaToOC = 0;
    let countFirmaToOC = 0;
    let ocToPago = 0;
    let countOCToPago = 0;
    let ocSinPago = 0;
    let horasTotales = 0;
    let facturadoTotal = 0;

    for (const o of ordenes) {
        const mes = new Date(o.fechaCreacion).toISOString().slice(0, 7);
        const totalFinal = o.cobroGenerado ? (o.cobroTotalFinal || 0) : 0;
        const mo = o.cobroGenerado ? (o.cobroValorManoObra || 0) : 0;
        // "Materiales" es todo lo que no es mano de obra en la OC (incluye otros conceptos).
        let materiales = 0;
        if (o.cobroGenerado) {
            if (totalFinal > 0) materiales = totalFinal - mo;
            else if (Array.isArray(o.materiales)) materiales = o.materiales.reduce((acc: number, m: any) => acc + m.cantidad * (m.precioUnitario || 0), 0);
        }
        if (!facturacion[mes]) facturacion[mes] = { total: 0, materiales: 0, mo: 0 };
        facturacion[mes].total += totalFinal;
        facturacion[mes].materiales += materiales;
        facturacion[mes].mo += mo;
        facturadoTotal += totalFinal;

        const horasOS = Array.isArray(o.operadores) ? o.operadores.reduce((acc: number, op: any) => acc + (op.horas || 0), 0) : 0;
        if (horasOS > 0) {
            if (!horasPorMes[mes]) horasPorMes[mes] = { totalHours: 0, count: 0 };
            horasPorMes[mes].totalHours += horasOS;
            horasPorMes[mes].count += 1;
            horasTotales += horasOS;
        }

        if (o.firma?.fechaFirma && o.cobroFechaGeneracion) {
            const dias = (new Date(o.cobroFechaGeneracion).getTime() - new Date(o.firma.fechaFirma).getTime()) / DIA_MS;
            if (dias >= 0) {
                firmaToOC += dias;
                countFirmaToOC += 1;
            }
        }
        if (o.cobroFechaGeneracion) {
            // Cambio: antes una OC sin pago contaba como pagada a los 5 días (un dato inventado). Ahora el promedio
            // es solo de las pagadas y las que esperan pago se informan aparte.
            if (o.cobroFechaPago) {
                const dias = (new Date(o.cobroFechaPago).getTime() - new Date(o.cobroFechaGeneracion).getTime()) / DIA_MS;
                if (dias >= 0) {
                    ocToPago += dias;
                    countOCToPago += 1;
                }
            } else {
                ocSinPago += 1;
            }
        }
    }

    const revenue = conDosPuntos(
        Object.entries(facturacion)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([label, d]) => ({ label, total: d.total, materiales: d.materiales, mo: d.mo }))
            .slice(-6),
        label => ({ label, total: 0, materiales: 0, mo: 0 })
    );
    const laborHours = conDosPuntos(
        Object.entries(horasPorMes)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([label, d]) => ({ label, avgHours: Number((d.totalHours / d.count).toFixed(2)) }))
            .slice(-6),
        label => ({ label, avgHours: 0 })
    );

    const promedio = (suma: number, n: number) => Number((n > 0 ? suma / n : 0).toFixed(1));

    return {
        kpis: {
            totalOrdenes: ordenes.length,
            globalAvgTimeTicket: Number((ordenes.length > 0 ? horasTotales / ordenes.length : 0).toFixed(1)),
            globalAvgBillingTicket: Number((ordenes.length > 0 ? facturadoTotal / ordenes.length : 0).toFixed(2)),
            facturadoTotal,
            ocSinPago,
        },
        trends: {
            revenue,
            laborHours,
            processTimes: [
                { name: 'Firma a Generación OC', days: promedio(firmaToOC, countFirmaToOC), count: countFirmaToOC },
                { name: 'Generación OC a Pago', days: promedio(ocToPago, countOCToPago), count: countOCToPago },
            ],
        },
    };
}

/** Opciones de los filtros: proyectos, áreas de demora y personas planificadas (para los chips y los selectores). */
export function opcionesTablero(datos: DatosTablero) {
    const proyectos = (datos.projects || [])
        .filter(p => p.activo !== false)
        .map(p => ({ id: p.id as string, nombre: p.nombre as string, codigo: (p.codigoProyecto ?? null) as string | null }))
        .sort((a, b) => (a.codigo ?? a.nombre).localeCompare(b.codigo ?? b.nombre, 'es'));
    const areas = Array.from(new Set((datos.clientDelays || []).map(d => d.area).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, 'es'));
    const nombres = new Set<string>();
    for (const pl of datos.plannings || []) {
        for (const b of (pl.blocks as any[]) || []) {
            if (Array.isArray(b.operatorNames)) for (const n of b.operatorNames as string[]) if (n) nombres.add(n);
        }
    }
    const operadores = Array.from(nombres).sort((a, b) => a.localeCompare(b, 'es'));
    return { proyectos, areas, operadores };
}

/** Lee los filtros de la URL de la API, con los mismos valores por defecto que la pantalla. */
export function filtrosDeBusqueda(sp: URLSearchParams): FiltrosTablero {
    const fecha = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
    const texto = (v: string | null) => (v ?? '').trim().slice(0, 200);
    return {
        estado: texto(sp.get('estado')) || 'active',
        clienteId: texto(sp.get('cliente')),
        desde: fecha(sp.get('desde')),
        hasta: fecha(sp.get('hasta')),
        proyectoId: texto(sp.get('proyecto')),
        clasificacion: ['eficiente', 'exacto', 'desvio'].includes(sp.get('clasificacion') ?? '') ? (sp.get('clasificacion') as string) : '',
        operador: texto(sp.get('operador')),
        area: texto(sp.get('area')),
    };
}

export type ResumenProyectos = ReturnType<typeof agregarProyectos>;
export type ResumenOrdenes = ReturnType<typeof agregarOrdenes>;
export type OpcionesTablero = ReturnType<typeof opcionesTablero>;
