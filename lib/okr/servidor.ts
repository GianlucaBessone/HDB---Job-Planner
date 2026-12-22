/**
 * Objetivos (OKR) en el servidor: listado liviano con avance y motivos de atención, validación de área y sector,
 * y baja lógica y restauración de objetivos e indicadores. Las reglas puras están en `objetivos.ts` y `periodos.ts`.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatoISO, partesLocales, ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import { calcularAvanceOkr, ESTADOS_PLAN_CERRADO, motivosAtencion, type TipoOkr } from './objetivos';
import { registroPendiente } from './periodos';
import type { ImpactoBaja, KpiDeOkr, OkrFila } from './tipos';

export const ZONA_OKR = ZONA_HORARIA_PREDETERMINADA;

const persona = { select: { id: true, nombreCompleto: true } } as const;
const referencia = { select: { id: true, nombre: true } } as const;
const planAbierto = { estado: { notIn: ESTADOS_PLAN_CERRADO } } satisfies Prisma.TareaWhereInput;

const seleccionOkr = {
    id: true,
    codigoOkr: true,
    nombre: true,
    descripcion: true,
    tipo: true,
    estado: true,
    fechaInicio: true,
    fechaFin: true,
    frecuenciaRevision: true,
    metaGlobal: true,
    observaciones: true,
    eliminadoEn: true,
    eliminadoPorId: true,
    motivoEliminacion: true,
    area: referencia,
    sector: referencia,
    responsable: persona,
} satisfies Prisma.OkrSelect;

/** Lo que se guarda en la auditoría de un objetivo (sin relaciones). */
export const CAMPOS_AUDITORIA_OKR = {
    id: true, codigoOkr: true, nombre: true, descripcion: true, tipo: true, estado: true, areaId: true, sectorId: true,
    areaResponsable: true, responsableId: true, fechaInicio: true, fechaFin: true, frecuenciaRevision: true,
    metaGlobal: true, observaciones: true, porcentajeAvance: true, estadoCumplimiento: true,
    eliminadoEn: true, eliminadoPorId: true, motivoEliminacion: true,
} satisfies Prisma.OkrSelect;

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const fechaISO = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Objetivos con sus indicadores, avance (solo con KPI con datos), pendientes de registro y planes.
 * `eliminados`: solo los dados de baja (con sus indicadores dados de baja junto con ellos).
 */
export async function listarOkrs(opciones: { eliminados?: boolean; hoy?: Date } = {}): Promise<OkrFila[]> {
    const hoy = opciones.hoy ?? new Date();
    const hoyLocal = formatoISO(partesLocales(hoy, ZONA_OKR));
    const okrs = await prisma.okr.findMany({
        where: { eliminadoEn: opciones.eliminados ? { not: null } : null },
        select: {
            ...seleccionOkr,
            kpis: {
                where: opciones.eliminados ? undefined : { eliminadoEn: null },
                select: {
                    id: true,
                    codigoKpi: true,
                    nombre: true,
                    estado: true,
                    estadoCumplimiento: true,
                    ultimoValor: true,
                    valorObjetivo: true,
                    valorMaximoEsperado: true,
                    unidadMedida: true,
                    tipoRegistro: true,
                    frecuenciaMedicion: true,
                    fechaCreacion: true,
                    eliminadoEn: true,
                    responsableCarga: persona,
                    historico: { orderBy: { fechaMedicion: 'desc' }, take: 1, select: { fechaMedicion: true } },
                    planesAccion: { where: planAbierto, select: { fechaVencimiento: true } },
                    _count: { select: { historico: true } },
                },
                orderBy: { codigoKpi: 'asc' },
            },
        },
        orderBy: { codigoOkr: 'asc' },
    });

    const eliminadores = opciones.eliminados ? await nombresDe(okrs.map(o => o.eliminadoPorId)) : new Map<string, string>();

    return okrs.map(o => {
        const inicioVigencia = o.fechaInicio;
        const kpis: KpiDeOkr[] = o.kpis
            // Dados de baja: solo los que se dieron de baja junto con el objetivo.
            .filter(k => !opciones.eliminados || (k.eliminadoEn && o.eliminadoEn && k.eliminadoEn.getTime() === o.eliminadoEn.getTime()))
            .map(k => {
                const ultimo = k.historico[0]?.fechaMedicion ?? null;
                // Desde cuándo se mide: el alta del KPI, o antes si tiene registros anteriores (carga retroactiva); nunca
                // antes del inicio de la vigencia del objetivo.
                const desdeKpi = ultimo && ultimo < k.fechaCreacion ? ultimo : k.fechaCreacion;
                const desde = inicioVigencia && inicioVigencia > desdeKpi ? inicioVigencia : desdeKpi;
                const vencidos = k.planesAccion.filter(p => p.fechaVencimiento && p.fechaVencimiento < hoy).length;
                return {
                    id: k.id,
                    codigoKpi: k.codigoKpi,
                    nombre: k.nombre,
                    estado: k.estado,
                    estadoCumplimiento: k.estadoCumplimiento,
                    ultimoValor: k.ultimoValor,
                    valorObjetivo: k.valorObjetivo,
                    unidadMedida: k.unidadMedida,
                    tipoRegistro: k.tipoRegistro,
                    frecuenciaMedicion: k.frecuenciaMedicion,
                    responsableCarga: k.responsableCarga,
                    ultimoRegistro: iso(ultimo),
                    pendiente: k.estado === 'Activo' && o.estado === 'Activo'
                        ? registroPendiente({ frecuencia: k.frecuenciaMedicion, ultimoRegistro: ultimo, desde, hoy, zona: ZONA_OKR })
                        : null,
                    registros: k._count.historico,
                    planesAbiertos: k.planesAccion.length,
                    planesVencidos: vencidos,
                    eliminadoEn: iso(k.eliminadoEn),
                };
            });
        const avance = calcularAvanceOkr(o.kpis.filter(k => kpis.some(x => x.id === k.id)));
        const planesVencidos = kpis.reduce((n, k) => n + k.planesVencidos, 0);
        return {
            id: o.id,
            codigoOkr: o.codigoOkr,
            nombre: o.nombre,
            descripcion: o.descripcion,
            tipo: o.tipo as TipoOkr,
            estado: o.estado,
            area: o.area,
            sector: o.sector,
            responsable: o.responsable,
            fechaInicio: fechaISO(o.fechaInicio),
            fechaFin: fechaISO(o.fechaFin),
            frecuenciaRevision: o.frecuenciaRevision,
            metaGlobal: o.metaGlobal,
            observaciones: o.observaciones,
            porcentajeAvance: avance.porcentajeAvance,
            estadoCumplimiento: avance.estadoCumplimiento,
            conDatos: avance.conDatos,
            totalKpis: avance.total,
            kpis,
            planesAbiertos: kpis.reduce((n, k) => n + k.planesAbiertos, 0),
            planesVencidos,
            motivos: opciones.eliminados ? [] : motivosAtencion({ estado: o.estado, estadoCumplimiento: avance.estadoCumplimiento, kpis, planesVencidos, fechaFin: fechaISO(o.fechaFin), hoy: hoyLocal }),
            eliminadoEn: iso(o.eliminadoEn),
            eliminadoPor: o.eliminadoPorId ? eliminadores.get(o.eliminadoPorId) ?? null : null,
            motivoEliminacion: o.motivoEliminacion,
        };
    });
}

async function nombresDe(ids: (string | null)[]): Promise<Map<string, string>> {
    const unicos = Array.from(new Set(ids.filter((x): x is string => !!x)));
    if (unicos.length === 0) return new Map();
    const ops = await prisma.operator.findMany({ where: { id: { in: unicos } }, select: { id: true, nombreCompleto: true } });
    return new Map(ops.map(o => [o.id, o.nombreCompleto]));
}

/**
 * Comprueba área y sector: el área existe, es un área (sin padre) y está activa; el sector es de esa área.
 * Un área o sector desactivado se acepta solo si el objetivo ya lo tenía. Devuelve el nombre del área (para
 * `areaResponsable`) o, en `error`, el motivo para rechazarlo.
 */
export async function validarAreaSector(
    areaId: string | null,
    sectorId: string | null,
    actuales: { areaId: string | null; sectorId: string | null } = { areaId: null, sectorId: null }
): Promise<{ error: string | null; nombreArea: string | null }> {
    const error = (mensaje: string) => ({ error: mensaje, nombreArea: null });
    if (!areaId) return sectorId ? error('Para elegir un sector, elegí primero el área') : { error: null, nombreArea: null };
    const ids = sectorId ? [areaId, sectorId] : [areaId];
    const filas = await prisma.areaOrganizacional.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true, padreId: true, activa: true } });
    const area = filas.find(f => f.id === areaId);
    if (!area || area.padreId) return error('El área elegida no existe');
    if (!area.activa && actuales.areaId !== areaId) return error(`El área "${area.nombre}" está desactivada`);
    if (sectorId) {
        const sector = filas.find(f => f.id === sectorId);
        if (!sector || sector.padreId !== areaId) return error('El sector elegido no es de esa área');
        if (!sector.activa && actuales.sectorId !== sectorId) return error(`El sector "${sector.nombre}" está desactivado`);
    }
    return { error: null, nombreArea: area.nombre };
}

// ── Baja lógica ────────────────────────────────────────────────────────

type Tx = Prisma.TransactionClient;

async function planesDe(db: Tx | typeof prisma, kpiIds: string[]) {
    if (kpiIds.length === 0) return { abiertos: [] as ImpactoBaja['planesAbiertos'], cerrados: 0 };
    const planes = await db.tarea.findMany({
        where: { kpiId: { in: kpiIds } },
        select: { id: true, titulo: true, estado: true, kpi: { select: { codigoKpi: true } } },
        orderBy: { createdAt: 'asc' },
    });
    const cerrado = (e: string) => ESTADOS_PLAN_CERRADO.includes(e);
    return {
        abiertos: planes.filter(p => !cerrado(p.estado)).map(p => ({ id: p.id, titulo: p.titulo, kpi: p.kpi?.codigoKpi ?? '' })),
        cerrados: planes.filter(p => cerrado(p.estado)).length,
    };
}

/** Qué afecta dar de baja un objetivo: sus indicadores, registros y planes. null si no existe o ya está dado de baja. */
export async function impactoOkr(id: string, db: Tx | typeof prisma = prisma): Promise<ImpactoBaja | null> {
    const okr = await db.okr.findFirst({
        where: { id, eliminadoEn: null },
        select: {
            codigoOkr: true,
            nombre: true,
            kpis: { where: { eliminadoEn: null }, select: { id: true, codigoKpi: true, nombre: true, _count: { select: { historico: true } } }, orderBy: { codigoKpi: 'asc' } },
        },
    });
    if (!okr) return null;
    const planes = await planesDe(db, okr.kpis.map(k => k.id));
    return {
        codigo: okr.codigoOkr,
        nombre: okr.nombre,
        registros: okr.kpis.reduce((n, k) => n + k._count.historico, 0),
        planesAbiertos: planes.abiertos,
        planesCerrados: planes.cerrados,
        kpis: okr.kpis.map(k => ({ id: k.id, codigoKpi: k.codigoKpi, nombre: k.nombre, registros: k._count.historico })),
    };
}

/** Qué afecta dar de baja un indicador. null si no existe o ya está dado de baja. */
export async function impactoKpi(id: string, db: Tx | typeof prisma = prisma): Promise<ImpactoBaja | null> {
    const kpi = await db.kpi.findFirst({
        where: { id, eliminadoEn: null },
        select: { codigoKpi: true, nombre: true, _count: { select: { historico: true } } },
    });
    if (!kpi) return null;
    const planes = await planesDe(db, [id]);
    return { codigo: kpi.codigoKpi, nombre: kpi.nombre, registros: kpi._count.historico, planesAbiertos: planes.abiertos, planesCerrados: planes.cerrados };
}

export class ErrorBaja extends Error {
    estado: number;
    datos: Record<string, unknown>;
    constructor(mensaje: string, estado: number, datos: Record<string, unknown> = {}) {
        super(mensaje);
        this.estado = estado;
        this.datos = datos;
    }
}

const codigoCoincide = (escrito: string | undefined, codigo: string) => (escrito ?? '').trim().toLowerCase() === codigo.toLowerCase();

const listaPlanes = (planes: ImpactoBaja['planesAbiertos']) =>
    planes.slice(0, 3).map(p => `${p.kpi}: "${p.titulo}"`).join(', ') + (planes.length > 3 ? ` y ${planes.length - 3} más` : '');

/**
 * Da de baja un objetivo (y, si se pide, sus indicadores) en una transacción. Reglas:
 * - con indicadores sin dar de baja hay que pedir `incluirKpis`;
 * - ningún indicador puede tener planes de acción abiertos;
 * - con registros históricos hay que escribir el código.
 */
export async function bajaOkr(id: string, datos: { motivo: string; codigo?: string; incluirKpis?: boolean }, usuarioId: string) {
    return prisma.$transaction(async tx => {
        const impacto = await impactoOkr(id, tx);
        if (!impacto) throw new ErrorBaja('Objetivo no encontrado', 404);
        const kpis = impacto.kpis ?? [];
        if (kpis.length > 0 && !datos.incluirKpis) {
            throw new ErrorBaja(`El objetivo tiene ${kpis.length === 1 ? 'un indicador' : `${kpis.length} indicadores`}: elegí darlos de baja junto con él.`, 409, { kpis });
        }
        if (impacto.planesAbiertos.length > 0) {
            throw new ErrorBaja(`Hay planes de acción abiertos (${listaPlanes(impacto.planesAbiertos)}): cerralos o cancelalos antes.`, 409, { planesAbiertos: impacto.planesAbiertos });
        }
        if (impacto.registros > 0 && !codigoCoincide(datos.codigo, impacto.codigo)) {
            throw new ErrorBaja(`Escribí el código ${impacto.codigo} para confirmar.`, 400);
        }
        const ahora = new Date();
        const okr = await tx.okr.update({
            where: { id },
            data: { eliminadoEn: ahora, eliminadoPorId: usuarioId, motivoEliminacion: datos.motivo, usuarioModificacionId: usuarioId },
            select: CAMPOS_AUDITORIA_OKR,
        });
        if (kpis.length > 0) {
            // La misma hora que el objetivo: así se restauran juntos.
            await tx.kpi.updateMany({
                where: { id: { in: kpis.map(k => k.id) }, eliminadoEn: null },
                data: { eliminadoEn: ahora, eliminadoPorId: usuarioId, motivoEliminacion: `Con el objetivo ${impacto.codigo}: ${datos.motivo}` },
            });
        }
        return { okr, impacto };
    });
}

/** Da de baja un indicador: sin planes abiertos, y con el código escrito si tiene registros. Recalcula su objetivo. */
export async function bajaKpi(id: string, datos: { motivo: string; codigo?: string }, usuarioId: string) {
    return prisma.$transaction(async tx => {
        const impacto = await impactoKpi(id, tx);
        if (!impacto) throw new ErrorBaja('Indicador no encontrado', 404);
        if (impacto.planesAbiertos.length > 0) {
            throw new ErrorBaja(`Tiene planes de acción abiertos (${listaPlanes(impacto.planesAbiertos)}): cerralos o cancelalos antes.`, 409, { planesAbiertos: impacto.planesAbiertos });
        }
        if (impacto.registros > 0 && !codigoCoincide(datos.codigo, impacto.codigo)) {
            throw new ErrorBaja(`Escribí el código ${impacto.codigo} para confirmar.`, 400);
        }
        const kpi = await tx.kpi.update({
            where: { id },
            data: { eliminadoEn: new Date(), eliminadoPorId: usuarioId, motivoEliminacion: datos.motivo, usuarioModificacionId: usuarioId },
            select: { id: true, codigoKpi: true, nombre: true, okrId: true, estado: true, eliminadoEn: true, motivoEliminacion: true },
        });
        return { kpi, impacto };
    });
}

/** Restaura un objetivo y los indicadores que se dieron de baja junto con él. */
export async function restaurarOkr(id: string, usuarioId: string) {
    return prisma.$transaction(async tx => {
        const okr = await tx.okr.findFirst({ where: { id, eliminadoEn: { not: null } }, select: { id: true, codigoOkr: true, eliminadoEn: true } });
        if (!okr) throw new ErrorBaja('Objetivo no encontrado entre los dados de baja', 404);
        const kpis = await tx.kpi.updateMany({
            where: { okrId: id, eliminadoEn: okr.eliminadoEn },
            data: { eliminadoEn: null, eliminadoPorId: null, motivoEliminacion: null },
        });
        const restaurado = await tx.okr.update({
            where: { id },
            data: { eliminadoEn: null, eliminadoPorId: null, motivoEliminacion: null, usuarioModificacionId: usuarioId },
            select: CAMPOS_AUDITORIA_OKR,
        });
        return { okr: restaurado, kpisRestaurados: kpis.count };
    });
}

/** Restaura un indicador dado de baja por su cuenta. Si su objetivo está dado de baja, hay que restaurarlo primero. */
export async function restaurarKpi(id: string, usuarioId: string) {
    return prisma.$transaction(async tx => {
        const kpi = await tx.kpi.findFirst({ where: { id, eliminadoEn: { not: null } }, select: { id: true, okrId: true, okr: { select: { codigoOkr: true, eliminadoEn: true } } } });
        if (!kpi) throw new ErrorBaja('Indicador no encontrado entre los dados de baja', 404);
        if (kpi.okr.eliminadoEn) throw new ErrorBaja(`Su objetivo ${kpi.okr.codigoOkr} está dado de baja: restauralo primero.`, 409);
        const restaurado = await tx.kpi.update({
            where: { id },
            data: { eliminadoEn: null, eliminadoPorId: null, motivoEliminacion: null, usuarioModificacionId: usuarioId },
            select: { id: true, codigoKpi: true, nombre: true, okrId: true, estado: true },
        });
        return { kpi: restaurado };
    });
}

/** Respuesta de un ErrorBaja (o 500). */
export function respuestaDeError(e: unknown): { cuerpo: Record<string, unknown>; estado: number } | null {
    if (e instanceof ErrorBaja) return { cuerpo: { error: e.message, ...e.datos }, estado: e.estado };
    return null;
}

/** Indicadores dados de baja por su cuenta (con su objetivo activo), para restaurarlos. */
export async function listarKpisEliminados() {
    const kpis = await prisma.kpi.findMany({
        where: { eliminadoEn: { not: null }, okr: { eliminadoEn: null } },
        select: {
            id: true, codigoKpi: true, nombre: true, eliminadoEn: true, eliminadoPorId: true, motivoEliminacion: true,
            okr: { select: { id: true, codigoOkr: true, nombre: true } },
            _count: { select: { historico: true } },
        },
        orderBy: { eliminadoEn: 'desc' },
    });
    const nombres = await nombresDe(kpis.map(k => k.eliminadoPorId));
    return kpis.map(k => ({
        id: k.id,
        codigoKpi: k.codigoKpi,
        nombre: k.nombre,
        okr: k.okr,
        registros: k._count.historico,
        eliminadoEn: iso(k.eliminadoEn),
        eliminadoPor: k.eliminadoPorId ? nombres.get(k.eliminadoPorId) ?? null : null,
        motivoEliminacion: k.motivoEliminacion,
    }));
}

export type KpiEliminado = Awaited<ReturnType<typeof listarKpisEliminados>>[number];
