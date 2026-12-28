/** Une el registro de tiempos con las órdenes de trabajo. Todo cambio de horas pasa por `sincronizarHorasOt`. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { r2 } from '@/lib/manoObra/costo';
import { tarifaHora } from '@/lib/manoObra/tarifa';
import { conRegistradas, ESTADOS_OT_CON_HORAS } from '@/lib/ot/horas';

type Tx = Prisma.TransactionClient;

export class ErrorHorasOt extends Error {
    constructor(mensaje: string, public status = 400) {
        super(mensaje);
    }
}

/**
 * Una orden por vez: dos cambios de horas a la vez, o un cambio durante la firma, no se pisan. Tiene que ser lo primero
 * de la transacción, antes de tocar registros o el proyecto: con otro orden, dos operaciones se pueden trabar entre sí.
 */
export async function bloquearOts(tx: Tx, ids: readonly string[]) {
    const unicas = Array.from(new Set(ids)).sort();
    if (unicas.length) await tx.$queryRaw`SELECT "id" FROM "OrdenTrabajo" WHERE "id" IN (${Prisma.join(unicas)}) ORDER BY "id" FOR NO KEY UPDATE`;
}

/** Recalcula los totales del ciclo a partir de sus operadores y materiales. */
export async function recalcularTotalesCiclo(tx: Tx, cicloId: string) {
    const [ops, mats] = await Promise.all([
        tx.otCicloOperador.findMany({ where: { cicloId }, select: { horas: true, costoManoObra: true } }),
        tx.otCicloMaterial.findMany({ where: { cicloId }, select: { importeTotal: true } }),
    ]);
    const totalManoObra = r2(ops.reduce((a, o) => a + o.costoManoObra, 0));
    const totalMateriales = r2(mats.reduce((a, m) => a + m.importeTotal, 0));
    await tx.otCiclo.update({
        where: { id: cicloId },
        data: { totalHoras: r2(ops.reduce((a, o) => a + o.horas, 0)), totalManoObra, totalMateriales, totalGeneral: r2(totalManoObra + totalMateriales) },
    });
}

/** Ciclo sin firmar de la orden. Si se reabrió una orden con todo firmado, abre el siguiente. */
async function cicloAbierto(tx: Tx, ordenTrabajoId: string) {
    const ultimo = await tx.otCiclo.findFirst({ where: { ordenTrabajoId }, orderBy: { numeroCiclo: 'desc' }, select: { id: true, numeroCiclo: true, estado: true } });
    if (ultimo && ultimo.estado !== 'FIRMADO') return ultimo;
    const hoy = new Date();
    return tx.otCiclo.create({
        data: { ordenTrabajoId, numeroCiclo: (ultimo?.numeroCiclo ?? 0) + 1, periodo: `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}` },
        select: { id: true, numeroCiclo: true, estado: true },
    });
}

/**
 * Pasa a la orden las horas del registro que todavía no se firmaron. Conserva los ajustes de cada persona, salvo los de
 * `reemplazar`, a quienes se les cobra lo registrado. Las devoluciones no se cobran.
 */
export async function sincronizarHorasOt(tx: Tx, ordenTrabajoId: string, reemplazar: ReadonlySet<string> = new Set()) {
    await bloquearOts(tx, [ordenTrabajoId]);
    const ot = await tx.ordenTrabajo.findUniqueOrThrow({ where: { id: ordenTrabajoId }, select: { clienteId: true, estado: true, numeroOT: true } });
    if (ot.estado === 'CERRADA') throw new ErrorHorasOt(`La orden ${ot.numeroOT} ya está cerrada`);
    const ciclo = await cicloAbierto(tx, ordenTrabajoId);
    const [sumas, filas] = await Promise.all([
        tx.timeEntry.groupBy({ by: ['operatorId'], where: { ordenTrabajoId, otCicloId: null, isDevolucion: false }, _sum: { horasTrabajadas: true } }),
        tx.otCicloOperador.findMany({ where: { cicloId: ciclo.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const registradas = new Map(sumas.map((s) => [s.operatorId, r2(s._sum.horasTrabajadas ?? 0)]));
    for (const operadorId of Array.from(new Set([...sumas.map((s) => s.operatorId), ...filas.map((f) => f.operadorId)]))) {
        const [fila, ...repetidas] = filas.filter((f) => f.operadorId === operadorId);
        const horas = registradas.get(operadorId) ?? 0;
        const pisar = reemplazar.has(operadorId);
        if (pisar && repetidas.length) await tx.otCicloOperador.deleteMany({ where: { id: { in: repetidas.map((f) => f.id) } } });
        if (fila && !pisar && fila.horasRegistradas === horas) continue;
        const nueva = conRegistradas(fila ?? { horas: 0, horasRegistradas: 0, motivoAjuste: null }, horas, pisar);
        if (!nueva.horas && !nueva.horasRegistradas) {
            if (fila) await tx.otCicloOperador.delete({ where: { id: fila.id } });
            continue;
        }
        const valorHoraSnapshot = fila?.valorHoraSnapshot || (await tarifaHora(operadorId, ot.clienteId, tx)).valorHora;
        const data = { ...nueva, valorHoraSnapshot, costoManoObra: r2(nueva.horas * valorHoraSnapshot) };
        if (fila) await tx.otCicloOperador.update({ where: { id: fila.id }, data });
        else await tx.otCicloOperador.create({ data: { cicloId: ciclo.id, operadorId, ...data } });
    }
    await recalcularTotalesCiclo(tx, ciclo.id);
}

export interface OrdenParaHoras { id: string; numeroOT: string; titulo: string; pendienteFirma: boolean }

/** Órdenes del proyecto en las que se pueden cargar horas. Las que esperan la firma, solo quien gestiona horas. */
export async function ordenesParaHoras(projectId: string, gestiona: boolean): Promise<OrdenParaHoras[]> {
    const ots = await prisma.ordenTrabajo.findMany({
        where: { proyectoId: projectId, estado: { in: [...ESTADOS_OT_CON_HORAS, ...(gestiona ? ['PENDIENTE_FIRMA'] : [])] } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, numeroOT: true, reporteTrabajo: true, sector: true, estado: true },
    });
    return ots.map((o) => {
        const texto = o.reporteTrabajo.replace(/\s+/g, ' ').trim();
        return {
            id: o.id,
            numeroOT: o.numeroOT,
            titulo: [texto.length > 70 ? `${texto.slice(0, 69)}…` : texto, o.sector].filter(Boolean).join(' · '),
            pendienteFirma: o.estado === 'PENDIENTE_FIRMA',
        };
    });
}

export interface EleccionOt { ordenTrabajoId: string | null; sinOrdenTrabajo: boolean }

/** Controla que la orden sea del proyecto y admita horas. */
export async function validarOrden(ordenTrabajoId: string, projectId: string | null, gestiona: boolean) {
    const ot = await prisma.ordenTrabajo.findUnique({ where: { id: ordenTrabajoId }, select: { proyectoId: true, estado: true, numeroOT: true } });
    if (!ot || ot.proyectoId !== projectId) throw new ErrorHorasOt('La orden de trabajo no es de ese proyecto');
    if (ot.estado === 'CERRADA') throw new ErrorHorasOt(`La orden ${ot.numeroOT} ya está cerrada`);
    if (ot.estado === 'PENDIENTE_FIRMA' && !gestiona) throw new ErrorHorasOt(`La orden ${ot.numeroOT} está esperando la firma del cliente. Pedile el cambio a tu supervisor`);
}

/** Con órdenes abiertas hay que decir en cuál se trabajó, o que fue sin orden. */
export async function exigirEleccion(projectId: string) {
    const abiertas = await prisma.ordenTrabajo.count({ where: { proyectoId: projectId, estado: { in: [...ESTADOS_OT_CON_HORAS] } } });
    if (abiertas) throw new ErrorHorasOt('Elegí en qué orden de trabajo se trabajó, o «Sin orden de trabajo»');
}

/** Desde cuándo tiene órdenes cada proyecto: las horas anteriores no esperan que se les elija una. */
export async function primerasOrdenes(projectIds: string[]): Promise<Map<string, string>> {
    const filas = await prisma.ordenTrabajo.groupBy({ by: ['proyectoId'], where: { proyectoId: { in: projectIds } }, _min: { createdAt: true } });
    return new Map(filas.map((f) => [f.proyectoId, f._min.createdAt!.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })]));
}

/** Horas del proyecto sin orden elegida, desde que tiene órdenes de trabajo. */
export async function horasPorResolver(projectId: string): Promise<number> {
    const desde = (await primerasOrdenes([projectId])).get(projectId);
    if (!desde) return 0;
    const { _sum } = await prisma.timeEntry.aggregate({
        where: { projectId, ordenTrabajoId: null, sinOrdenTrabajo: false, isDevolucion: false, fecha: { gte: desde } },
        _sum: { horasTrabajadas: true },
    });
    return r2(_sum.horasTrabajadas ?? 0);
}

// ── Vincular horas ya registradas ──────────────────────────────────

const RANGO_MAXIMO = 3000;

/** Horas del proyecto que ya están en la orden (sin firmar) o en ninguna. */
export async function registrosDeOrden(ot: { id: string; proyectoId: string }, desde: string, hasta: string) {
    const [filas, ciclo] = await Promise.all([
        prisma.timeEntry.findMany({
            where: {
                projectId: ot.proyectoId, fecha: { gte: desde, lte: hasta }, horasTrabajadas: { gt: 0 }, otCicloId: null,
                OR: [{ ordenTrabajoId: null }, { ordenTrabajoId: ot.id }],
            },
            orderBy: [{ fecha: 'asc' }, { horaIngreso: 'asc' }],
            take: RANGO_MAXIMO,
            select: {
                id: true, fecha: true, horaIngreso: true, horaEgreso: true, horasTrabajadas: true, isExtra: true, isDevolucion: true, ordenTrabajoId: true, sinOrdenTrabajo: true,
                operatorId: true, operator: { select: { nombreCompleto: true } },
            },
        }),
        prisma.otCiclo.findFirst({
            where: { ordenTrabajoId: ot.id, estado: { not: 'FIRMADO' } },
            orderBy: { numeroCiclo: 'desc' },
            select: { operadores: { select: { operadorId: true, horas: true, horasRegistradas: true } } },
        }),
    ]);
    const aMano: Record<string, number> = {};
    for (const o of ciclo?.operadores ?? []) if (o.horas > o.horasRegistradas) aMano[o.operadorId] = r2((aMano[o.operadorId] ?? 0) + o.horas - o.horasRegistradas);
    return {
        registros: filas.map((r) => ({
            id: r.id, fecha: r.fecha, ingreso: r.horaIngreso, egreso: r.horaEgreso, horas: r.horasTrabajadas, extra: r.isExtra, devolucion: r.isDevolucion,
            operadorId: r.operatorId, operador: r.operator.nombreCompleto, enLaOrden: r.ordenTrabajoId === ot.id, sinOrden: r.sinOrdenTrabajo,
        })),
        /** Horas que se cobran sin respaldo en el registro, por persona. */
        aMano,
        recortado: filas.length === RANGO_MAXIMO,
    };
}

export type RegistrosDeOrden = Awaited<ReturnType<typeof registrosDeOrden>>;
export type AccionRegistros = 'traer' | 'quitar' | 'sin_orden';

/** Vincula o desvincula varias horas a la vez. `reemplazar`: lo cargado a mano de esas personas pasa a ser lo registrado. */
export async function moverRegistros(ot: { id: string; proyectoId: string }, ids: string[], accion: AccionRegistros, reemplazar: boolean) {
    return prisma.$transaction(async (tx) => {
        await bloquearOts(tx, [ot.id]);
        // Solo horas de este proyecto, sin firmar y que no estén en otra orden
        const where: Prisma.TimeEntryWhereInput = {
            id: { in: ids }, projectId: ot.proyectoId, otCicloId: null,
            ...(accion === 'quitar' ? { ordenTrabajoId: ot.id } : { ordenTrabajoId: null }),
        };
        const personas = await tx.timeEntry.groupBy({ by: ['operatorId'], where: { ...where, isDevolucion: false } });
        const { count } = await tx.timeEntry.updateMany({
            where,
            data: accion === 'traer' ? { ordenTrabajoId: ot.id, sinOrdenTrabajo: false } : { ordenTrabajoId: null, sinOrdenTrabajo: accion === 'sin_orden' },
        });
        if (count !== ids.length) throw new ErrorHorasOt('Algunas horas cambiaron mientras tanto. Actualizá la lista y probá de nuevo.', 409);
        if (accion !== 'sin_orden') await sincronizarHorasOt(tx, ot.id, new Set(accion === 'traer' && reemplazar ? personas.map((p) => p.operatorId) : []));
        return count;
    }, { timeout: 20000 });
}
