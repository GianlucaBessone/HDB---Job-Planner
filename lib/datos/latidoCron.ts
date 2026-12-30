/**
 * Latido de los cron que dispara un servicio externo: cuándo llamaron por última vez. Si un cron con trabajo
 * pendiente deja de llamar, la pantalla lo avisa en vez de que las programaciones dejen de correr en silencio.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export const CRON_DATASETS = 'datasets';

/** Minutos sin llamados a partir de los cuales el disparador se considera caído (llama cada hora: dos llamados perdidos). */
export const MINUTOS_SIN_LATIDO = 150;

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

/** true si nunca llamó o el último llamado tiene más de `MINUTOS_SIN_LATIDO`. */
export function latidoAtrasado(ultimoLlamado: Date | string | null | undefined, ahora: Date = new Date()): boolean {
    if (!ultimoLlamado) return true;
    const t = new Date(ultimoLlamado).getTime();
    if (Number.isNaN(t)) return true;
    return ahora.getTime() - t > MINUTOS_SIN_LATIDO * 60_000;
}
