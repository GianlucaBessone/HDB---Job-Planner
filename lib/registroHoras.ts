import type { TimeEntry } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { calculateHours } from '@/lib/timeUtils';
import { bloquearOts, ErrorHorasOt, exigirEleccion, sincronizarHorasOt, validarOrden, type EleccionOt } from '@/lib/ot/horasServer';

/**
 * Crear, editar y borrar un registro de horas, con el ajuste de las horas consumidas del proyecto, las horas de la orden
 * de trabajo y la auditoría. Lo usan la API de registros (`/api/time-entries`) y la aprobación de una solicitud de
 * corrección (`lib/solicitudes.ts`), así los dos caminos hacen exactamente lo mismo. Los permisos se controlan antes de
 * llamar.
 */

export class ErrorRegistro extends Error {
    constructor(mensaje: string, public status = 400) {
        super(mensaje);
    }
}

interface Usuario {
    id: string;
    nombre: string;
}

/** Campos ausentes conservan el valor guardado; null lo borra donde el campo lo admite. */
export interface CambiosRegistro {
    fecha?: string;
    projectId?: string | null;
    proyectoTareaId?: string | null;
    ordenTrabajoId?: string | null;
    sinOrdenTrabajo?: boolean;
    causaRegistro?: string | null;
    horaIngreso?: string | null;
    horaEgreso?: string | null;
    estadoConfirmado?: boolean;
    isExtra?: boolean;
    isDevolucion?: boolean;
    descripcionDevolucion?: string | null;
}

/** Impacto en `Project.horasConsumidas`: horas redondeadas hacia arriba, extras doble, devoluciones no cuentan. */
const impacto = (horas: number, extra: boolean, devolucion: boolean) => (devolucion || horas <= 0 ? 0 : extra ? Math.ceil(horas) * 2 : Math.ceil(horas));

/** La tarea tiene que ser del proyecto del registro (horas reales por tarea). */
export async function tareaDelProyecto(proyectoTareaId: string | null | undefined, projectId: string | null): Promise<string | null> {
    if (!proyectoTareaId) return null;
    if (!projectId) throw new ErrorRegistro('Una tarea solo se indica en un registro de proyecto.');
    const t = await prisma.proyectoTarea.findFirst({ where: { id: proyectoTareaId, projectId }, select: { id: true } });
    if (!t) throw new ErrorRegistro('La tarea no es de ese proyecto.');
    return t.id;
}

/** Los errores de la orden de trabajo salen como errores del registro: quien llama maneja uno solo. */
async function conErroresDeOt<T>(f: () => Promise<T>): Promise<T> {
    try {
        return await f();
    } catch (e) {
        throw e instanceof ErrorHorasOt ? new ErrorRegistro(e.message, e.status) : e;
    }
}

export interface NuevoRegistro {
    operatorId: string;
    fecha: string;
    projectId: string | null;
    proyectoTareaId?: string | null;
    ordenTrabajoId?: string | null;
    sinOrdenTrabajo?: boolean;
    causaRegistro: string | null;
    horaIngreso?: string | null;
    horaEgreso?: string | null;
    isExtra: boolean;
    isDevolucion: boolean;
    descripcionDevolucion?: string | null;
}

/**
 * Crea el registro. Una hora trabajada no se pierde por la orden de trabajo: si la elegida ya no admite horas (se firmó
 * mientras el registro esperaba conexión) o la pantalla es de una versión anterior, se guarda sin orden y queda para
 * elegirla después.
 */
export async function crearRegistro(d: NuevoRegistro, gestiona: boolean, usuario: Usuario) {
    const proyectoTareaId = await tareaDelProyecto(d.proyectoTareaId, d.projectId);
    let orden: EleccionOt = { ordenTrabajoId: null, sinOrdenTrabajo: false };
    let aviso: string | null = null;
    if (d.projectId && d.ordenTrabajoId) {
        try {
            await validarOrden(d.ordenTrabajoId, d.projectId, gestiona);
            orden = { ordenTrabajoId: d.ordenTrabajoId, sinOrdenTrabajo: false };
        } catch (e) {
            if (!(e instanceof ErrorHorasOt)) throw e;
            aviso = `Las horas se guardaron sin orden de trabajo. ${e.message}.`;
        }
    } else if (d.projectId && d.sinOrdenTrabajo) orden.sinOrdenTrabajo = true;
    else if (d.projectId && d.ordenTrabajoId === null && d.sinOrdenTrabajo === false) await conErroresDeOt(() => exigirEleccion(d.projectId!));

    const horasTrabajadas = d.horaIngreso && d.horaEgreso ? calculateHours(d.horaIngreso, d.horaEgreso) : 0;
    // Una devolución nunca es extra
    const isExtra = d.isDevolucion ? false : d.isExtra;
    const crear = (o: EleccionOt) => prisma.$transaction(async (tx) => {
        if (o.ordenTrabajoId) await bloquearOts(tx, [o.ordenTrabajoId]);
        const entry = await tx.timeEntry.create({
            data: {
                operatorId: d.operatorId,
                projectId: d.projectId,
                proyectoTareaId,
                ...o,
                causaRegistro: d.causaRegistro,
                fecha: d.fecha,
                horaIngreso: d.horaIngreso,
                horaEgreso: d.horaEgreso,
                horasTrabajadas,
                isExtra,
                isDevolucion: d.isDevolucion,
                descripcionDevolucion: d.isDevolucion ? d.descripcionDevolucion?.trim() || null : null,
            },
        });
        const consumo = impacto(horasTrabajadas, isExtra, d.isDevolucion);
        if (d.projectId && consumo) await tx.project.update({ where: { id: d.projectId }, data: { horasConsumidas: { increment: consumo } } });
        if (o.ordenTrabajoId) await sincronizarHorasOt(tx, o.ordenTrabajoId);
        return entry;
    });
    let entry: TimeEntry;
    try {
        entry = await crear(orden);
    } catch (e) {
        // La firmaron justo ahora
        if (!(e instanceof ErrorHorasOt)) throw e;
        aviso = `Las horas se guardaron sin orden de trabajo. ${e.message}.`;
        entry = await crear({ ordenTrabajoId: null, sinOrdenTrabajo: false });
    }
    await logAudit({ userId: usuario.id, userName: usuario.nombre, action: 'CREATE', entity: 'TIME_ENTRY', entityId: entry.id, newValue: entry, metadata: aviso ? { ordenPedida: d.ordenTrabajoId } : undefined });
    return { entry, aviso };
}

/** `gestiona`: quien cambia el registro gestiona horas (corregir lo que espera la firma o ya se firmó). */
export async function actualizarRegistro(existing: TimeEntry, c: CambiosRegistro, usuario: Usuario, gestiona: boolean) {
    if (c.isDevolucion && !(c.descripcionDevolucion ?? existing.descripcionDevolucion)?.trim()) {
        throw new ErrorRegistro('Para tipo DEVOLUCIÓN debe ingresar una descripción obligatoria.');
    }
    const oldProjectId = existing.projectId;
    // Con causa, el registro deja de ser de proyecto
    const newCausa = c.causaRegistro !== undefined ? c.causaRegistro : existing.causaRegistro;
    const newProjectId = (newCausa ? null : c.projectId !== undefined ? c.projectId : oldProjectId) || null;
    const mismoProyecto = newProjectId === oldProjectId;
    // La tarea: la enviada o la que tenía, mientras siga siendo del proyecto (si cambia el proyecto, se borra)
    const tareaPedida = c.proyectoTareaId !== undefined ? c.proyectoTareaId : mismoProyecto ? existing.proyectoTareaId : null;
    const newTareaId = await tareaDelProyecto(tareaPedida, newProjectId);

    const newHoraIngreso = c.horaIngreso !== undefined ? c.horaIngreso : existing.horaIngreso;
    const newHoraEgreso = c.horaEgreso !== undefined ? c.horaEgreso : existing.horaEgreso;
    const horasTrabajadas = newHoraIngreso && newHoraEgreso ? calculateHours(newHoraIngreso, newHoraEgreso) : existing.horasTrabajadas;
    const newIsDevolucion = c.isDevolucion !== undefined ? c.isDevolucion : existing.isDevolucion;
    // Una devolución nunca es extra
    const newIsExtra = newIsDevolucion ? false : c.isExtra !== undefined ? c.isExtra : existing.isExtra;

    // La orden: igual que la tarea, se conserva mientras siga en el mismo proyecto
    const ordenTrabajoId = newProjectId ? (c.ordenTrabajoId !== undefined ? c.ordenTrabajoId || null : c.sinOrdenTrabajo ? null : mismoProyecto ? existing.ordenTrabajoId : null) : null;
    const sinOrdenTrabajo = Boolean(newProjectId && !ordenTrabajoId && (c.sinOrdenTrabajo ?? (mismoProyecto && c.ordenTrabajoId === undefined && existing.sinOrdenTrabajo)));
    const cambiaOrden = ordenTrabajoId !== existing.ordenTrabajoId;
    const cambianHoras = horasTrabajadas !== existing.horasTrabajadas || newIsDevolucion !== existing.isDevolucion;

    if (existing.otCicloId) {
        if (!mismoProyecto || cambiaOrden) throw new ErrorRegistro('Estas horas ya están en una orden de trabajo firmada por el cliente: no se pueden pasar a otro proyecto u orden.');
        if ((cambianHoras || newIsExtra !== existing.isExtra) && !gestiona) throw new ErrorRegistro('Estas horas ya están en una orden de trabajo firmada por el cliente. Pedile la corrección a tu supervisor.', 403);
    } else {
        await conErroresDeOt(async () => {
            if (cambiaOrden && ordenTrabajoId) await validarOrden(ordenTrabajoId, newProjectId, gestiona);
            if (existing.ordenTrabajoId && (cambiaOrden || cambianHoras)) await validarOrden(existing.ordenTrabajoId, oldProjectId, gestiona);
            if (newProjectId && !ordenTrabajoId && c.ordenTrabajoId === null && c.sinOrdenTrabajo === false) await exigirEleccion(newProjectId);
        });
    }

    const antes = impacto(existing.horasTrabajadas, existing.isExtra, existing.isDevolucion);
    const despues = impacto(horasTrabajadas, newIsExtra, newIsDevolucion);

    const updated = await conErroresDeOt(() => prisma.$transaction(async (tx) => {
        const ordenes = !existing.otCicloId && (cambiaOrden || cambianHoras) ? [existing.ordenTrabajoId, ordenTrabajoId].filter((x): x is string => Boolean(x)) : [];
        await bloquearOts(tx, ordenes);
        // Si el cliente la firmó mientras tanto, no coincide ninguna fila
        const { count } = await tx.timeEntry.updateMany({
            where: { id: existing.id, otCicloId: existing.otCicloId },
            data: {
                projectId: newProjectId,
                proyectoTareaId: newTareaId,
                ordenTrabajoId,
                sinOrdenTrabajo,
                causaRegistro: newCausa || null,
                fecha: c.fecha !== undefined ? c.fecha : existing.fecha,
                horaIngreso: newHoraIngreso,
                horaEgreso: newHoraEgreso,
                horasTrabajadas,
                isExtra: newIsExtra,
                isDevolucion: newIsDevolucion,
                descripcionDevolucion: newIsDevolucion
                    ? ((c.descripcionDevolucion !== undefined ? c.descripcionDevolucion?.trim() : existing.descripcionDevolucion) || null)
                    : null,
                estadoConfirmado: c.estadoConfirmado !== undefined ? c.estadoConfirmado : existing.estadoConfirmado,
                // Solo cambia quién confirmó cuando se confirma o desconfirma; editar no lo borra
                confirmadoPorSupervisor: c.estadoConfirmado === undefined ? existing.confirmadoPorSupervisor : c.estadoConfirmado ? usuario.id : null,
            },
        });
        if (!count) throw new ErrorRegistro('El registro cambió mientras lo editabas. Actualizá la pantalla y probá de nuevo.', 409);

        // Horas consumidas del proyecto
        if (oldProjectId && mismoProyecto) {
            if (despues !== antes) await tx.project.update({ where: { id: oldProjectId }, data: { horasConsumidas: { increment: despues - antes } } });
        } else {
            if (oldProjectId && antes) await tx.project.update({ where: { id: oldProjectId }, data: { horasConsumidas: { decrement: antes } } });
            if (newProjectId && despues) await tx.project.update({ where: { id: newProjectId }, data: { horasConsumidas: { increment: despues } } });
        }
        for (const id of Array.from(new Set(ordenes)).sort()) await sincronizarHorasOt(tx, id);
        return tx.timeEntry.findUniqueOrThrow({ where: { id: existing.id } });
    }));

    await logAudit({ userId: usuario.id, userName: usuario.nombre, action: 'UPDATE', entity: 'TIME_ENTRY', entityId: existing.id, oldValue: existing, newValue: updated });
    return updated;
}

export async function eliminarRegistro(existing: TimeEntry, usuario: Usuario, gestiona: boolean) {
    if (existing.otCicloId) throw new ErrorRegistro('Estas horas ya están en una orden de trabajo firmada por el cliente: no se pueden eliminar.');
    await conErroresDeOt(async () => {
        if (existing.ordenTrabajoId) await validarOrden(existing.ordenTrabajoId, existing.projectId, gestiona);
        await prisma.$transaction(async (tx) => {
            if (existing.ordenTrabajoId) await bloquearOts(tx, [existing.ordenTrabajoId]);
            const { count } = await tx.timeEntry.deleteMany({ where: { id: existing.id, otCicloId: null } });
            if (!count) throw new ErrorRegistro('El registro cambió mientras tanto. Actualizá la pantalla.', 409);
            const antes = impacto(existing.horasTrabajadas, existing.isExtra, existing.isDevolucion);
            if (existing.projectId && antes) await tx.project.update({ where: { id: existing.projectId }, data: { horasConsumidas: { decrement: antes } } });
            if (existing.ordenTrabajoId) await sincronizarHorasOt(tx, existing.ordenTrabajoId);
        });
    });
    await logAudit({ userId: usuario.id, userName: usuario.nombre, action: 'DELETE', entity: 'TIME_ENTRY', entityId: existing.id, oldValue: existing });
}
