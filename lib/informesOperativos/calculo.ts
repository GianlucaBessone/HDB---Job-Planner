/**
 * Informes operativos: cálculo desde los registros originales (solo servidor, solo lectura).
 *
 * Fuentes (ver docs/informes-operativos/ANALISIS.md):
 *  - Horas: TimeEntry (registro de horas). Los registros con `causaRegistro` son ausencias o causas, no trabajo.
 *  - Obras: Project (+ cliente, responsable, ProyectoTarea, ProyectoAsignacion, ProjectLog, ClientDelay).
 *  - Órdenes de trabajo: OrdenTrabajo + OtCiclo (firma) + OtCicloOperador (horas certificadas) + OtCicloMaterial.
 *  - Órdenes de servicio: OrdenServicio (+ operadores y materiales).
 *  - Materiales de obra: MaterialProyecto + MaterialUso; presupuesto: PresupuestoServicioSnapshot.
 *  - Personal: Operator, VacacionPeriodo, LlegadaTarde, Tarea + TareaInvolucrado (cumplimiento).
 *  - Proyección: Planning (agenda), ProyectoAsignacion, Viaje y VacacionPeriodo (lib/proyectos/disponibilidad.ts).
 *
 * Se leen todos los registros de la serie de una vez (una consulta por fuente) y se agrupan en memoria: no hay
 * consultas por obra ni por persona (salvo el reporte de presupuesto de las obras cerradas con presupuesto).
 */
import { prisma } from '@/lib/prisma';
import { ULTIMO_BLOQUEANTE, saludProyecto, estadoManual } from '@/lib/proyectos/salud';
import { calcularDisponibilidad } from '@/lib/proyectos/disponibilidad';
import { diasHabilesEntre, esDiaHabil } from '@/lib/feriados';
import { cargarFeriados } from '@/lib/feriadosServidor';
import { presupuestadoVsReal } from '@/lib/presupuestosServicio/reporte';
import {
    ESQUEMA_VERSION,
    criteriosPorDefecto,
    diasEntreISO,
    hoyAR,
    periodoAnterior,
    r1,
    r2,
    serieDePeriodos,
    sumarDiasISO,
    type AvisoDatos,
    type ClasificacionObra,
    type ConteosProduccion,
    type CriteriosInforme,
    type DatosInforme,
    type EmpleadoInforme,
    type MaterialCierre,
    type MaterialObra,
    type ObraCerrada,
    type ObraInforme,
    type ObraProyeccion,
    type Periodo,
    type Proyeccion,
    type PuntoSerie,
    type ReferenciaSemanal,
} from './tipos';

// ── Utilidades ───────────────────────────────────────────────────────────────────────────────────────────────────

const inicioDia = (iso: string) => new Date(`${iso}T00:00:00.000-03:00`);
const finDia = (iso: string) => new Date(`${iso}T23:59:59.999-03:00`);
/** Fecha (YYYY-MM-DD) de Argentina de un instante. */
const diaAR = (d: Date | null | undefined) => (d ? new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10) : null);
const enRango = (f: string | null | undefined, desde: string, hasta: string) => !!f && f >= desde && f <= hasta;
const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const div = (a: number, b: number) => (b > 0 ? a / b : null);

const ESTADOS_OT_ABIERTA = ['ABIERTA', 'PAUSADA', 'PENDIENTE_FIRMA'];

/** Una fuente que falla (tabla faltante, por ejemplo) no tira abajo el informe: queda vacía y se avisa. */
async function seguro<T>(nombre: string, p: Promise<T>, defecto: T, avisos: AvisoDatos[]): Promise<T> {
    try {
        return await p;
    } catch (e) {
        console.error(`[INFORMES_OPERATIVOS] no se pudo leer ${nombre}`, e);
        avisos.push({ nivel: 'atencion', mensaje: `No se pudo leer ${nombre}: esa parte del informe queda sin datos.` });
        return defecto;
    }
}

type Causa = 'falta' | 'licencia' | 'otra_con_horas' | null;
function tipoCausa(causa: string | null, horas: number): Causa {
    if (!causa) return null;
    const c = normalizar(causa);
    if (c.includes('falta') || c.includes('ausen')) return 'falta';
    if (horas > 0 && !c.includes('medic') && !c.includes('carpeta') && !c.includes('licencia') && !c.includes('permiso')) return 'otra_con_horas';
    return 'licencia';
}

interface ProyectoBase {
    id: string;
    codigoProyecto: string | null;
    nombre: string;
    tipo: string;
    estado: string;
    clientId: string | null;
    cliente: string | null;
    fechaInicio: string | null;
    fechaFin: string | null;
    horasEstimadas: number;
    createdAt: Date;
}

/** Obra "activa" en el período: creada antes de su fin, no archivada, y sin finalizar antes de su inicio. */
function activaEn(p: ProyectoBase, desde: string, hasta: string): boolean {
    const base = estadoManual(p.estado);
    if (base === 'archivado' || base === 'por_hacer') return false;
    if ((diaAR(p.createdAt) || '') > hasta) return false;
    if (base === 'finalizado') return !!p.fechaFin && p.fechaFin >= desde;
    return true;
}

// ── Cálculo ──────────────────────────────────────────────────────────────────────────────────────────────────────

export async function calcularInforme(periodo: Periodo, criterios?: Partial<CriteriosInforme>): Promise<DatosInforme> {
    await cargarFeriados();
    const c: CriteriosInforme = { ...criteriosPorDefecto(periodo.tipo), ...criterios };
    const { desde, hasta } = periodo;
    const ant = periodoAnterior(periodo);
    const serie = serieDePeriodos(periodo, Math.max(2, c.periodosSerie));
    const desdeSerie = serie[0].desde;
    const hoy = hoyAR();
    const horizonte = { desde: sumarDiasISO(hasta, 1), hasta: sumarDiasISO(hasta, c.horizonteDias) };
    const avisos: AvisoDatos[] = [];
    const idxSerie = (f: string | null | undefined) => (f ? serie.findIndex((s) => f >= s.desde && f <= s.hasta) : -1);

    // ── Fase 1: registros de la serie y catálogos ──
    const [entradas, operadores, ots, oss, tareasHechas, tareasModulo, vacaciones, llegadas, bitacora, demoras, usos, asignaciones, plannings, primerasHoras] =
        await Promise.all([
            seguro(
                'el registro de horas',
                prisma.timeEntry.findMany({
                    where: { fecha: { gte: desdeSerie, lte: hasta } },
                    select: { operatorId: true, projectId: true, proyectoTareaId: true, fecha: true, horasTrabajadas: true, isExtra: true, isDevolucion: true, causaRegistro: true },
                }),
                [],
                avisos
            ),
            prisma.operator.findMany({ select: { id: true, nombreCompleto: true, role: true, posicion: true, activo: true } }),
            seguro(
                'las órdenes de trabajo',
                prisma.ordenTrabajo.findMany({
                    where: {
                        createdAt: { lte: finDia(hasta) },
                        OR: [{ estado: { in: ESTADOS_OT_ABIERTA } }, { fechaCierre: { gte: inicioDia(desdeSerie) } }, { ciclos: { some: { fechaFirma: { gte: inicioDia(desdeSerie) } } } }],
                    },
                    select: {
                        id: true,
                        numeroOT: true,
                        estado: true,
                        tipoCierre: true,
                        fechaCierre: true,
                        proyectoId: true,
                        cliente: { select: { nombre: true } },
                        proyecto: { select: { nombre: true, codigoProyecto: true } },
                        responsable: { select: { id: true, nombreCompleto: true } },
                        ciclos: {
                            select: {
                                fechaFirma: true,
                                operadores: { select: { operadorId: true, horas: true } },
                                materiales: { select: { descripcion: true, cantidad: true, importeTotal: true } },
                            },
                        },
                    },
                }),
                [],
                avisos
            ),
            seguro(
                'las órdenes de servicio',
                prisma.ordenServicio.findMany({
                    where: { fechaCreacion: { gte: inicioDia(desdeSerie), lte: finDia(hasta) }, estado: { not: 'cancelada' } },
                    select: {
                        codigoOS: true,
                        projectId: true,
                        reporte: true,
                        fechaCreacion: true,
                        esReTrabajo: true,
                        operadores: { select: { operadorId: true } },
                        materiales: { select: { material: true, cantidad: true, unidadMedida: true, costoUnitario: true, precioUnitario: true } },
                    },
                }),
                [],
                avisos
            ),
            seguro(
                'las tareas de obra',
                prisma.proyectoTarea.findMany({
                    where: { completada: true, completadaEn: { gte: inicioDia(desdeSerie), lte: finDia(hasta) } },
                    select: { id: true, projectId: true, descripcion: true, etiqueta: true, horasEstimadas: true, completadaEn: true, completadaPorId: true, project: { select: { tipoActividad: true } } },
                }),
                [],
                avisos
            ),
            seguro(
                'las tareas asignadas',
                prisma.tarea.findMany({
                    where: { estado: { not: 'cancelada' }, fechaVencimiento: { gte: inicioDia(desde), lte: finDia(hasta) } },
                    select: { estado: true, fechaVencimiento: true, fechaCompletada: true, involucrados: { where: { rol: { in: ['responsable', 'colaborador'] } }, select: { operatorId: true } } },
                }),
                [],
                avisos
            ),
            seguro(
                'las vacaciones',
                prisma.vacacionPeriodo.findMany({ where: { desde: { lte: horizonte.hasta }, hasta: { gte: desde } }, select: { operatorId: true, desde: true, hasta: true } }),
                [],
                avisos
            ),
            seguro('las llegadas tarde', prisma.llegadaTarde.findMany({ where: { fecha: { gte: desde, lte: hasta } }, select: { operatorId: true } }), [], avisos),
            seguro(
                'la bitácora de obras',
                prisma.projectLog.findMany({
                    where: { fecha: { gte: desde, lte: hasta } },
                    select: { projectId: true, fecha: true, categoria: true, observacion: true, responsable: true },
                    orderBy: { fecha: 'asc' },
                }),
                [],
                avisos
            ),
            seguro('las demoras del cliente', prisma.clientDelay.findMany({ where: { fecha: { gte: desde, lte: hasta } }, select: { projectId: true, duracion: true, motivo: true, area: true } }), [], avisos),
            seguro(
                'los usos de materiales',
                prisma.materialUso.findMany({
                    where: { createdAt: { gte: inicioDia(desde), lte: finDia(hasta) } },
                    select: { cantidadUtilizada: true, material: { select: { proyectoId: true, nombre: true, unidad: true, precioVenta: true } } },
                }),
                [],
                avisos
            ),
            seguro(
                'las asignaciones de obra',
                prisma.proyectoAsignacion.findMany({
                    where: { fechaDesde: { lte: horizonte.hasta }, fechaHasta: { gte: desde } },
                    select: { projectId: true, operatorId: true, fechaDesde: true, fechaHasta: true, horasDia: true },
                }),
                [],
                avisos
            ),
            seguro('la agenda', prisma.planning.findMany({ where: { fecha: { gte: desde, lte: horizonte.hasta } }, select: { fecha: true, blocks: true } }), [], avisos),
            seguro(
                'el inicio real de las obras',
                prisma.timeEntry.groupBy({ by: ['projectId'], where: { projectId: { not: null }, causaRegistro: null, horasTrabajadas: { gt: 0 } }, _min: { fecha: true } }),
                [],
                avisos
            ),
        ]);

    const opPorId = new Map(operadores.map((o) => [o.id, o]));
    const nombreOp = (id: string | null | undefined) => (id ? opPorId.get(id)?.nombreCompleto ?? 'Sin nombre' : 'Sin asignar');
    const inicioReal = new Map(primerasHoras.filter((r) => r.projectId).map((r) => [r.projectId as string, r._min.fecha]));

    // Proyectos con algo en la serie, más los que siguen abiertos o terminaron en la serie
    const idsConMovimiento = new Set<string>();
    for (const e of entradas) if (e.projectId) idsConMovimiento.add(e.projectId);
    for (const o of oss) idsConMovimiento.add(o.projectId);
    for (const o of ots) idsConMovimiento.add(o.proyectoId);
    for (const t of tareasHechas) idsConMovimiento.add(t.projectId);
    for (const l of bitacora) idsConMovimiento.add(l.projectId);
    for (const a of asignaciones) idsConMovimiento.add(a.projectId);
    for (const u of usos) idsConMovimiento.add(u.material.proyectoId);
    for (const d of demoras) idsConMovimiento.add(d.projectId);

    const proyectosRaw = await prisma.project.findMany({
        where: {
            OR: [
                { id: { in: Array.from(idsConMovimiento) } },
                { estado: { notIn: ['archivado', 'finalizado'] } },
                { estado: 'finalizado', fechaFin: { gte: desdeSerie } },
            ],
        },
        select: {
            id: true,
            codigoProyecto: true,
            nombre: true,
            tipo: true,
            estado: true,
            clientId: true,
            cliente: true,
            client: { select: { nombre: true } },
            responsable: true,
            responsableUser: { select: { nombreCompleto: true } },
            fechaInicio: true,
            fechaFin: true,
            horasEstimadas: true,
            horasConsumidas: true,
            finalizadoConPendientes: true,
            createdAt: true,
            checklistItems: { select: { completed: true, excluded: true } },
            logs: ULTIMO_BLOQUEANTE,
        },
    });
    const proyectos = proyectosRaw.map((p) => ({
        ...p,
        fechaInicio: p.fechaInicio ? p.fechaInicio.slice(0, 10) : null,
        fechaFin: p.fechaFin ? p.fechaFin.slice(0, 10) : null,
        cliente: p.client?.nombre || p.cliente || null,
        responsableNombre: p.responsableUser?.nombreCompleto || p.responsable || null,
    }));
    const proyPorId = new Map(proyectos.map((p) => [p.id, p]));
    const esObra = (id: string | null | undefined) => {
        const p = id ? proyPorId.get(id) : undefined;
        return !!p && p.tipo !== 'interno';
    };
    const obrasBase = proyectos.filter((p) => p.tipo !== 'interno');

    // ── Fase 2: lo que depende de los proyectos ──
    const idsObrasPeriodo = obrasBase.filter((p) => activaEn(p, desde, hasta) || idsConMovimiento.has(p.id)).map((p) => p.id);
    const tareaIdsSerie = tareasHechas.filter((t) => t.horasEstimadas > 0).map((t) => t.id);
    const cerradas = obrasBase.filter((p) => estadoManual(p.estado) === 'finalizado' && enRango(p.fechaFin, desde, hasta));
    const idsCerradas = cerradas.map((p) => p.id);

    const [tareasObras, horasPorTareaOp, acumuladas, horasCerradas, auditCierres, presupuestos, materialesCerradas, disponibilidad, referencias] = await Promise.all([
        seguro(
            'las tareas de las obras',
            prisma.proyectoTarea.findMany({ where: { projectId: { in: idsObrasPeriodo } }, select: { projectId: true, horasEstimadas: true, completada: true, completadaEn: true } }),
            [],
            avisos
        ),
        tareaIdsSerie.length
            ? seguro(
                  'las horas por tarea',
                  prisma.timeEntry.groupBy({
                      by: ['proyectoTareaId', 'operatorId'],
                      where: { proyectoTareaId: { in: tareaIdsSerie }, causaRegistro: null },
                      _sum: { horasTrabajadas: true },
                  }),
                  [],
                  avisos
              )
            : Promise.resolve([]),
        seguro(
            'las horas acumuladas por obra',
            prisma.timeEntry.groupBy({
                by: ['projectId'],
                where: { projectId: { in: idsObrasPeriodo }, causaRegistro: null, fecha: { lte: hasta } },
                _sum: { horasTrabajadas: true },
            }),
            [],
            avisos
        ),
        idsCerradas.length
            ? seguro(
                  'las horas de las obras cerradas',
                  prisma.timeEntry.groupBy({
                      by: ['projectId', 'operatorId', 'isDevolucion'],
                      where: { projectId: { in: idsCerradas }, causaRegistro: null },
                      _sum: { horasTrabajadas: true },
                  }),
                  [],
                  avisos
              )
            : Promise.resolve([]),
        idsCerradas.length
            ? seguro(
                  'la auditoría de cierres',
                  prisma.auditLog.findMany({
                      where: { entity: 'PROJECT', action: 'UPDATE', entityId: { in: idsCerradas } },
                      select: { entityId: true, oldValue: true, newValue: true, metadata: true, timestamp: true },
                      orderBy: { timestamp: 'desc' },
                      take: 2000,
                  }),
                  [],
                  avisos
              )
            : Promise.resolve([]),
        idsCerradas.length
            ? seguro(
                  'los presupuestos de las obras cerradas',
                  prisma.presupuestoServicio.findMany({ where: { proyectoId: { in: idsCerradas }, snapshot: { isNot: null } }, select: { proyectoId: true } }),
                  [],
                  avisos
              )
            : Promise.resolve([]),
        idsCerradas.length
            ? seguro(
                  'los materiales de las obras cerradas',
                  prisma.materialProyecto.findMany({
                      where: { proyectoId: { in: idsCerradas } },
                      select: { proyectoId: true, nombre: true, codigo: true, unidad: true, cantidadSolicitada: true, cantidadEntregada: true, precioVenta: true, usos: { select: { cantidadUtilizada: true } } },
                  }),
                  [],
                  avisos
              )
            : Promise.resolve([]),
        seguro('la disponibilidad del personal', calcularDisponibilidad({ desde: horizonte.desde, hasta: horizonte.hasta }), { dias: [] as string[], operadores: [] as Awaited<ReturnType<typeof calcularDisponibilidad>>['operadores'] }, avisos),
        periodo.tipo === 'mensual'
            ? seguro(
                  'los informes semanales del mes',
                  prisma.informeOperativo.findMany({
                      where: { tipo: 'semanal', periodoDesde: { lte: hasta }, periodoHasta: { gte: desde } },
                      select: { id: true, etiqueta: true, estado: true, resumenEjecutivo: true, conclusiones: true },
                      orderBy: { periodoDesde: 'asc' },
                  }),
                  [],
                  avisos
              )
            : Promise.resolve([] as ReferenciaSemanal[]),
    ]);

    // ── Horas del registro, por período de la serie ──
    type AcumSerie = ConteosProduccion & { obras: Set<string>; ot: Set<string>; ganadas: number; medidas: number };
    const acum: AcumSerie[] = serie.map(() => ({
        obrasActivas: 0,
        obrasConActividad: 0,
        obrasIniciadas: 0,
        obrasFinalizadas: 0,
        otEjecutadas: 0,
        osEmitidas: 0,
        tareasCompletadas: 0,
        horasTotales: 0,
        horasEnObras: 0,
        obras: new Set<string>(),
        ot: new Set<string>(),
        ganadas: 0,
        medidas: 0,
    }));
    const iAct = serie.length - 1;
    const iAnt = serie.length - 2;

    // Por obra y por persona en el período actual (y horas del anterior por persona)
    interface AcumObra { horas: number; extra: number; devolucion: number; personal: Map<string, number> }
    const porObra = new Map<string, AcumObra>();
    interface AcumPersona {
        horas: number; enObras: number; sinProyecto: number; extra: number; devolucion: number;
        dias: Set<string>; faltas: Set<string>; licencias: Set<string>; obras: Map<string, number>;
        horasAnt: number;
    }
    const porPersona = new Map<string, AcumPersona>();
    const persona = (id: string) => {
        let a = porPersona.get(id);
        if (!a) {
            a = { horas: 0, enObras: 0, sinProyecto: 0, extra: 0, devolucion: 0, dias: new Set(), faltas: new Set(), licencias: new Set(), obras: new Map(), horasAnt: 0 };
            porPersona.set(id, a);
        }
        return a;
    };
    let horasExtra = 0;
    let horasDevolucion = 0;
    let horasSinProyecto = 0;
    let horasObraSinTarea = 0;
    const horasPorTipo = new Map<string, { obras: Set<string>; horas: number }>();

    for (const e of entradas) {
        const i = idxSerie(e.fecha);
        if (i < 0) continue;
        const h = e.horasTrabajadas || 0;
        const causa = tipoCausa(e.causaRegistro, h);
        if (causa === 'falta' || causa === 'licencia') {
            if (i === iAct) (causa === 'falta' ? persona(e.operatorId).faltas : persona(e.operatorId).licencias).add(e.fecha);
            continue;
        }
        if (h <= 0) continue;
        const obra = esObra(e.projectId);
        acum[i].horasTotales += h;
        if (obra) {
            acum[i].horasEnObras += h;
            acum[i].obras.add(e.projectId!);
        }
        if (i === iAnt) persona(e.operatorId).horasAnt += h;
        if (i !== iAct) continue;

        const pa = persona(e.operatorId);
        pa.horas += h;
        pa.dias.add(e.fecha);
        if (e.isExtra) { pa.extra += h; horasExtra += h; }
        if (e.isDevolucion) { pa.devolucion += h; horasDevolucion += h; }
        if (!e.projectId || causa === 'otra_con_horas') {
            pa.sinProyecto += h;
            horasSinProyecto += h;
            continue;
        }
        const tipo = proyPorId.get(e.projectId)?.tipo ?? 'obra';
        const t = horasPorTipo.get(tipo) ?? { obras: new Set<string>(), horas: 0 };
        t.horas += h;
        t.obras.add(e.projectId);
        horasPorTipo.set(tipo, t);
        if (!obra) {
            // Proyecto interno (taller, capacitación…): son horas sin obra, igual que las que no tienen proyecto
            pa.sinProyecto += h;
            horasSinProyecto += h;
            continue;
        }
        pa.enObras += h;
        pa.obras.set(e.projectId, (pa.obras.get(e.projectId) || 0) + h);
        if (!e.proyectoTareaId) horasObraSinTarea += h;
        const ao = porObra.get(e.projectId) ?? { horas: 0, extra: 0, devolucion: 0, personal: new Map<string, number>() };
        ao.horas += h;
        if (e.isExtra) ao.extra += h;
        if (e.isDevolucion) ao.devolucion += h;
        ao.personal.set(e.operatorId, (ao.personal.get(e.operatorId) || 0) + h);
        porObra.set(e.projectId, ao);
    }

    // ── OS ──
    const osPorObra = new Map<string, { codigo: string; reporte: string }[]>();
    const osPorPersona = new Map<string, { act: number; ant: number }>();
    const matPorObra = new Map<string, MaterialObra[]>();
    const retrabajos = new Map<string, number>();
    for (const o of oss) {
        const f = diaAR(o.fechaCreacion);
        const i = idxSerie(f);
        if (i < 0) continue;
        acum[i].osEmitidas++;
        if (esObra(o.projectId)) acum[i].obras.add(o.projectId);
        for (const op of o.operadores) {
            const x = osPorPersona.get(op.operadorId) ?? { act: 0, ant: 0 };
            if (i === iAct) x.act++;
            if (i === iAnt) x.ant++;
            osPorPersona.set(op.operadorId, x);
        }
        if (i !== iAct) continue;
        const lista = osPorObra.get(o.projectId) ?? [];
        lista.push({ codigo: o.codigoOS || 'OS', reporte: (o.reporte || '').slice(0, 240) });
        osPorObra.set(o.projectId, lista);
        if (o.esReTrabajo) retrabajos.set(o.projectId, (retrabajos.get(o.projectId) || 0) + 1);
        const mats = matPorObra.get(o.projectId) ?? [];
        for (const m of o.materiales) {
            const precio = m.costoUnitario ?? m.precioUnitario;
            mats.push({ nombre: m.material, unidad: m.unidadMedida || 'unidad', cantidad: m.cantidad, importe: precio !== null && precio !== undefined ? r2(precio * m.cantidad) : null, origen: 'orden_servicio' });
        }
        matPorObra.set(o.projectId, mats);
    }

    // ── OT: ejecutada en un período si se cerró o se firmó un ciclo en él ──
    const otPorObra = new Map<string, { numero: string; estado: string; tipoCierre: string | null }[]>();
    const otPorPersona = new Map<string, { act: number; ant: number; responsable: number }>();
    const horasPorOt: DatosInforme['produccion']['horasPorOt'] = [];
    let horasCertificadasOt = 0;
    const otInconvenientes = new Map<string, string[]>();
    for (const o of ots) {
        const fechas = new Set<number>();
        const iCierre = idxSerie(diaAR(o.fechaCierre));
        if (iCierre >= 0) fechas.add(iCierre);
        let horasActual = 0;
        const opsActual = new Set<string>();
        const opsAnt = new Set<string>();
        for (const ciclo of o.ciclos) {
            const iF = idxSerie(diaAR(ciclo.fechaFirma));
            if (iF < 0) continue;
            fechas.add(iF);
            for (const op of ciclo.operadores) {
                if (iF === iAct) { horasActual += op.horas; opsActual.add(op.operadorId); }
                if (iF === iAnt) opsAnt.add(op.operadorId);
            }
            if (iF === iAct) {
                const mats = matPorObra.get(o.proyectoId) ?? [];
                for (const m of ciclo.materiales) mats.push({ nombre: m.descripcion, unidad: 'unidad', cantidad: m.cantidad, importe: r2(m.importeTotal), origen: 'orden_trabajo' });
                matPorObra.set(o.proyectoId, mats);
            }
        }
        // Cerrada sin ciclos firmados en el período: participan los operadores de todos sus ciclos
        if (iCierre === iAct && opsActual.size === 0) for (const ciclo of o.ciclos) for (const op of ciclo.operadores) opsActual.add(op.operadorId);
        if (iCierre === iAnt && opsAnt.size === 0) for (const ciclo of o.ciclos) for (const op of ciclo.operadores) opsAnt.add(op.operadorId);
        fechas.forEach((i) => {
            acum[i].ot.add(o.id);
            if (esObra(o.proyectoId)) acum[i].obras.add(o.proyectoId);
        });
        opsActual.forEach((id) => { const x = otPorPersona.get(id) ?? { act: 0, ant: 0, responsable: 0 }; x.act++; otPorPersona.set(id, x); });
        opsAnt.forEach((id) => { const x = otPorPersona.get(id) ?? { act: 0, ant: 0, responsable: 0 }; x.ant++; otPorPersona.set(id, x); });
        if (!fechas.has(iAct)) continue;
        const r = otPorPersona.get(o.responsable.id) ?? { act: 0, ant: 0, responsable: 0 };
        r.responsable++;
        otPorPersona.set(o.responsable.id, r);
        const lista = otPorObra.get(o.proyectoId) ?? [];
        lista.push({ numero: o.numeroOT, estado: o.estado, tipoCierre: o.tipoCierre });
        otPorObra.set(o.proyectoId, lista);
        if (o.tipoCierre === 'INCOMPLETO' || o.tipoCierre === 'PARCIAL') {
            const m = otInconvenientes.get(o.proyectoId) ?? [];
            m.push(`${o.numeroOT} cerrada como ${o.tipoCierre === 'INCOMPLETO' ? 'incompleta' : 'parcial'}`);
            otInconvenientes.set(o.proyectoId, m);
        }
        horasCertificadasOt += horasActual;
        horasPorOt.push({ id: o.id, numero: o.numeroOT, obra: o.proyecto.codigoProyecto || o.proyecto.nombre, cliente: o.cliente.nombre, horas: r2(horasActual), estado: o.estado });
    }
    horasPorOt.sort((a, b) => b.horas - a.horas);

    // ── Tareas de obra completadas y rendimiento (horas estimadas ganadas / horas reales) ──
    const horasTarea = new Map<string, { total: number; porOp: Map<string, number> }>();
    for (const r of horasPorTareaOp) {
        if (!r.proyectoTareaId) continue;
        const h = r._sum.horasTrabajadas || 0;
        const x = horasTarea.get(r.proyectoTareaId) ?? { total: 0, porOp: new Map<string, number>() };
        x.total += h;
        x.porOp.set(r.operatorId, (x.porOp.get(r.operatorId) || 0) + h);
        horasTarea.set(r.proyectoTareaId, x);
    }
    interface Rend { ganadas: number; medidas: number; porEtiqueta: Map<string, { ganadas: number; medidas: number }> }
    const nuevoRend = (): Rend => ({ ganadas: 0, medidas: 0, porEtiqueta: new Map() });
    const rendPersona = new Map<string, { act: Rend; ant: Rend }>();
    const rendEtiqueta = new Map<string, { tareas: number; estimadas: number; reales: number }>();
    const tareasPorObra = new Map<string, ObraInforme['tareasCompletadas']>();
    const tareasPorPersona = new Map<string, { act: number; ant: number; estimadas: number }>();
    for (const t of tareasHechas) {
        const i = idxSerie(diaAR(t.completadaEn));
        if (i < 0) continue;
        acum[i].tareasCompletadas++;
        if (esObra(t.projectId)) acum[i].obras.add(t.projectId);
        if (t.completadaPorId) {
            const x = tareasPorPersona.get(t.completadaPorId) ?? { act: 0, ant: 0, estimadas: 0 };
            if (i === iAct) { x.act++; x.estimadas += t.horasEstimadas; }
            if (i === iAnt) x.ant++;
            tareasPorPersona.set(t.completadaPorId, x);
        }
        if (i === iAct) {
            const l = tareasPorObra.get(t.projectId) ?? [];
            l.push({ descripcion: t.descripcion, etiqueta: t.etiqueta, horasEstimadas: t.horasEstimadas });
            tareasPorObra.set(t.projectId, l);
        }
        const h = horasTarea.get(t.id);
        if (!(t.horasEstimadas > 0) || !h || h.total <= 0) continue;
        acum[i].ganadas += t.horasEstimadas;
        acum[i].medidas += h.total;
        const etiqueta = t.etiqueta || t.project?.tipoActividad || 'Sin etiqueta';
        if (i === iAct) {
            const re = rendEtiqueta.get(etiqueta) ?? { tareas: 0, estimadas: 0, reales: 0 };
            re.tareas++;
            re.estimadas += t.horasEstimadas;
            re.reales += h.total;
            rendEtiqueta.set(etiqueta, re);
        }
        if (i !== iAct && i !== iAnt) continue;
        h.porOp.forEach((horasOp, opId) => {
            if (horasOp <= 0) return;
            const x = rendPersona.get(opId) ?? { act: nuevoRend(), ant: nuevoRend() };
            const rd = i === iAct ? x.act : x.ant;
            const ganadas = t.horasEstimadas * (horasOp / h.total);
            rd.ganadas += ganadas;
            rd.medidas += horasOp;
            const pe = rd.porEtiqueta.get(etiqueta) ?? { ganadas: 0, medidas: 0 };
            pe.ganadas += ganadas;
            pe.medidas += horasOp;
            rd.porEtiqueta.set(etiqueta, pe);
            rendPersona.set(opId, x);
        });
    }

    // ── Obras iniciadas, finalizadas y activas por período ──
    for (const p of obrasBase) {
        const iIni = idxSerie(inicioReal.get(p.id) ?? null);
        if (iIni >= 0) acum[iIni].obrasIniciadas++;
        if (estadoManual(p.estado) === 'finalizado') {
            const iFin = idxSerie(p.fechaFin);
            if (iFin >= 0) acum[iFin].obrasFinalizadas++;
        }
        serie.forEach((s, i) => { if (activaEn(p, s.desde, s.hasta)) acum[i].obrasActivas++; });
    }
    for (const a of acum) {
        a.obrasConActividad = a.obras.size;
        a.otEjecutadas = a.ot.size;
    }
    const conteos = (a: AcumSerie): ConteosProduccion => ({
        obrasActivas: a.obrasActivas,
        obrasConActividad: a.obrasConActividad,
        obrasIniciadas: a.obrasIniciadas,
        obrasFinalizadas: a.obrasFinalizadas,
        otEjecutadas: a.otEjecutadas,
        osEmitidas: a.osEmitidas,
        tareasCompletadas: a.tareasCompletadas,
        horasTotales: r1(a.horasTotales),
        horasEnObras: r1(a.horasEnObras),
    });
    const puntosSerie: PuntoSerie[] = serie.map((s, i) => ({ ...conteos(acum[i]), desde: s.desde, hasta: s.hasta, etiqueta: s.etiqueta, rendimiento: div(acum[i].ganadas, acum[i].medidas) }));

    // ── Obras del período ──
    const activosAlCierre = new Set(obrasBase.filter((p) => activaEn(p, desde, hasta)).map((p) => p.id));
    const conActividad = acum[iAct].obras;
    const tareasDeObra = new Map<string, { total: number; totalEst: number; hechasAct: number; hechasAnt: number; completadas: number }>();
    for (const t of tareasObras) {
        const x = tareasDeObra.get(t.projectId) ?? { total: 0, totalEst: 0, hechasAct: 0, hechasAnt: 0, completadas: 0 };
        x.total++;
        x.totalEst += t.horasEstimadas;
        const f = diaAR(t.completadaEn);
        if (t.completada && f && f <= hasta) { x.hechasAct += t.horasEstimadas; x.completadas++; }
        if (t.completada && f && f <= ant.hasta) x.hechasAnt += t.horasEstimadas;
        tareasDeObra.set(t.projectId, x);
    }
    const acumuladasPorObra = new Map(acumuladas.map((a) => [a.projectId as string, a._sum.horasTrabajadas || 0]));
    const bitacoraPorObra = new Map<string, DatosInforme['obras'][number]['bitacora']>();
    for (const l of bitacora) {
        const x = bitacoraPorObra.get(l.projectId) ?? [];
        x.push({ fecha: l.fecha, categoria: l.categoria, texto: l.observacion.slice(0, 400), autor: l.responsable });
        bitacoraPorObra.set(l.projectId, x);
    }
    const demorasPorObra = new Map<string, { cantidad: number; horas: number; motivos: string[] }>();
    for (const d of demoras) {
        const x = demorasPorObra.get(d.projectId) ?? { cantidad: 0, horas: 0, motivos: [] };
        x.cantidad++;
        x.horas += d.duracion || 0;
        const m = `${d.area}: ${d.motivo}`.slice(0, 160);
        if (!x.motivos.includes(m)) x.motivos.push(m);
        demorasPorObra.set(d.projectId, x);
    }
    for (const u of usos) {
        const pid = u.material.proyectoId;
        const mats = matPorObra.get(pid) ?? [];
        mats.push({ nombre: u.material.nombre, unidad: u.material.unidad, cantidad: u.cantidadUtilizada, importe: u.material.precioVenta ? r2(u.material.precioVenta * u.cantidadUtilizada) : null, origen: 'uso_proyecto' });
        matPorObra.set(pid, mats);
        if (esObra(pid)) conActividad.add(pid);
    }
    for (const l of bitacora) if (esObra(l.projectId)) conActividad.add(l.projectId);
    acum[iAct].obrasConActividad = conActividad.size;
    puntosSerie[iAct].obrasConActividad = conActividad.size;

    // Asignados (ProyectoAsignacion y agenda) en el período
    const asignadosObra = new Map<string, Set<string>>();
    const personasAsignadas = new Set<string>();
    for (const a of asignaciones) {
        if (a.fechaDesde > hasta || a.fechaHasta < desde) continue;
        const s = asignadosObra.get(a.projectId) ?? new Set<string>();
        s.add(a.operatorId);
        asignadosObra.set(a.projectId, s);
        personasAsignadas.add(a.operatorId);
    }
    const planningFuturo: { fecha: string; projectId: string | null; operatorIds: string[]; horas: number }[] = [];
    for (const pl of plannings) {
        const bloques = Array.isArray(pl.blocks) ? (pl.blocks as Record<string, unknown>[]) : [];
        for (const b of bloques) {
            if (!b || b.isNoteOnly || !Array.isArray(b.operatorIds)) continue;
            const ids = (b.operatorIds as unknown[]).filter((x): x is string => typeof x === 'string');
            const pid = typeof b.projectId === 'string' ? b.projectId : null;
            if (pl.fecha <= hasta) {
                ids.forEach((id) => personasAsignadas.add(id));
                if (pid) {
                    const s = asignadosObra.get(pid) ?? new Set<string>();
                    ids.forEach((id) => s.add(id));
                    asignadosObra.set(pid, s);
                }
            } else {
                planningFuturo.push({ fecha: pl.fecha, projectId: pid, operatorIds: ids, horas: horasEntre(b.startTime, b.endTime) });
            }
        }
    }

    const hoySalud = hasta < hoy ? hasta : hoy;
    const obras: ObraInforme[] = [];
    for (const id of idsObrasPeriodo) {
        const p = proyPorId.get(id)!;
        if (!activosAlCierre.has(id) && !conActividad.has(id)) continue;
        const salud = saludProyecto({ ...p, ultimoBloqueante: p.logs?.[0]?.fecha ?? null }, hoySalud);
        const ao = porObra.get(id);
        const tds = tareasDeObra.get(id);
        const bit = bitacoraPorObra.get(id) ?? [];
        const dem = demorasPorObra.get(id) ?? { cantidad: 0, horas: 0, motivos: [] };
        const acumHoras = acumuladasPorObra.get(id) ?? 0;
        const estimadas = p.horasEstimadas > 0 ? p.horasEstimadas : tds && tds.totalEst > 0 ? tds.totalEst : 0;
        const avanceAct = tds && tds.totalEst > 0 ? tds.hechasAct / tds.totalEst : null;
        const avanceAnt = tds && tds.totalEst > 0 ? tds.hechasAnt / tds.totalEst : null;

        const motivos: string[] = [];
        if (salud.estado === 'atrasado' || salud.estado === 'en_riesgo') motivos.push(salud.motivo || 'Alerta de la obra');
        const bloqueantes = bit.filter((b) => b.categoria === 'Bloqueante');
        if (bloqueantes.length) motivos.push(`${bloqueantes.length} bloqueante${bloqueantes.length > 1 ? 's' : ''} en la bitácora`);
        if (dem.cantidad) motivos.push(`${dem.cantidad} demora${dem.cantidad > 1 ? 's' : ''} del cliente (${r1(dem.horas)} h)`);
        for (const m of otInconvenientes.get(id) ?? []) motivos.push(m);
        if (retrabajos.get(id)) motivos.push(`${retrabajos.get(id)} OS de retrabajo`);

        let clasificacion: ClasificacionObra;
        const finalizada = estadoManual(p.estado) === 'finalizado' && enRango(p.fechaFin, desde, hasta);
        const finProximo = !!p.fechaFin && p.fechaFin > hasta && p.fechaFin <= sumarDiasISO(hasta, c.diasProximidad);
        if (finalizada) clasificacion = 'finalizada';
        else if (motivos.length) clasificacion = 'con_inconvenientes';
        else if (finProximo || (avanceAct !== null && avanceAct >= c.avanceProximoFin)) {
            clasificacion = 'proxima_a_finalizar';
            motivos.push(finProximo ? `Fin previsto el ${p.fechaFin!.split('-').reverse().join('/')}` : `Avance de tareas del ${Math.round((avanceAct || 0) * 100)} %`);
        } else if (!conActividad.has(id)) clasificacion = 'sin_actividad';
        else clasificacion = 'normal';
        if (!conActividad.has(id) && clasificacion !== 'sin_actividad') motivos.push('Sin actividad registrada en el período');

        obras.push({
            id,
            codigo: p.codigoProyecto,
            nombre: p.nombre,
            tipo: p.tipo,
            cliente: p.cliente || 'Sin cliente',
            clienteId: p.clientId,
            estadoBase: estadoManual(p.estado),
            estadoActual: salud.estado,
            alertaMotivo: salud.motivo,
            clasificacion,
            motivos,
            responsable: p.responsableNombre,
            personal: Array.from(ao?.personal ?? new Map<string, number>())
                .map(([opId, h]) => ({ id: opId, nombre: nombreOp(opId), horas: r1(h) }))
                .sort((a, b) => b.horas - a.horas),
            asignados: Array.from(asignadosObra.get(id) ?? new Set<string>()).map(nombreOp).sort(),
            horas: r1(ao?.horas ?? 0),
            horasExtra: r1(ao?.extra ?? 0),
            horasDevolucion: r1(ao?.devolucion ?? 0),
            horasAcumuladas: r1(acumHoras),
            horasEstimadas: estimadas,
            fechaInicio: p.fechaInicio,
            fechaFin: p.fechaFin,
            inicioReal: inicioReal.get(id) ?? null,
            tareasCompletadas: tareasPorObra.get(id) ?? [],
            osEmitidas: osPorObra.get(id) ?? [],
            otEjecutadas: otPorObra.get(id) ?? [],
            bitacora: bit,
            demoras: { ...dem, horas: r1(dem.horas) },
            materiales: agruparMateriales(matPorObra.get(id) ?? []),
            avance: { actual: avanceAct, anterior: avanceAnt, tareasTotales: tds?.total ?? 0, tareasCompletadas: tds?.completadas ?? 0 },
            consumo: estimadas > 0 ? acumHoras / estimadas : null,
        });
    }
    obras.sort((a, b) => b.horas - a.horas || a.nombre.localeCompare(b.nombre));

    // ── Personal ──
    const diasHabiles = diasHabilesEntre(desde, hasta);
    const vacPorPersona = new Map<string, Set<string>>();
    for (const v of vacaciones) {
        const s = vacPorPersona.get(v.operatorId) ?? new Set<string>();
        for (let f = v.desde < desde ? desde : v.desde; f <= v.hasta && f <= horizonte.hasta; f = sumarDiasISO(f, 1)) if (esDiaHabil(f)) s.add(f);
        vacPorPersona.set(v.operatorId, s);
    }
    const tardes = new Map<string, number>();
    for (const l of llegadas) tardes.set(l.operatorId, (tardes.get(l.operatorId) || 0) + 1);
    const cumplimiento = new Map<string, { asignadas: number; aTiempo: number; tarde: number; vencidas: number }>();
    for (const t of tareasModulo) {
        if (!t.fechaVencimiento) continue;
        const venc = diaAR(t.fechaVencimiento)!;
        const comp = diaAR(t.fechaCompletada);
        const completa = t.estado === 'completada';
        for (const inv of t.involucrados) {
            const x = cumplimiento.get(inv.operatorId) ?? { asignadas: 0, aTiempo: 0, tarde: 0, vencidas: 0 };
            x.asignadas++;
            if (completa && comp && comp <= venc) x.aTiempo++;
            else if (completa) x.tarde++;
            else if (venc < hoy) x.vencidas++;
            cumplimiento.set(inv.operatorId, x);
        }
    }

    const esPersonalOperativo = (o: { activo: boolean; role: string }) => o.activo && (o.role === 'operador' || o.role === 'supervisor');
    const idsPersonal = new Set(operadores.filter(esPersonalOperativo).map((o) => o.id));
    porPersona.forEach((a, id) => { if (a.horas > 0 || a.faltas.size || a.licencias.size) idsPersonal.add(id); });
    const totalGanadas = rendPersona.size ? Array.from(rendPersona.values()).reduce((s, x) => s + x.act.ganadas, 0) : 0;
    const totalHorasObras = acum[iAct].horasEnObras;

    const empleados: EmpleadoInforme[] = [];
    idsPersonal.forEach((id) => {
        const o = opPorId.get(id);
        if (!o) return;
        const a = porPersona.get(id);
        const vac = Array.from(vacPorPersona.get(id) ?? []).filter((f) => f >= desde && f <= hasta).length;
        const lic = a ? Array.from(a.licencias).filter((f) => esDiaHabil(f)).length : 0;
        const horasDisponibles = Math.max(0, diasHabiles - vac - lic) * c.jornadaHoras;
        const rend = rendPersona.get(id);
        const cu = cumplimiento.get(id) ?? { asignadas: 0, aTiempo: 0, tarde: 0, vencidas: 0 };
        const valorRend = (r: Rend | undefined) => (r && r.medidas >= c.horasMinimasRendimiento ? r.ganadas / r.medidas : null);
        const enObras = a?.enObras ?? 0;
        empleados.push({
            id,
            nombre: o.nombreCompleto,
            rol: o.role,
            posicion: o.posicion,
            activo: o.activo,
            horas: r1(a?.horas ?? 0),
            horasEnObras: r1(enObras),
            horasSinProyecto: r1(a?.sinProyecto ?? 0),
            horasExtra: r1(a?.extra ?? 0),
            horasDevolucion: r1(a?.devolucion ?? 0),
            diasTrabajados: a?.dias.size ?? 0,
            diasVacaciones: vac,
            diasLicencia: lic,
            faltas: a?.faltas.size ?? 0,
            llegadasTarde: tardes.get(id) ?? 0,
            horasDisponibles,
            utilizacion: horasDisponibles > 0 ? enObras / horasDisponibles : null,
            asignado: personasAsignadas.has(id) || enObras > 0,
            obras: Array.from(a?.obras ?? new Map<string, number>())
                .map(([pid, h]) => ({ id: pid, nombre: proyPorId.get(pid)?.codigoProyecto || proyPorId.get(pid)?.nombre || 'Obra', horas: r1(h) }))
                .sort((x, y) => y.horas - x.horas),
            otEjecutadas: otPorPersona.get(id)?.act ?? 0,
            otResponsable: otPorPersona.get(id)?.responsable ?? 0,
            osEmitidas: osPorPersona.get(id)?.act ?? 0,
            tareasCompletadas: tareasPorPersona.get(id)?.act ?? 0,
            horasEstimadasCompletadas: r1(tareasPorPersona.get(id)?.estimadas ?? 0),
            cumplimiento: { ...cu, porcentaje: cu.asignadas >= c.tareasMinimasCumplimiento ? cu.aTiempo / cu.asignadas : null },
            rendimiento: {
                horasGanadas: r1(rend?.act.ganadas ?? 0),
                horasMedidas: r1(rend?.act.medidas ?? 0),
                valor: valorRend(rend?.act),
                cobertura: enObras > 0 ? (rend?.act.medidas ?? 0) / enObras : null,
                porEtiqueta: Array.from(rend?.act.porEtiqueta ?? new Map<string, { ganadas: number; medidas: number }>())
                    .map(([etiqueta, v]) => ({ etiqueta, horasGanadas: r1(v.ganadas), horasMedidas: r1(v.medidas), valor: v.medidas >= c.horasMinimasRendimiento / 2 ? v.ganadas / v.medidas : null }))
                    .sort((x, y) => y.horasMedidas - x.horasMedidas),
            },
            participacionHoras: div(enObras, totalHorasObras),
            participacionProduccion: totalGanadas > 0 ? (rend?.act.ganadas ?? 0) / totalGanadas : null,
            anterior: {
                horas: r1(a?.horasAnt ?? 0),
                otEjecutadas: otPorPersona.get(id)?.ant ?? 0,
                osEmitidas: osPorPersona.get(id)?.ant ?? 0,
                tareasCompletadas: tareasPorPersona.get(id)?.ant ?? 0,
                rendimiento: valorRend(rend?.ant),
            },
        });
    });
    empleados.sort((a, b) => b.horas - a.horas || a.nombre.localeCompare(b.nombre));

    const disponibles = empleados.filter((e) => e.activo && (e.rol === 'operador' || e.rol === 'supervisor'));
    const horasDisponiblesTot = disponibles.reduce((s, e) => s + e.horasDisponibles, 0);
    const distribucion = obras
        .filter((o) => o.horas > 0)
        .map((o) => ({ obraId: o.id, obra: o.codigo ? `${o.codigo} · ${o.nombre}` : o.nombre, personas: o.personal.length, horas: o.horas }))
        .sort((a, b) => b.horas - a.horas);

    // ── Productividad general ──
    const ganadasAct = acum[iAct].ganadas;
    const medidasAct = acum[iAct].medidas;
    const productividad = {
        horasTotales: r1(acum[iAct].horasTotales),
        horasEnObras: r1(acum[iAct].horasEnObras),
        otEjecutadas: acum[iAct].otEjecutadas,
        osEmitidas: acum[iAct].osEmitidas,
        tareasCompletadas: acum[iAct].tareasCompletadas,
        obrasFinalizadas: acum[iAct].obrasFinalizadas,
        rendimiento: medidasAct >= c.horasMinimasRendimiento ? ganadasAct / medidasAct : null,
        horasMedidas: r1(medidasAct),
        horasGanadas: r1(ganadasAct),
        cobertura: div(medidasAct, acum[iAct].horasEnObras),
        rendimientoAnterior: acum[iAnt].medidas >= c.horasMinimasRendimiento ? acum[iAnt].ganadas / acum[iAnt].medidas : null,
        porEtiqueta: Array.from(rendEtiqueta)
            .map(([etiqueta, v]) => ({ etiqueta, tareas: v.tareas, horasEstimadas: r1(v.estimadas), horasReales: r1(v.reales), valor: v.reales >= c.horasMinimasRendimiento / 2 ? v.estimadas / v.reales : null }))
            .sort((a, b) => b.horasReales - a.horasReales),
    };

    // ── Producción por cliente ──
    const porCliente = new Map<string, DatosInforme['produccion']['porCliente'][number]>();
    for (const o of obras) {
        const k = o.clienteId ?? `sin:${o.cliente}`;
        const x = porCliente.get(k) ?? { clienteId: o.clienteId, cliente: o.cliente, obras: 0, obrasConActividad: 0, horas: 0, otEjecutadas: 0, osEmitidas: 0, tareasCompletadas: 0 };
        x.obras++;
        if (conActividad.has(o.id)) x.obrasConActividad++;
        x.horas = r1(x.horas + o.horas);
        x.otEjecutadas += o.otEjecutadas.length;
        x.osEmitidas += o.osEmitidas.length;
        x.tareasCompletadas += o.tareasCompletadas.length;
        porCliente.set(k, x);
    }

    // ── Obras cerradas ──
    const obrasCerradas = await armarCerradas(cerradas, { horasCerradas, auditCierres, presupuestos, materialesCerradas, tareasDeObra, inicioReal, nombreOp, avisos });

    // ── Proyección ──
    const proyeccion = armarProyeccion({
        c,
        hasta,
        horizonte,
        obrasBase,
        tareasDeObra,
        acumuladasPorObra,
        ots,
        planningFuturo,
        asignaciones,
        disponibilidad,
        vacPorPersona,
        idsPersonal: new Set(disponibles.map((e) => e.id)),
        nombreOp,
    });

    // ── Avisos de calidad de datos ──
    if (acum[iAct].horasEnObras > 0) {
        const sinTarea = horasObraSinTarea / acum[iAct].horasEnObras;
        if (sinTarea > 0.5)
            avisos.push({ nivel: 'atencion', mensaje: `El ${Math.round(sinTarea * 100)} % de las horas en obras se registró sin indicar la tarea: el rendimiento se mide solo sobre el resto.` });
    }
    if (horasSinProyecto > 0) avisos.push({ nivel: 'info', mensaje: `${r1(horasSinProyecto)} h se registraron sin obra (base, taller, administración u otras causas con horas).` });
    const sinEstimadas = obras.filter((o) => o.horasEstimadas <= 0 && o.clasificacion !== 'sin_actividad').length;
    if (sinEstimadas) avisos.push({ nivel: 'info', mensaje: `${sinEstimadas} obra${sinEstimadas > 1 ? 's' : ''} con actividad no tiene${sinEstimadas > 1 ? 'n' : ''} horas estimadas: no se puede medir su consumo.` });
    if (hasta >= hoy) avisos.push({ nivel: 'atencion', mensaje: 'El período todavía no terminó: los datos pueden cambiar hasta su cierre.' });
    avisos.push({ nivel: 'info', mensaje: 'El estado de las obras y la proyección se calculan con la información disponible al generar el informe.' });

    return {
        esquema: ESQUEMA_VERSION,
        tipo: periodo.tipo,
        periodo: { desde, hasta, etiqueta: periodo.etiqueta, diasHabiles },
        anterior: { desde: ant.desde, hasta: ant.hasta, etiqueta: ant.etiqueta },
        calculadoEn: new Date().toISOString(),
        criterios: c,
        produccion: {
            ...conteos(acum[iAct]),
            obrasConActividad: conActividad.size,
            obrasContinuan: obras.filter((o) => o.clasificacion !== 'finalizada' && activosAlCierre.has(o.id) && o.estadoBase !== 'finalizado').length,
            horasExtra: r1(horasExtra),
            horasDevolucion: r1(horasDevolucion),
            horasSinProyecto: r1(horasSinProyecto),
            otAbiertasAlCierre: ots.filter((o) => ESTADOS_OT_ABIERTA.includes(o.estado) || (o.fechaCierre && (diaAR(o.fechaCierre) || '') > hasta)).length,
            horasCertificadasOt: r1(horasCertificadasOt),
            porTipoProyecto: Array.from(horasPorTipo).map(([tipo, v]) => ({ tipo, obras: v.obras.size, horas: r1(v.horas) })).sort((a, b) => b.horas - a.horas),
            anterior: conteos(acum[iAnt]),
            serie: puntosSerie,
            porCliente: Array.from(porCliente.values()).sort((a, b) => b.horas - a.horas),
            horasPorOt: horasPorOt.slice(0, 100),
        },
        obras,
        personal: {
            totalDisponible: disponibles.length,
            activosEnPeriodo: empleados.filter((e) => e.horas > 0).length,
            asignadosAObras: disponibles.filter((e) => e.asignado).length,
            sinAsignacion: disponibles.filter((e) => !e.asignado).length,
            horasTotales: r1(acum[iAct].horasTotales),
            horasDisponibles: horasDisponiblesTot,
            utilizacion: horasDisponiblesTot > 0 ? disponibles.reduce((s, e) => s + e.horasEnObras, 0) / horasDisponiblesTot : null,
            empleados,
            distribucionPorObra: distribucion,
        },
        productividad,
        obrasCerradas,
        proyeccion,
        semanas: referencias,
        avisos,
    };
}

function horasEntre(inicio: unknown, fin: unknown): number {
    if (typeof inicio !== 'string' || typeof fin !== 'string' || !/^\d{2}:\d{2}$/.test(inicio) || !/^\d{2}:\d{2}$/.test(fin)) return 0;
    const [h1, m1] = inicio.split(':').map(Number);
    const [h2, m2] = fin.split(':').map(Number);
    let d = h2 * 60 + m2 - (h1 * 60 + m1);
    if (d < 0) d += 24 * 60;
    return Math.round((d / 60) * 100) / 100;
}

/** Agrupa materiales iguales (mismo nombre, unidad y origen); las cantidades solo se suman dentro de la misma unidad. */
function agruparMateriales(lista: MaterialObra[]): MaterialObra[] {
    const m = new Map<string, MaterialObra>();
    for (const x of lista) {
        const k = `${x.origen}|${x.nombre.trim().toLowerCase()}|${x.unidad.trim().toLowerCase()}`;
        const prev = m.get(k);
        if (!prev) m.set(k, { ...x });
        else {
            prev.cantidad = r2(prev.cantidad + x.cantidad);
            prev.importe = prev.importe === null || x.importe === null ? null : r2(prev.importe + x.importe);
        }
    }
    return Array.from(m.values()).sort((a, b) => (b.importe ?? 0) - (a.importe ?? 0) || b.cantidad - a.cantidad).slice(0, 40);
}

// ── Obras cerradas ───────────────────────────────────────────────────────────────────────────────────────────────

async function armarCerradas(
    cerradas: (ProyectoBase & { responsableNombre: string | null; finalizadoConPendientes: boolean })[],
    ctx: {
        horasCerradas: { projectId: string | null; operatorId: string; isDevolucion: boolean; _sum: { horasTrabajadas: number | null } }[];
        auditCierres: { entityId: string | null; oldValue: unknown; newValue: unknown; metadata: unknown }[];
        presupuestos: { proyectoId: string | null }[];
        materialesCerradas: { proyectoId: string; nombre: string; codigo: string | null; unidad: string; cantidadSolicitada: number; cantidadEntregada: number; precioVenta: number | null; usos: { cantidadUtilizada: number }[] }[];
        tareasDeObra: Map<string, { totalEst: number }>;
        inicioReal: Map<string, string | null>;
        nombreOp: (id: string) => string;
        avisos: AvisoDatos[];
    }
): Promise<ObraCerrada[]> {
    if (!cerradas.length) return [];
    const conPresupuesto = new Set(ctx.presupuestos.map((p) => p.proyectoId).filter(Boolean) as string[]);
    const reportes = new Map<string, Awaited<ReturnType<typeof presupuestadoVsReal>>>();
    await Promise.all(
        Array.from(conPresupuesto).map(async (id) => {
            try {
                reportes.set(id, await presupuestadoVsReal(id));
            } catch (e) {
                console.error('[INFORMES_OPERATIVOS] presupuesto vs real', id, e);
            }
        })
    );

    return cerradas.map((p) => {
        const horas = ctx.horasCerradas.filter((h) => h.projectId === p.id);
        const porOp = new Map<string, number>();
        let reales = 0;
        let devolucion = 0;
        for (const h of horas) {
            const v = h._sum.horasTrabajadas || 0;
            reales += v;
            if (h.isDevolucion) devolucion += v;
            porOp.set(h.operatorId, (porOp.get(h.operatorId) || 0) + v);
        }
        const tds = ctx.tareasDeObra.get(p.id);
        const estimadas = p.horasEstimadas > 0 ? p.horasEstimadas : tds && tds.totalEst > 0 ? tds.totalEst : null;
        const cierre = ctx.auditCierres.find((a) => a.entityId === p.id && (a.metadata as { accion?: string } | null)?.accion === 'finalizar');
        const previo = (cierre?.oldValue as { fechaFin?: unknown } | null)?.fechaFin;
        const finPrevisto = typeof previo === 'string' && /^\d{4}-\d{2}-\d{2}/.test(previo) ? previo.slice(0, 10) : null;
        const inicio = ctx.inicioReal.get(p.id) ?? null;

        // Materiales
        let materiales: ObraCerrada['materiales'];
        let costos: ObraCerrada['costos'] = { fuente: 'ninguna', presupuestado: null, real: null, desvioPct: null, nota: 'La obra no tiene presupuesto aceptado: no hay costo previsto para comparar.' };
        const rep = reportes.get(p.id);
        if (rep && rep.tienePresupuesto) {
            const filas: MaterialCierre[] = rep.materiales.filas.map((m) => ({
                descripcion: m.descripcion,
                codigo: m.codigo,
                unidad: m.unidad || 'unidad',
                cantidadPrevista: m.cantidadPresupuesto,
                cantidadUsada: m.cantidadUsada,
                importePrevisto: m.importePresupuesto,
                importeReal: m.importeReal,
            }));
            for (const x of rep.materiales.extras) filas.push({ descripcion: x.descripcion, codigo: x.codigo, unidad: x.unidad, cantidadPrevista: null, cantidadUsada: x.cantidad, importePrevisto: null, importeReal: x.real });
            materiales = { fuente: 'presupuesto', filas, importePrevisto: rep.materiales.presupuestado, importeReal: rep.materiales.real, desvioPct: rep.materiales.presupuestado > 0 ? rep.materiales.real / rep.materiales.presupuestado - 1 : null };
            costos = {
                fuente: 'presupuesto',
                presupuestado: rep.monto.presupuestado.total,
                real: rep.monto.real.total,
                desvioPct: rep.monto.presupuestado.total > 0 ? rep.monto.real.total / rep.monto.presupuestado.total - 1 : null,
                nota: 'Montos netos. La mano de obra real se valoriza con las horas consumidas del proyecto (extras ×2) al valor hora promedio del presupuesto, igual que el reporte presupuestado vs. real.',
            };
        } else {
            const mats = ctx.materialesCerradas.filter((m) => m.proyectoId === p.id);
            if (mats.length) {
                const filas: MaterialCierre[] = mats.map((m) => {
                    const usada = m.usos.length ? m.usos.reduce((s, u) => s + u.cantidadUtilizada, 0) : m.cantidadEntregada;
                    return {
                        descripcion: m.nombre,
                        codigo: m.codigo,
                        unidad: m.unidad,
                        cantidadPrevista: m.cantidadSolicitada > 0 ? m.cantidadSolicitada : null,
                        cantidadUsada: r2(usada),
                        importePrevisto: m.precioVenta && m.cantidadSolicitada > 0 ? r2(m.precioVenta * m.cantidadSolicitada) : null,
                        importeReal: m.precioVenta ? r2(m.precioVenta * usada) : null,
                    };
                });
                const comparables = filas.filter((f) => f.importePrevisto !== null && f.importeReal !== null);
                const prev = comparables.reduce((s, f) => s + (f.importePrevisto || 0), 0);
                const real = comparables.reduce((s, f) => s + (f.importeReal || 0), 0);
                materiales = { fuente: 'provision', filas, importePrevisto: comparables.length ? r2(prev) : null, importeReal: comparables.length ? r2(real) : null, desvioPct: prev > 0 ? real / prev - 1 : null };
            } else {
                materiales = { fuente: 'ninguna', filas: [], importePrevisto: null, importeReal: null, desvioPct: null };
            }
        }

        return {
            id: p.id,
            codigo: p.codigoProyecto,
            nombre: p.nombre,
            cliente: p.cliente || 'Sin cliente',
            tipo: p.tipo,
            responsable: p.responsableNombre,
            personal: Array.from(porOp)
                .map(([id, h]) => ({ nombre: ctx.nombreOp(id), horas: r1(h) }))
                .sort((a, b) => b.horas - a.horas),
            fechaInicioPrevista: p.fechaInicio,
            inicioReal: inicio,
            fechaFin: p.fechaFin,
            finPrevisto,
            duracionDias: inicio && p.fechaFin ? diasEntreISO(inicio, p.fechaFin) + 1 : null,
            diasDesvioPlazo: finPrevisto && p.fechaFin ? diasEntreISO(finPrevisto, p.fechaFin) : null,
            horasEstimadas: estimadas,
            horasReales: r1(reales),
            horasDevolucion: r1(devolucion),
            desvioHoras: estimadas ? r1(reales - estimadas) : null,
            desvioHorasPct: estimadas ? reales / estimadas - 1 : null,
            finalizadaConPendientes: p.finalizadoConPendientes,
            materiales,
            costos,
        };
    });
}

// ── Proyección ───────────────────────────────────────────────────────────────────────────────────────────────────

function armarProyeccion(ctx: {
    c: CriteriosInforme;
    hasta: string;
    horizonte: { desde: string; hasta: string };
    obrasBase: (ProyectoBase & { responsableNombre: string | null })[];
    tareasDeObra: Map<string, { total: number; totalEst: number; hechasAct: number; completadas: number }>;
    acumuladasPorObra: Map<string, number>;
    ots: { numeroOT: string; estado: string; cliente: { nombre: string }; proyecto: { nombre: string; codigoProyecto: string | null }; responsable: { nombreCompleto: string } }[];
    planningFuturo: { fecha: string; projectId: string | null; operatorIds: string[]; horas: number }[];
    asignaciones: { projectId: string; operatorId: string; fechaDesde: string; fechaHasta: string; horasDia: number }[];
    disponibilidad: Awaited<ReturnType<typeof calcularDisponibilidad>>;
    vacPorPersona: Map<string, Set<string>>;
    idsPersonal: Set<string>;
    nombreOp: (id: string) => string;
}): Proyeccion {
    const { c, horizonte } = ctx;
    const diasHab = diasHabilesEntre(horizonte.desde, horizonte.hasta);
    const enCurso = ctx.obrasBase.filter((p) => ['activo', 'planificado'].includes(estadoManual(p.estado)));
    const aObra = (p: ProyectoBase, fecha: string | null): ObraProyeccion => {
        const t = ctx.tareasDeObra.get(p.id);
        return {
            id: p.id,
            codigo: p.codigoProyecto,
            nombre: p.nombre,
            cliente: p.cliente || 'Sin cliente',
            fecha,
            horasPendientes: t && t.totalEst > 0 ? r1(t.totalEst - t.hechasAct) : null,
            tareasPendientes: t ? t.total - t.completadas : 0,
        };
    };
    const continuan = enCurso.filter((p) => !p.fechaInicio || p.fechaInicio <= ctx.horizonte.hasta).map((p) => aObra(p, p.fechaFin));
    const aComenzar = ctx.obrasBase
        .filter((p) => ['por_hacer', 'planificado'].includes(estadoManual(p.estado)) && enRango(p.fechaInicio, horizonte.desde, horizonte.hasta))
        .map((p) => aObra(p, p.fechaInicio));
    const aFinalizar = enCurso.filter((p) => enRango(p.fechaFin, horizonte.desde, horizonte.hasta)).map((p) => aObra(p, p.fechaFin));

    const otAbiertas = ctx.ots
        .filter((o) => ESTADOS_OT_ABIERTA.includes(o.estado))
        .map((o) => ({ numero: o.numeroOT, obra: o.proyecto.codigoProyecto || o.proyecto.nombre, cliente: o.cliente.nombre, estado: o.estado, responsable: o.responsable.nombreCompleto }));

    // Agenda y asignaciones dentro del horizonte (datos confirmados)
    let horasPlanificadas = 0;
    const obrasConGente = new Set<string>();
    for (const b of ctx.planningFuturo) {
        if (!enRango(b.fecha, horizonte.desde, horizonte.hasta)) continue;
        horasPlanificadas += b.horas * b.operatorIds.length;
        if (b.projectId) obrasConGente.add(b.projectId);
    }
    let asignacionesPlan = 0;
    for (const a of ctx.asignaciones) {
        if (a.fechaHasta < horizonte.desde || a.fechaDesde > horizonte.hasta) continue;
        asignacionesPlan++;
        obrasConGente.add(a.projectId);
    }

    // Estimación de horas requeridas: horas pendientes repartidas en los días hábiles hasta el fin previsto
    const detalle: Proyeccion['estimaciones']['detalle'] = [];
    const sinDatos: string[] = [];
    for (const p of enCurso) {
        const t = ctx.tareasDeObra.get(p.id);
        let pendientes: number | null = null;
        if (t && t.totalEst > 0) pendientes = Math.max(0, t.totalEst - t.hechasAct);
        else if (p.horasEstimadas > 0) pendientes = Math.max(0, p.horasEstimadas - (ctx.acumuladasPorObra.get(p.id) || 0));
        const nombre = p.codigoProyecto ? `${p.codigoProyecto} · ${p.nombre}` : p.nombre;
        if (pendientes === null || !p.fechaFin) {
            sinDatos.push(nombre);
            continue;
        }
        if (pendientes <= 0) continue;
        const desdeObra = p.fechaInicio && p.fechaInicio > horizonte.desde ? p.fechaInicio : horizonte.desde;
        if (desdeObra > horizonte.hasta) continue;
        const restantes = p.fechaFin < desdeObra ? 0 : diasHabilesEntre(desdeObra, p.fechaFin);
        const enHorizonte = restantes <= 0 ? pendientes : (pendientes * diasHabilesEntre(desdeObra, p.fechaFin < horizonte.hasta ? p.fechaFin : horizonte.hasta)) / restantes;
        detalle.push({ obra: nombre, horasPendientes: r1(pendientes), diasRestantes: restantes, horasEnHorizonte: r1(enHorizonte), personasDia: diasHab > 0 ? r1(enHorizonte / diasHab / c.jornadaHoras) : 0 });
    }
    detalle.sort((a, b) => b.horasEnHorizonte - a.horasEnHorizonte);
    const requeridas = detalle.reduce((s, d) => s + d.horasEnHorizonte, 0);

    // Capacidad: días hábiles del horizonte sin vacaciones, por persona operativa
    let capacidad = 0;
    let personasDisp = 0;
    ctx.idsPersonal.forEach((id) => {
        const vac = ctx.vacPorPersona.get(id) ?? new Set<string>();
        let dias = 0;
        for (let f = horizonte.desde; f <= horizonte.hasta; f = sumarDiasISO(f, 1)) if (esDiaHabil(f) && !vac.has(f)) dias++;
        if (dias > 0) personasDisp++;
        capacidad += dias * c.jornadaHoras;
    });

    // Conflictos de asignación: la misma persona en dos lugares el mismo día por encima de la jornada, o asignada en vacaciones
    const conflictos: Proyeccion['conflictos'] = [];
    for (const op of ctx.disponibilidad.operadores) {
        if (!ctx.idsPersonal.has(op.id)) continue;
        const vac = ctx.vacPorPersona.get(op.id) ?? new Set<string>();
        for (const [fecha, celda] of Object.entries(op.celdas)) {
            if (celda.tipo === 'libre') continue;
            if (vac.has(fecha)) conflictos.push({ persona: op.nombre, fecha, detalle: `Asignado durante sus vacaciones: ${celda.detalle.join(', ')}` });
            else if (celda.detalle.length > 1 && (celda.horas > c.jornadaHoras || celda.tipo === 'viaje'))
                conflictos.push({ persona: op.nombre, fecha, detalle: celda.detalle.join(' · ') });
        }
    }
    conflictos.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.persona.localeCompare(b.persona));

    const alertas: Proyeccion['alertas'] = [];
    if (requeridas > 0 && requeridas > capacidad)
        alertas.push({ tipo: 'capacidad', tono: 'danger', mensaje: `Las horas pendientes estimadas (${r1(requeridas)} h) superan la capacidad del personal (${r1(capacidad)} h) en el horizonte.` });
    else if (requeridas > 0 && requeridas > capacidad * 0.85)
        alertas.push({ tipo: 'capacidad', tono: 'warning', mensaje: `Las horas pendientes estimadas usan el ${Math.round((requeridas / capacidad) * 100)} % de la capacidad del personal.` });
    const atrasadas = enCurso.filter((p) => p.fechaFin && p.fechaFin < horizonte.desde);
    for (const p of atrasadas.slice(0, 10))
        alertas.push({ tipo: 'plazo', tono: 'danger', mensaje: `${p.codigoProyecto || p.nombre}: la fecha de fin prevista (${p.fechaFin!.split('-').reverse().join('/')}) ya pasó y sigue en curso.` });
    const sinGente = detalle.filter((d) => {
        const p = enCurso.find((x) => (x.codigoProyecto ? `${x.codigoProyecto} · ${x.nombre}` : x.nombre) === d.obra);
        return p && !obrasConGente.has(p.id) && d.horasEnHorizonte > 0;
    });
    for (const d of sinGente.slice(0, 10))
        alertas.push({ tipo: 'asignacion', tono: 'warning', mensaje: `${d.obra}: requiere ${d.horasEnHorizonte} h en el horizonte y no tiene personal asignado ni agendado.` });
    if (conflictos.length) alertas.push({ tipo: 'conflictos', tono: 'warning', mensaje: `${conflictos.length} conflicto${conflictos.length > 1 ? 's' : ''} de asignación en la agenda.` });

    return {
        desde: horizonte.desde,
        hasta: horizonte.hasta,
        diasHabiles: diasHab,
        confirmados: {
            obrasContinuan: continuan.sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999')),
            tareasPendientes: continuan.reduce((s, o) => s + o.tareasPendientes, 0),
            horasPendientes: r1(continuan.reduce((s, o) => s + (o.horasPendientes || 0), 0)),
            otAbiertas: otAbiertas.slice(0, 100),
            horasPlanificadas: r1(horasPlanificadas),
            asignacionesPlanificadas: asignacionesPlan,
            obrasAComenzar: aComenzar,
            obrasAFinalizar: aFinalizar,
        },
        estimaciones: {
            horasRequeridas: detalle.length ? r1(requeridas) : null,
            personasRequeridas: detalle.length && diasHab > 0 ? r1(requeridas / diasHab / c.jornadaHoras) : null,
            capacidadHoras: r1(capacidad),
            personasDisponibles: personasDisp,
            obrasSinDatos: sinDatos,
            detalle: detalle.slice(0, 50),
        },
        alertas,
        conflictos: conflictos.slice(0, 100),
    };
}

// ── Historial individual ─────────────────────────────────────────────────────────────────────────────────────────

export interface HistorialEmpleado {
    empleado: { id: string; nombre: string; rol: string; posicion: string | null; activo: boolean };
    criterios: CriteriosInforme;
    serie: {
        etiqueta: string;
        desde: string;
        hasta: string;
        horas: number;
        horasEnObras: number;
        horasExtra: number;
        diasTrabajados: number;
        otEjecutadas: number;
        osEmitidas: number;
        tareasCompletadas: number;
        horasMedidas: number;
        rendimiento: number | null;
    }[];
    obras: { nombre: string; cliente: string; horas: number }[];
    porEtiqueta: { etiqueta: string; horasGanadas: number; horasMedidas: number; valor: number | null }[];
}

/**
 * Evolución de una persona en los últimos períodos (para el detalle individual). Mismas reglas que el informe:
 * horas del registro sin causas, OS en las que participó, OT con ciclo firmado en las que participó, tareas de obra
 * que completó y rendimiento sobre las tareas completadas con horas estimadas en las que registró horas.
 */
export async function historialEmpleado(operatorId: string, periodo: Periodo, periodos?: number): Promise<HistorialEmpleado | null> {
    const c = criteriosPorDefecto(periodo.tipo);
    const serie = serieDePeriodos(periodo, Math.min(Math.max(periodos ?? 12, 2), 24));
    const desde = serie[0].desde;
    const hasta = periodo.hasta;
    const idx = (f: string | null | undefined) => (f ? serie.findIndex((s) => f >= s.desde && f <= s.hasta) : -1);

    const op = await prisma.operator.findUnique({ where: { id: operatorId }, select: { id: true, nombreCompleto: true, role: true, posicion: true, activo: true } });
    if (!op) return null;

    const [entradas, oss, ciclos, tareasHechas, tareasConHoras] = await Promise.all([
        prisma.timeEntry.findMany({
            where: { operatorId, fecha: { gte: desde, lte: hasta }, causaRegistro: null },
            select: { fecha: true, horasTrabajadas: true, isExtra: true, projectId: true, project: { select: { nombre: true, codigoProyecto: true, tipo: true, client: { select: { nombre: true } } } } },
        }),
        prisma.ordenServicioOperador.findMany({
            where: { operadorId: operatorId, ordenServicio: { fechaCreacion: { gte: inicioDia(desde), lte: finDia(hasta) }, estado: { not: 'cancelada' } } },
            select: { ordenServicio: { select: { id: true, fechaCreacion: true } } },
        }),
        prisma.otCicloOperador.findMany({
            where: { operadorId: operatorId, ciclo: { fechaFirma: { gte: inicioDia(desde), lte: finDia(hasta) } } },
            select: { ciclo: { select: { ordenTrabajoId: true, fechaFirma: true } } },
        }),
        prisma.proyectoTarea.findMany({ where: { completadaPorId: operatorId, completada: true, completadaEn: { gte: inicioDia(desde), lte: finDia(hasta) } }, select: { completadaEn: true } }),
        prisma.proyectoTarea.findMany({
            where: { completada: true, horasEstimadas: { gt: 0 }, completadaEn: { gte: inicioDia(desde), lte: finDia(hasta) }, registros: { some: { operatorId, causaRegistro: null } } },
            select: { id: true, horasEstimadas: true, completadaEn: true, etiqueta: true, project: { select: { tipoActividad: true } } },
        }),
    ]);

    const horasTareas = tareasConHoras.length
        ? await prisma.timeEntry.groupBy({ by: ['proyectoTareaId', 'operatorId'], where: { proyectoTareaId: { in: tareasConHoras.map((t) => t.id) }, causaRegistro: null }, _sum: { horasTrabajadas: true } })
        : [];
    const totalTarea = new Map<string, number>();
    const propiasTarea = new Map<string, number>();
    for (const r of horasTareas) {
        if (!r.proyectoTareaId) continue;
        const h = r._sum.horasTrabajadas || 0;
        totalTarea.set(r.proyectoTareaId, (totalTarea.get(r.proyectoTareaId) || 0) + h);
        if (r.operatorId === operatorId) propiasTarea.set(r.proyectoTareaId, (propiasTarea.get(r.proyectoTareaId) || 0) + h);
    }

    const filas = serie.map((s) => ({ etiqueta: s.etiqueta, desde: s.desde, hasta: s.hasta, horas: 0, horasEnObras: 0, horasExtra: 0, dias: new Set<string>(), ot: new Set<string>(), osEmitidas: 0, tareasCompletadas: 0, ganadas: 0, medidas: 0 }));
    const obras = new Map<string, { nombre: string; cliente: string; horas: number }>();
    for (const e of entradas) {
        const i = idx(e.fecha);
        const h = e.horasTrabajadas || 0;
        if (i < 0 || h <= 0) continue;
        filas[i].horas += h;
        filas[i].dias.add(e.fecha);
        if (e.isExtra) filas[i].horasExtra += h;
        if (e.projectId && e.project && e.project.tipo !== 'interno') {
            filas[i].horasEnObras += h;
            const o = obras.get(e.projectId) ?? { nombre: e.project.codigoProyecto ? `${e.project.codigoProyecto} · ${e.project.nombre}` : e.project.nombre, cliente: e.project.client?.nombre || 'Sin cliente', horas: 0 };
            o.horas += h;
            obras.set(e.projectId, o);
        }
    }
    const osVistas = new Set<string>();
    for (const o of oss) {
        if (osVistas.has(o.ordenServicio.id)) continue;
        osVistas.add(o.ordenServicio.id);
        const i = idx(diaAR(o.ordenServicio.fechaCreacion));
        if (i >= 0) filas[i].osEmitidas++;
    }
    for (const x of ciclos) {
        const i = idx(diaAR(x.ciclo.fechaFirma));
        if (i >= 0) filas[i].ot.add(x.ciclo.ordenTrabajoId);
    }
    for (const t of tareasHechas) {
        const i = idx(diaAR(t.completadaEn));
        if (i >= 0) filas[i].tareasCompletadas++;
    }
    const etiquetas = new Map<string, { ganadas: number; medidas: number }>();
    for (const t of tareasConHoras) {
        const total = totalTarea.get(t.id) || 0;
        const propias = propiasTarea.get(t.id) || 0;
        const i = idx(diaAR(t.completadaEn));
        if (i < 0 || total <= 0 || propias <= 0) continue;
        const ganadas = t.horasEstimadas * (propias / total);
        filas[i].ganadas += ganadas;
        filas[i].medidas += propias;
        const et = t.etiqueta || t.project?.tipoActividad || 'Sin etiqueta';
        const e = etiquetas.get(et) ?? { ganadas: 0, medidas: 0 };
        e.ganadas += ganadas;
        e.medidas += propias;
        etiquetas.set(et, e);
    }

    return {
        empleado: { id: op.id, nombre: op.nombreCompleto, rol: op.role, posicion: op.posicion, activo: op.activo },
        criterios: c,
        serie: filas.map((f) => ({
            etiqueta: f.etiqueta,
            desde: f.desde,
            hasta: f.hasta,
            horas: r1(f.horas),
            horasEnObras: r1(f.horasEnObras),
            horasExtra: r1(f.horasExtra),
            diasTrabajados: f.dias.size,
            otEjecutadas: f.ot.size,
            osEmitidas: f.osEmitidas,
            tareasCompletadas: f.tareasCompletadas,
            horasMedidas: r1(f.medidas),
            rendimiento: f.medidas >= c.horasMinimasRendimiento ? f.ganadas / f.medidas : null,
        })),
        obras: Array.from(obras.values())
            .map((o) => ({ ...o, horas: r1(o.horas) }))
            .sort((a, b) => b.horas - a.horas)
            .slice(0, 20),
        porEtiqueta: Array.from(etiquetas)
            .map(([etiqueta, v]) => ({ etiqueta, horasGanadas: r1(v.ganadas), horasMedidas: r1(v.medidas), valor: v.medidas >= c.horasMinimasRendimiento ? v.ganadas / v.medidas : null }))
            .sort((a, b) => b.horasMedidas - a.horasMedidas),
    };
}
