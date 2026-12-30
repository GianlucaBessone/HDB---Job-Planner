/**
 * Latido de los cron que dispara un servicio externo: cuándo llamaron por última vez. Si un cron con trabajo
 * pendiente deja de llamar, la pantalla lo avisa en vez de que las programaciones dejen de correr en silencio.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export const CRON_DATASETS = 'datasets';

/**
 * Minutos que puede llevar vencida una ejecución antes de avisar que el disparador no llama. El llamado llega como
 * mucho una hora después de la hora programada (lib/datos/horarioDisparador.ts).
 */
export const MINUTOS_DE_ATRASO = 150;

export async function registrarLlamado(nombre: string, ahora: Date = new Date()): Promise<void> {
    await prisma.cronLatido.upsert({
        where: { nombre },
        create: { nombre, ultimoLlamado: ahora },
        update: { ultimoLlamado: ahora },
    });
}

export async function registrarResultado(nombre: string, resultado: Record<string, unknown>): Promise<void> {
    await prisma.cronLatido.update({ where: { nombre }, data: { resultado: resultado as Prisma.InputJsonValue } });
}

/**
 * true si nunca llamó o si la ejecución pendiente más vieja venció hace más de `MINUTOS_DE_ATRASO`. No se mira hace
 * cuánto fue el último llamado: el cron llama solo a las horas programadas y puede pasar un día entre dos llamados.
 */
export function disparadorAtrasado(
    ultimoLlamado: Date | null | undefined,
    vencidaDesde: Date | null | undefined,
    ahora: Date = new Date()
): boolean {
    if (!ultimoLlamado) return true;
    return !!vencidaDesde && ahora.getTime() - vencidaDesde.getTime() > MINUTOS_DE_ATRASO * 60_000;
}
