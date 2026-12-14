/**
 * Vacaciones planificadas desde la Agenda del equipo (prisma/sql/20261204_vacaciones).
 *
 * - Un período (`desde`/`hasta`, YYYY-MM-DD, inclusive) bloquea a la persona en la agenda esos días: la pantalla no la
 *   deja elegir y `POST /api/planning` rechaza la asignación.
 * - `avisarVacacionesProximas` avisa a los supervisores (rol supervisor, activos) quién sale de vacaciones
 *   `SystemSetting.diasAvisoVacaciones` días antes del inicio. La llama el cron diario (/api/cron/reminders).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { sendPushNotification } from '@/lib/onesignal';

export const ZONA_VACACIONES = 'America/Argentina/Buenos_Aires';
export const DIAS_AVISO_VACACIONES_DEFECTO = 3;

/** Hoy en Argentina, YYYY-MM-DD. */
export const hoyArgentina = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA_VACACIONES });

export const sumarDias = (iso: string, n: number) => {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};

const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** La tabla todavía no existe (falta correr prisma/sql/20261204_vacaciones/up.sql). */
export function esTablaVacacionesFaltante(e: unknown): boolean {
    return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2021';
}

/** Personas de vacaciones en una fecha: id → hasta qué día. Sin la tabla, ninguna. */
export async function deVacacionesEn(fecha: string): Promise<Map<string, string>> {
    try {
        const filas = await prisma.vacacionPeriodo.findMany({
            where: { desde: { lte: fecha }, hasta: { gte: fecha } },
            select: { operatorId: true, hasta: true },
        });
        return new Map(filas.map((f) => [f.operatorId, f.hasta]));
    } catch (e) {
        if (esTablaVacacionesFaltante(e)) return new Map();
        throw e;
    }
}

/** Períodos que tocan un rango (inclusive). Sin la tabla, ninguno. */
export async function vacacionesEntre(desde: string, hasta: string): Promise<{ operatorId: string; desde: string; hasta: string }[]> {
    try {
        return await prisma.vacacionPeriodo.findMany({
            where: { desde: { lte: hasta }, hasta: { gte: desde } },
            select: { operatorId: true, desde: true, hasta: true },
        });
    } catch (e) {
        if (esTablaVacacionesFaltante(e)) return [];
        throw e;
    }
}

/**
 * Personas de vacaciones asignadas en los bloques de una agenda. Devuelve sus nombres (vacío si no hay ninguna).
 */
export async function asignadosDeVacaciones(fecha: string, blocks: unknown): Promise<string[]> {
    if (!Array.isArray(blocks)) return [];
    const ids = new Set<string>();
    for (const b of blocks) {
        if (b && !b.isNoteOnly && Array.isArray(b.operatorIds)) for (const id of b.operatorIds) if (typeof id === 'string') ids.add(id);
    }
    if (ids.size === 0) return [];
    const vacaciones = await deVacacionesEn(fecha);
    const enConflicto = Array.from(ids).filter((id) => vacaciones.has(id));
    if (enConflicto.length === 0) return [];
    const ops = await prisma.operator.findMany({ where: { id: { in: enConflicto } }, select: { nombreCompleto: true } });
    return ops.map((o) => o.nombreCompleto);
}

/**
 * Aviso a los supervisores de quién sale de vacaciones. Toma los períodos sin avisar que empiezan entre mañana y
 * `diasAvisoVacaciones` días (así también avisa uno cargado tarde) y los marca avisados. 0 días = sin aviso.
 */
export async function avisarVacacionesProximas(): Promise<{ avisados: number; destinatarios: number; motivo?: string }> {
    const setting = await prisma.systemSetting.findUnique({ where: { id: 'default' } });
    const dias = setting?.diasAvisoVacaciones ?? DIAS_AVISO_VACACIONES_DEFECTO;
    if (dias <= 0) return { avisados: 0, destinatarios: 0, motivo: 'Aviso de vacaciones desactivado' };

    const hoy = hoyArgentina();
    let periodos;
    try {
        periodos = await prisma.vacacionPeriodo.findMany({
            where: { avisadoAt: null, desde: { gt: hoy, lte: sumarDias(hoy, dias) } },
            include: { operator: { select: { nombreCompleto: true, activo: true } } },
            orderBy: { desde: 'asc' },
        });
    } catch (e) {
        if (esTablaVacacionesFaltante(e)) return { avisados: 0, destinatarios: 0, motivo: 'Falta la tabla de vacaciones' };
        throw e;
    }
    const aAvisar = periodos.filter((p) => p.operator.activo);
    if (aAvisar.length === 0) return { avisados: 0, destinatarios: 0 };

    const supervisores = await prisma.operator.findMany({ where: { activo: true, role: 'supervisor' }, select: { id: true } });
    const ids = supervisores.map((s) => s.id);
    // Sin supervisores activos no se marca nada: se avisa en cuanto haya alguno (hasta que empiecen las vacaciones)
    if (ids.length === 0) return { avisados: 0, destinatarios: 0, motivo: 'No hay supervisores activos' };

    const lineas = aAvisar.map((p) => `- ${p.operator.nombreCompleto}: del ${fechaCorta(p.desde)} al ${fechaCorta(p.hasta)}`);
    const titulo = aAvisar.length === 1 ? `${aAvisar[0].operator.nombreCompleto} sale de vacaciones` : `${aAvisar.length} personas salen de vacaciones`;
    const mensaje = `Próximas vacaciones:\n${lineas.join('\n')}`;

    await prisma.activity.create({
        data: {
            type: 'VACACIONES_PROXIMAS',
            priority: 'NORMAL',
            category: 'Planificación',
            title: titulo,
            message: mensaje,
            entityType: 'vacaciones',
            entityId: hoy,
            metadata: { url: '/planning?tab=vacaciones', periodos: aAvisar.map((p) => p.id) },
            recipients: { create: ids.map((operatorId) => ({ operatorId })) },
        },
    });
    await sendPushNotification({ userIds: ids, title: titulo, message: mensaje, data: { type: 'VACACIONES_PROXIMAS' } }).catch((e) =>
        console.error('[VACACIONES] no se pudo enviar el push', e)
    );

    await prisma.vacacionPeriodo.updateMany({ where: { id: { in: aAvisar.map((p) => p.id) } }, data: { avisadoAt: new Date() } });
    return { avisados: aAvisar.length, destinatarios: ids.length };
}
