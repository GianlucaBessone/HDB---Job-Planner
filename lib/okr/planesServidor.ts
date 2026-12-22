/**
 * Planes de acción de indicadores (fase 10), del lado del servidor: filas para la pestaña, alta desde un desvío,
 * avance, cierre, verificación de eficacia y aviso de vencidos. Un plan es una `Tarea` con `kpiId` (P31), así que
 * también se ve y se comenta en "Mis tareas".
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { sendPushNotification } from '@/lib/onesignal';
import { getAccesoDeUsuario } from '@/lib/permisosServer';
import { INCLUIR_RESPONSABLE, asignarResponsable, estadoKpiDesdeTarea } from '@/lib/acciones';
import { crearTareaDePlan, exigirOperadorActivo, fechaDia } from './planTarea';
import { ESTADOS_PLAN_CERRADO } from './objetivos';
import { calcularCumplimiento, formatearValor, sentidoValido, tipoValorValido, type EstadoCumplimientoKpi } from './indicadores';
import { claveDeRegistro, etiquetaCorta, frecuenciaEfectiva, periodoDe, periodoDeClave, fechaDeRegistro, type Frecuencia } from './periodos';
import { hoyEn } from './calidad';
import { ErrorBaja } from './errores';
import { eficaciaSugerida, estadoTrasAvance, prioridadValida, textoAvance, vencimientoPlan, type Eficacia, type EstadoPlan, type RegistroEvaluado } from './planes';
import { registrosVigentes } from './registrosVigentes';
import { ZONA_HORARIA_PREDETERMINADA as ZONA_KPI } from '@/lib/datos/zonaHoraria';
import type { DetallePlan, PlanFila } from './tipos';
import type { z } from 'zod';
import type { avanceEsquema, cierreEsquema, eficaciaEsquema, planEdicionEsquema, planEsquema } from './esquemas';

type Db = Prisma.TransactionClient | typeof prisma;
export interface UsuarioPlan { userId: string; nombre: string }

/** Planes de indicadores que se listan: con KPI y el KPI sin dar de baja. */
export const WHERE_PLAN_VISIBLE = { kpiId: { not: null }, kpi: { eliminadoEn: null } } satisfies Prisma.TareaWhereInput;

const SELECCION_PLAN = {
    ...INCLUIR_RESPONSABLE,
    kpi: {
        select: {
            id: true, codigoKpi: true, nombre: true, esSgi: true, sentido: true, tipoValor: true, unidadMedida: true,
            valorObjetivo: true, valorMinimoAceptable: true, valorMaximoEsperado: true, frecuenciaMedicion: true,
            estadoCumplimiento: true,
            area: { select: { id: true, nombre: true } },
            sector: { select: { id: true, nombre: true } },
        },
    },
    kpiRegistro: { select: { id: true, periodo: true, fechaMedicion: true, valorObtenido: true, estado: true } },
    comentarios: { orderBy: { createdAt: 'desc' }, take: 1, select: { mensaje: true, createdAt: true, operator: { select: { nombreCompleto: true } } } },
    _count: { select: { comentarios: true } },
} satisfies Prisma.TareaInclude;

type PlanSeleccionado = Prisma.TareaGetPayload<{ include: typeof SELECCION_PLAN }>;

const dia = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const cerrado = (estado: string) => ESTADOS_PLAN_CERRADO.includes(estado);
const cumplimientoValido = (v: string | null | undefined): EstadoCumplimientoKpi | null =>
    v === 'Cumple' || v === 'En Riesgo' || v === 'No Cumple' ? v : null;

function metaDe(k: PlanSeleccionado['kpi']) {
    return { sentido: k?.sentido, valorObjetivo: k?.valorObjetivo ?? 0, valorMinimoAceptable: k?.valorMinimoAceptable, valorMaximoEsperado: k?.valorMaximoEsperado };
}

/** Arma las filas de la pestaña (ver `PlanFila`). Las sugerencias de eficacia miran los registros vigentes. */
export async function filasDePlanes(planes: PlanSeleccionado[], opciones: { hoy?: Date; db?: Db } = {}): Promise<PlanFila[]> {
    const hoy = hoyEn(ZONA_KPI, opciones.hoy ?? new Date());
    // Registros de los indicadores con planes cerrados sin verificar (para sugerir la eficacia).
    const porVerificar = planes.filter(p => cerrado(p.estado) && p.eficacia !== 'Eficaz' && p.eficacia !== 'Ineficaz' && p.kpi);
    const vigentes = await registrosVigentes(Array.from(new Set(porVerificar.map(p => p.kpiId as string))), 14, opciones.db);

    return planes.map(p => {
        const k = p.kpi!;
        const f: Frecuencia = frecuenciaEfectiva(k.frecuenciaMedicion);
        const meta = metaDe(k);
        const evaluar = (r: { id: string; periodo: string | null; fechaMedicion: Date; valorObtenido: number }): RegistroEvaluado => {
            const clave = claveDeRegistro(f, r, ZONA_KPI);
            const periodo = periodoDeClave(f, clave);
            return { id: r.id, clave, etiqueta: periodo ? etiquetaCorta(f, periodo) : clave, valor: r.valorObtenido, estado: calcularCumplimiento(r.valorObtenido, meta).estado };
        };
        const desvio = p.kpiRegistro ? { ...evaluar(p.kpiRegistro), registroId: p.kpiRegistro.id, reemplazado: p.kpiRegistro.estado !== 'vigente' } : null;
        const esCerrado = cerrado(p.estado);
        const eficacia: Eficacia | null = !esCerrado ? null : p.eficacia === 'Eficaz' || p.eficacia === 'Ineficaz' ? p.eficacia : 'Pendiente';
        const sugerencia = eficacia === 'Pendiente'
            ? eficaciaSugerida((vigentes.get(k.id) ?? []).map(evaluar), {
                claveCierre: periodoDe(f, fechaDeRegistro(p.fechaCompletada ?? p.updatedAt, ZONA_KPI)).clave,
                claveDesvio: desvio?.clave ?? null,
            })
            : null;
        const responsable = p.involucrados[0]?.operator ?? null;
        const ultimo = p.comentarios[0];
        return {
            id: p.id,
            accion: p.descripcion ?? p.titulo,
            causa: p.causa,
            accionCorrectiva: p.accionCorrectiva,
            estado: estadoKpiDesdeTarea(p.estado) as EstadoPlan,
            prioridad: prioridadValida(p.prioridad),
            responsable: responsable ? { id: responsable.id, nombreCompleto: responsable.nombreCompleto } : null,
            creadoPor: p.creadorNombre,
            fechaCompromiso: dia(p.fechaVencimiento),
            fechaCierre: esCerrado ? dia(p.fechaCompletada) : null,
            resultado: p.evidencia,
            avance: esCerrado ? 100 : Math.max(0, Math.min(100, Math.round(p.porcentajeAvance ?? 0))),
            vencimiento: vencimientoPlan({ fechaCompromiso: dia(p.fechaVencimiento), cerrado: esCerrado, fechaCierre: dia(p.fechaCompletada) }, hoy),
            eficacia,
            sugerencia,
            kpi: {
                id: k.id,
                codigoKpi: k.codigoKpi,
                nombre: k.nombre,
                esSgi: k.esSgi,
                area: k.area,
                sector: k.sector,
                sentido: sentidoValido(k.sentido),
                tipoValor: tipoValorValido(k.tipoValor),
                unidadMedida: k.unidadMedida,
                valorObjetivo: k.valorObjetivo,
                valorMinimoAceptable: k.valorMinimoAceptable,
                valorMaximoEsperado: k.valorMaximoEsperado,
                frecuencia: f,
                estadoCumplimiento: cumplimientoValido(k.estadoCumplimiento),
            },
            desvio: desvio ? { registroId: desvio.registroId, clave: desvio.clave, etiqueta: desvio.etiqueta, valor: desvio.valor, estado: desvio.estado, reemplazado: desvio.reemplazado } : null,
            ultimoComentario: ultimo ? { mensaje: ultimo.mensaje, autor: ultimo.operator.nombreCompleto, fecha: ultimo.createdAt.toISOString() } : null,
            comentarios: p._count.comentarios,
            createdAt: p.createdAt.toISOString(),
            updatedAt: p.updatedAt.toISOString(),
        };
    });
}

export async function listarPlanes(opciones: { kpiId?: string | null; ids?: string[]; hoy?: Date } = {}): Promise<PlanFila[]> {
    const planes = await prisma.tarea.findMany({
        where: { ...WHERE_PLAN_VISIBLE, ...(opciones.kpiId ? { kpiId: opciones.kpiId } : {}), ...(opciones.ids ? { id: { in: opciones.ids } } : {}) },
        include: SELECCION_PLAN,
        orderBy: { createdAt: 'desc' },
    });
    return filasDePlanes(planes, { hoy: opciones.hoy });
}

export async function filaPlan(id: string): Promise<PlanFila | null> {
    const [fila] = await listarPlanes({ ids: [id] });
    return fila ?? null;
}

/** El plan con su historia (comentarios y avances) y sus verificaciones de eficacia. */
export async function detallePlan(id: string, usuario: { userId: string; gestiona: boolean }): Promise<DetallePlan | null> {
    const plan = await filaPlan(id);
    if (!plan) return null;
    const [historia, verificaciones] = await Promise.all([
        prisma.tareaComentario.findMany({ where: { tareaId: id }, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, mensaje: true, createdAt: true, operator: { select: { nombreCompleto: true } } } }),
        prisma.verificacionEficacia.findMany({ where: { accionMejoraId: id }, orderBy: { fechaVerificacion: 'desc' }, include: { responsableVerificacion: { select: { nombreCompleto: true } } } }),
    ]);
    return {
        plan,
        historia: historia.map(h => ({ id: h.id, mensaje: h.mensaje, autor: h.operator.nombreCompleto, fecha: h.createdAt.toISOString() })),
        verificaciones: verificaciones.map(v => ({
            id: v.id,
            fecha: v.fechaVerificacion.toISOString(),
            eficaz: v.eficaz,
            resultado: v.resultado,
            observaciones: v.observaciones,
            responsable: v.responsableVerificacion?.nombreCompleto ?? null,
        })),
        puedeAvanzar: usuario.gestiona || plan.responsable?.id === usuario.userId,
    };
}

// ── Operaciones ──────────────────────────────────────────────────────────────────────────────────────────

async function comentar(db: Db, tareaId: string, operatorId: string, mensaje: string) {
    await db.tareaComentario.create({ data: { tareaId, operatorId, mensaje: mensaje.slice(0, 4000) } });
}

/** Avisa al responsable que le asignaron un plan (si no es quien lo creó). */
async function avisarAsignacion(planId: string, responsableId: string, usuario: UsuarioPlan, kpi: { id: string; codigoKpi: string }, accion: string) {
    if (responsableId === usuario.userId) return;
    const url = `/okr-kpi?tab=planes&plan=${planId}`;
    const titulo = `Plan de acción de ${kpi.codigoKpi}`;
    const mensaje = `${usuario.nombre} te asignó: ${accion}`.slice(0, 2000);
    try {
        await prisma.activity.create({
            data: {
                type: 'PLAN_ACCION_ASIGNADO', priority: 'NORMAL', category: 'Indicadores', title: titulo, message: mensaje,
                entityType: 'tarea', entityId: planId, metadata: { url, tareaId: planId, kpiId: kpi.id },
                recipients: { create: [{ operatorId: responsableId }] },
            },
        });
        await sendPushNotification({ userIds: [responsableId], title: titulo, message: mensaje, data: { type: 'PLAN_ACCION_ASIGNADO', url } })
            .catch(e => console.error('[PLANES] no se pudo enviar el push', e));
    } catch (e) {
        console.error('[PLANES] no se pudo avisar la asignación', e);
    }
}

export async function crearPlan(d: z.output<typeof planEsquema>, usuario: UsuarioPlan, hoy = new Date()): Promise<PlanFila> {
    const kpi = await prisma.kpi.findFirst({ where: { id: d.kpiId, eliminadoEn: null }, select: { id: true, codigoKpi: true } });
    if (!kpi) throw new ErrorBaja('El indicador no existe o está dado de baja', 404);
    if (d.kpiRegistroId) {
        const r = await prisma.kpiHistorico.findFirst({ where: { id: d.kpiRegistroId, kpiId: d.kpiId }, select: { id: true } });
        if (!r) throw new ErrorBaja('El registro elegido no es de este indicador', 400);
    }
    const t = await prisma.$transaction(tx => crearTareaDePlan(tx, d, usuario, hoyEn(ZONA_KPI, hoy)));
    await avisarAsignacion(t.id, d.responsableId, usuario, kpi, t.descripcion ?? t.titulo);
    return (await filaPlan(t.id))!;
}

async function planExistente(id: string) {
    const t = await prisma.tarea.findFirst({
        where: { id, ...WHERE_PLAN_VISIBLE },
        include: { ...INCLUIR_RESPONSABLE, kpi: { select: { id: true, codigoKpi: true } } },
    });
    if (!t) throw new ErrorBaja('Plan de acción no encontrado', 404);
    return t;
}

export async function editarPlan(id: string, d: z.output<typeof planEdicionEsquema>, usuario: UsuarioPlan) {
    const t = await planExistente(id);
    const anterior = await filaPlan(id);
    const data: Prisma.TareaUncheckedUpdateInput = {};
    if (d.descripcion !== undefined) {
        data.descripcion = d.descripcion;
        data.titulo = d.descripcion.split('\n')[0].slice(0, 140);
    }
    if (d.causa !== undefined) data.causa = d.causa;
    if (d.fechaCompromiso !== undefined && d.fechaCompromiso !== dia(t.fechaVencimiento)) {
        if (d.fechaCompromiso < hoyEn(ZONA_KPI, new Date())) throw new ErrorBaja('La fecha de compromiso no puede ser anterior a hoy', 400);
        data.fechaVencimiento = fechaDia(d.fechaCompromiso);
    }
    if (d.prioridad !== undefined) data.prioridad = d.prioridad;
    const reabrir = d.reabrir === true && cerrado(t.estado);
    if (reabrir) Object.assign(data, { estado: 'en_progreso', fechaCompletada: null, eficacia: null });
    const nuevoResponsable = d.responsableId !== undefined && d.responsableId !== t.involucrados[0]?.operator.id ? d.responsableId : null;
    await prisma.$transaction(async tx => {
        if (nuevoResponsable) await exigirOperadorActivo(tx, nuevoResponsable, 'El responsable elegido no existe');
        await tx.tarea.update({ where: { id }, data });
        if (nuevoResponsable) await asignarResponsable(tx, id, nuevoResponsable);
        if (reabrir) await comentar(tx, id, usuario.userId, 'Plan reabierto.');
    });
    if (nuevoResponsable) await avisarAsignacion(id, nuevoResponsable, usuario, t.kpi!, t.descripcion ?? t.titulo);
    return { anterior, plan: (await filaPlan(id))! };
}

/** Registra el avance: porcentaje y qué se hizo (queda en la historia). Lo puede hacer el responsable. */
export async function registrarAvance(id: string, d: z.output<typeof avanceEsquema>, usuario: UsuarioPlan & { gestiona: boolean }) {
    const t = await planExistente(id);
    if (!usuario.gestiona && t.involucrados[0]?.operator.id !== usuario.userId) throw new ErrorBaja('Solo el responsable del plan o quien gestiona indicadores puede registrar el avance', 403);
    if (cerrado(t.estado)) throw new ErrorBaja('El plan está cerrado: para seguirlo, reabrilo', 409);
    const anterior = Math.round(t.porcentajeAvance ?? 0);
    await prisma.$transaction(async tx => {
        // Condicional: si otra persona registró avance recién, no se pisa su porcentaje sin verlo.
        const r = await tx.tarea.updateMany({
            where: { id, updatedAt: t.updatedAt },
            data: { porcentajeAvance: d.porcentaje, estado: estadoTrasAvance(t.estado, d.porcentaje) },
        });
        if (r.count !== 1) throw new ErrorBaja('Otra persona actualizó el plan recién. Volvé a abrirlo para ver el avance.', 409);
        await comentar(tx, id, usuario.userId, textoAvance(anterior, d.porcentaje, d.comentario));
    });
    return { anterior, plan: (await filaPlan(id))! };
}

/** Cierra el plan con su resultado. La eficacia queda pendiente hasta verificarla. */
export async function cerrarPlan(id: string, d: z.output<typeof cierreEsquema>, usuario: UsuarioPlan & { gestiona: boolean }, hoy = new Date()) {
    const t = await planExistente(id);
    if (!usuario.gestiona && t.involucrados[0]?.operator.id !== usuario.userId) throw new ErrorBaja('Solo el responsable del plan o quien gestiona indicadores puede cerrarlo', 403);
    if (cerrado(t.estado)) throw new ErrorBaja('El plan ya está cerrado', 409);
    const fechaCierre = d.fechaCierre ?? hoyEn(ZONA_KPI, hoy);
    if (fechaCierre > hoyEn(ZONA_KPI, hoy)) throw new ErrorBaja('La fecha de cierre no puede ser posterior a hoy', 400);
    await prisma.$transaction(async tx => {
        await tx.tarea.update({
            where: { id },
            // El avance registrado se conserva (si se reabre, vuelve a ese valor); cerrado se muestra como 100 %.
            data: { estado: 'cerrada', fechaCompletada: fechaDia(fechaCierre), evidencia: d.resultado, eficacia: 'Pendiente' },
        });
        await comentar(tx, id, usuario.userId, `Cerrado. Resultado: ${d.resultado}`);
    });
    return (await filaPlan(id))!;
}

/** Verifica la eficacia de un plan cerrado (queda como `VerificacionEficacia`). */
export async function verificarEficacia(id: string, d: z.output<typeof eficaciaEsquema>, usuario: UsuarioPlan, hoy = new Date()) {
    const t = await planExistente(id);
    if (!cerrado(t.estado)) throw new ErrorBaja('Primero cerrá el plan: la eficacia se verifica después', 409);
    await prisma.$transaction(async tx => {
        await tx.verificacionEficacia.create({
            data: {
                accionMejoraId: id,
                responsableVerificacionId: usuario.userId,
                fechaVerificacion: hoy,
                resultado: d.resultado,
                observaciones: d.observaciones ?? null,
                eficaz: d.eficaz,
            },
        });
        await tx.tarea.update({ where: { id }, data: { eficacia: d.eficaz ? 'Eficaz' : 'Ineficaz' } });
        await comentar(tx, id, usuario.userId, `Eficacia verificada: ${d.eficaz ? 'eficaz' : 'no eficaz'}. ${d.resultado}`);
    });
    return (await filaPlan(id))!;
}

// ── Aviso de vencidos (cron de recordatorios) ────────────────────────────────────────────────────────────

/**
 * Avisa una sola vez a cada responsable por cada plan abierto que venció (el día después del compromiso). Lo llama
 * el cron de recordatorios; el aviso ya enviado se reconoce por su `Activity`.
 */
export async function avisarPlanesVencidos(hoy = new Date()): Promise<{ vencidos: number; avisados: number }> {
    const hoyLocal = hoyEn(ZONA_KPI, hoy);
    const vencidos = await prisma.tarea.findMany({
        where: { ...WHERE_PLAN_VISIBLE, estado: { notIn: ESTADOS_PLAN_CERRADO }, fechaVencimiento: { lt: fechaDia(hoyLocal) } },
        include: { ...INCLUIR_RESPONSABLE, kpi: { select: { id: true, codigoKpi: true, nombre: true } } },
        take: 500,
    });
    if (vencidos.length === 0) return { vencidos: 0, avisados: 0 };
    const yaAvisados = new Set(
        (await prisma.activity.findMany({ where: { type: 'PLAN_ACCION_VENCIDO', entityId: { in: vencidos.map(v => v.id) } }, select: { entityId: true } }))
            .map(a => a.entityId)
    );
    let avisados = 0;
    for (const t of vencidos) {
        const responsable = t.involucrados[0]?.operator;
        if (yaAvisados.has(t.id) || !responsable) continue;
        try {
            const acceso = await getAccesoDeUsuario(responsable.id);
            if (!acceso.activo) continue;
            const url = `/okr-kpi?tab=planes&plan=${t.id}`;
            const titulo = `Venció un plan de acción de ${t.kpi?.codigoKpi ?? 'un indicador'}`;
            const mensaje = `${t.descripcion ?? t.titulo} (compromiso ${dia(t.fechaVencimiento)?.split('-').reverse().join('/')}). Registrá el avance o cerralo.`.slice(0, 2000);
            await prisma.activity.create({
                data: {
                    type: 'PLAN_ACCION_VENCIDO', priority: 'HIGH', category: 'Indicadores', title: titulo, message: mensaje,
                    entityType: 'tarea', entityId: t.id, metadata: { url, tareaId: t.id, kpiId: t.kpiId },
                    recipients: { create: [{ operatorId: responsable.id }] },
                },
            });
            await sendPushNotification({ userIds: [responsable.id], title: titulo, message: mensaje, data: { type: 'PLAN_ACCION_VENCIDO', url } })
                .catch(e => console.error('[PLANES] no se pudo enviar el push', e));
            avisados++;
        } catch (e) {
            console.error('[PLANES] no se pudo avisar el vencimiento de', t.id, e);
        }
    }
    return { vencidos: vencidos.length, avisados };
}

/** Texto del desvío para mostrar ("noviembre 2026: 7 reclamos (objetivo ≤ 5)"). */
export function textoDesvio(p: PlanFila): string | null {
    if (!p.desvio) return null;
    return `${p.desvio.etiqueta}: ${formatearValor(p.desvio.valor, p.kpi)}`;
}
