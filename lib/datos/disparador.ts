/**
 * Disparador de los datasets programados: un trabajo de cron-job.org que llama a `/api/cron/datasets` a las horas en
 * que hay algo programado (lib/datos/horarioDisparador.ts), con `Authorization: Bearer CRON_SECRET`. Lo crea (o
 * actualiza) el servidor desde la pantalla de datasets, así el secreto no pasa por el navegador ni queda en la URL.
 * Usa la misma cuenta que los recordatorios de tareas (`CRONJOB_ORG_API_KEY`).
 *
 * El horario del trabajo se actualiza solo (`sincronizarDisparador`) al guardar o eliminar un dataset y después de
 * cada llamado del cron.
 */
import { prisma } from '@/lib/prisma';
import { conHoraSiguiente, horasUtcDeLlamado, MINUTO_LLAMADO } from './horarioDisparador';
import { CRON_DATASETS } from './latidoCron';

const API = 'https://api.cron-job.org/jobs';
const TITULO = 'SGI · Datasets programados';
const RUTA = '/api/cron/datasets';
/** Fila de `CronLatido` que guarda las horas que ya tiene el trabajo (`resultado.horasUtc`), para no reenviarlas iguales. */
const FILA_HORARIO = `${CRON_DATASETS}-horario`;

/** Datasets que el cron puede ejecutar. */
export const FILTRO_PROGRAMADOS = {
    tipoEjecucion: 'Programada',
    programacionActiva: true,
    habilitado: true,
    eliminadoEn: null,
    estado: { not: 'Inactivo' },
} as const;

function claveApi(): string | null {
    const k = process.env.CRONJOB_ORG_API_KEY;
    return k && k.trim() ? k.trim().replace(/^"|"$/g, '') : null;
}

function esLocal(host: string): boolean {
    const nombre = host.split(':')[0].toLowerCase();
    return nombre === 'localhost' || nombre.endsWith('.local') || /^(127\.|10\.|192\.168\.|0\.0\.0\.0)/.test(nombre);
}

/**
 * Dirección pública a la que tiene que llamar el disparador, o el motivo por el que desde acá no se puede configurar.
 * En Vercel se usa el dominio de producción del proyecto; fuera de Vercel, el host del pedido.
 */
export function destinoDisparador(hostPedido: string | null): { url: string } | { motivo: string } {
    if (!process.env.CRON_SECRET) return { motivo: 'Falta CRON_SECRET en la configuración del servidor.' };
    if (!claveApi()) return { motivo: 'Falta CRONJOB_ORG_API_KEY en la configuración del servidor.' };
    const entorno = process.env.VERCEL_ENV;
    if (entorno && entorno !== 'production') {
        return { motivo: 'Se configura desde el sitio de producción, no desde una vista previa.' };
    }
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || hostPedido;
    if (!host || esLocal(host)) {
        return { motivo: 'Se configura desde el sitio publicado: cron-job.org no puede llamar a un servidor local.' };
    }
    return { url: `https://${host.replace(/^https?:\/\//, '').replace(/\/$/, '')}${RUTA}` };
}

function horario(horas: number[]) {
    return { timezone: 'UTC', expiresAt: 0, hours: horas, mdays: [-1], minutes: [MINUTO_LLAMADO], months: [-1], wdays: [-1] };
}

async function horasNecesarias(): Promise<number[]> {
    return horasUtcDeLlamado(await prisma.dataset.findMany({ where: FILTRO_PROGRAMADOS, select: { programacion: true, zonaHoraria: true } }));
}

/** `null` si no se sabe qué horario quedó en el trabajo: el próximo intento lo vuelve a enviar. */
async function guardarHorario(horas: number[] | null): Promise<void> {
    const resultado = { horasUtc: horas };
    await prisma.cronLatido.upsert({ where: { nombre: FILA_HORARIO }, create: { nombre: FILA_HORARIO, resultado }, update: { resultado } });
}

function trabajo(url: string, horas: number[]) {
    return {
        url,
        enabled: true,
        saveResponses: true,
        title: TITULO,
        requestMethod: 0, // GET
        schedule: horario(horas),
        extendedData: { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, body: '' },
    };
}

async function pedir(metodo: 'PUT' | 'PATCH', url: string, cuerpo: unknown): Promise<{ ok: boolean; status: number; datos: any; texto: string }> {
    const res = await fetch(url, {
        method: metodo,
        headers: { Authorization: `Bearer ${claveApi()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
    });
    const texto = await res.text();
    let datos: any = null;
    try { datos = JSON.parse(texto); } catch { /* respuesta vacía o no JSON */ }
    return { ok: res.ok, status: res.status, datos, texto };
}

/** Crea el trabajo o, si ya hay uno guardado, lo actualiza (dirección, secreto y horario). */
export async function configurarDisparador(hostPedido: string | null): Promise<{ jobId: number; url: string; creado: boolean } | { error: string }> {
    const destino = destinoDisparador(hostPedido);
    if ('motivo' in destino) return { error: destino.motivo };

    const [latido, horas] = await Promise.all([
        prisma.cronLatido.findUnique({ where: { nombre: CRON_DATASETS } }),
        horasNecesarias(),
    ]);
    try {
        if (latido?.jobExternoId) {
            const r = await pedir('PATCH', `${API}/${latido.jobExternoId}`, { job: trabajo(destino.url, horas) });
            if (r.ok) {
                await guardarHorario(horas);
                await prisma.cronLatido.update({ where: { nombre: CRON_DATASETS }, data: { jobUrl: destino.url } });
                return { jobId: latido.jobExternoId, url: destino.url, creado: false };
            }
            // Si lo borraron en cron-job.org, se crea de nuevo.
            if (r.status !== 404) return { error: `cron-job.org respondió HTTP ${r.status}: ${r.texto.slice(0, 200)}` };
        }
        const r = await pedir('PUT', API, { job: trabajo(destino.url, horas) });
        const jobId = r.datos?.jobId;
        if (!r.ok || typeof jobId !== 'number') return { error: `cron-job.org respondió HTTP ${r.status}: ${r.texto.slice(0, 200)}` };
        await prisma.cronLatido.upsert({
            where: { nombre: CRON_DATASETS },
            create: { nombre: CRON_DATASETS, jobExternoId: jobId, jobUrl: destino.url },
            update: { jobExternoId: jobId, jobUrl: destino.url },
        });
        await guardarHorario(horas);
        return { jobId, url: destino.url, creado: true };
    } catch (e) {
        return { error: `No se pudo contactar a cron-job.org: ${e instanceof Error ? e.message : String(e)}` };
    }
}

/**
 * Pone en el trabajo de cron-job.org las horas que necesitan las programaciones actuales, si cambiaron. No falla: si
 * no se puede, lo registra y el próximo llamado del cron (hay al menos uno por día) lo vuelve a intentar.
 *
 * `reintentarPronto` suma la hora siguiente, para lo que quedó pospuesto en este llamado.
 */
export async function sincronizarDisparador(opciones: { reintentarPronto?: boolean } = {}): Promise<void> {
    try {
        // Solo el sitio de producción maneja el trabajo (ni vistas previas ni un servidor local).
        const entorno = process.env.VERCEL_ENV;
        if (process.env.NODE_ENV !== 'production' || (entorno && entorno !== 'production') || !claveApi()) return;
        const [latido, fila, necesarias] = await Promise.all([
            prisma.cronLatido.findUnique({ where: { nombre: CRON_DATASETS }, select: { jobExternoId: true } }),
            prisma.cronLatido.findUnique({ where: { nombre: FILA_HORARIO }, select: { resultado: true } }),
            horasNecesarias(),
        ]);
        if (!latido?.jobExternoId) return;
        const horas = opciones.reintentarPronto ? conHoraSiguiente(necesarias) : necesarias;
        const actuales = (fila?.resultado as { horasUtc?: number[] | null } | null)?.horasUtc ?? null;
        if (actuales && actuales.join() === horas.join()) return;

        await guardarHorario(null);
        const r = await pedir('PATCH', `${API}/${latido.jobExternoId}`, { job: { schedule: horario(horas) } });
        if (!r.ok) {
            console.error(`[DISPARADOR] cron-job.org respondió HTTP ${r.status} al cambiar el horario: ${r.texto.slice(0, 200)}`);
            return;
        }
        await guardarHorario(horas);
    } catch (e) {
        console.error('[DISPARADOR] no se pudo actualizar el horario:', e);
    }
}
