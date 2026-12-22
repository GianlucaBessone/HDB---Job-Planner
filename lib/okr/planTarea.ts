/**
 * Alta de la tarea de un plan de acción (fase 10). Separada para que la usen tanto la pestaña de planes como el
 * registro de un valor que no cumple, sin que los dos módulos se importen entre sí.
 */
import type { Prisma } from '@prisma/client';
import type { prisma } from '@/lib/prisma';
import { asignarResponsable } from '@/lib/acciones';
import { ErrorBaja } from './errores';
import { prioridadValida } from './planes';

type Db = Prisma.TransactionClient | typeof prisma;

export interface DatosTareaPlan {
    kpiId: string;
    kpiRegistroId?: string | null;
    descripcion: string;
    causa?: string | null;
    responsableId: string;
    /** AAAA-MM-DD. */
    fechaCompromiso: string;
    prioridad?: string;
}

/** AAAA-MM-DD → fecha de la base (medianoche UTC, que se lee como ese día). */
export const fechaDia = (v: string) => new Date(`${v}T00:00:00Z`);

export async function exigirOperadorActivo(db: Db, id: string, mensaje: string) {
    const op = await db.operator.findUnique({ where: { id }, select: { id: true, activo: true, nombreCompleto: true } });
    if (!op) throw new ErrorBaja(mensaje, 400);
    if (op.activo === false) throw new ErrorBaja(`${op.nombreCompleto} está inactivo: elegí otra persona`, 400);
    return op;
}

/** Crea la tarea del plan y le asigna el responsable. `hoyLocal` (AAAA-MM-DD): el compromiso no puede ser anterior. */
export async function crearTareaDePlan(tx: Db, d: DatosTareaPlan, usuario: { userId: string; nombre: string }, hoyLocal: string) {
    if (d.fechaCompromiso < hoyLocal) throw new ErrorBaja('La fecha de compromiso no puede ser anterior a hoy', 400);
    await exigirOperadorActivo(tx, d.responsableId, 'El responsable elegido no existe');
    const descripcion = d.descripcion.trim();
    const t = await tx.tarea.create({
        data: {
            titulo: descripcion.split('\n')[0].slice(0, 140),
            descripcion,
            origenTipo: 'kpi',
            categoria: 'Plan de acción',
            kpiId: d.kpiId,
            kpiRegistroId: d.kpiRegistroId ?? null,
            causa: d.causa ?? null,
            fechaVencimiento: fechaDia(d.fechaCompromiso),
            prioridad: prioridadValida(d.prioridad),
            estado: 'pendiente',
            creadorId: usuario.userId,
            creadorNombre: usuario.nombre,
        },
    });
    await asignarResponsable(tx, t.id, d.responsableId);
    return t;
}
