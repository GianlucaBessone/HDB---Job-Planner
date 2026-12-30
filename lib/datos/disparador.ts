/**
 * Disparador de los datasets programados: un trabajo de cron-job.org que llama a `/api/cron/datasets` cada hora
 * con `Authorization: Bearer CRON_SECRET`. Lo crea (o actualiza) el servidor desde la pantalla de datasets, así el
 * secreto no pasa por el navegador ni queda en la URL. Usa la misma cuenta que los recordatorios de tareas
 * (`CRONJOB_ORG_API_KEY`).
 */
import { prisma } from '@/lib/prisma';
import { CRON_DATASETS } from './latidoCron';

const API = 'https://api.cron-job.org/jobs';
const TITULO = 'SGI · Datasets programados';
const RUTA = '/api/cron/datasets';
/**
 * Un llamado por hora, apenas pasada la hora en punto (cuando vencen casi todas las programaciones). No más seguido:
 * cada llamado enciende la base, que recién se suspende tras 5 minutos sin uso; llamando cada 5 no se apagaba nunca
 * y agotó el cupo mensual de cómputo.
 */
const MINUTO_LLAMADO = 2;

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

function trabajo(url: string) {
    return {
        url,
        enabled: true,
        saveResponses: true,
        title: TITULO,
        requestMethod: 0, // GET
        schedule: { timezone: 'UTC', expiresAt: 0, hours: [-1], mdays: [-1], minutes: [MINUTO_LLAMADO], months: [-1], wdays: [-1] },
        extendedData: { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, body: '' },
    };
}

async function pedir(metodo: 'PUT' | 'PATCH', url: string, cuerpo: unknown): Promise<{ ok: boolean; status: number; datos: any; texto: string }> {
    const res = await fetch(url, {
        method: metodo,
        headers: { Authorization: `Bearer ${claveApi()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        cache: 'no-store',
    });
    const texto = await res.text();
    let datos: any = null;
    try { datos = JSON.parse(texto); } catch { /* respuesta vacía o no JSON */ }
    return { ok: res.ok, status: res.status, datos, texto };
}

/** Crea el trabajo o, si ya hay uno guardado, lo actualiza (dirección y secreto). */
export async function configurarDisparador(hostPedido: string | null): Promise<{ jobId: number; url: string; creado: boolean } | { error: string }> {
    const destino = destinoDisparador(hostPedido);
    if ('motivo' in destino) return { error: destino.motivo };

    const latido = await prisma.cronLatido.findUnique({ where: { nombre: CRON_DATASETS } });
    try {
        if (latido?.jobExternoId) {
            const r = await pedir('PATCH', `${API}/${latido.jobExternoId}`, { job: trabajo(destino.url) });
            if (r.ok) {
                await prisma.cronLatido.update({ where: { nombre: CRON_DATASETS }, data: { jobUrl: destino.url } });
                return { jobId: latido.jobExternoId, url: destino.url, creado: false };
            }
            // Si lo borraron en cron-job.org, se crea de nuevo.
            if (r.status !== 404) return { error: `cron-job.org respondió HTTP ${r.status}: ${r.texto.slice(0, 200)}` };
        }
        const r = await pedir('PUT', API, { job: trabajo(destino.url) });
        const jobId = r.datos?.jobId;
        if (!r.ok || typeof jobId !== 'number') return { error: `cron-job.org respondió HTTP ${r.status}: ${r.texto.slice(0, 200)}` };
        await prisma.cronLatido.upsert({
            where: { nombre: CRON_DATASETS },
            create: { nombre: CRON_DATASETS, jobExternoId: jobId, jobUrl: destino.url },
            update: { jobExternoId: jobId, jobUrl: destino.url },
        });
        return { jobId, url: destino.url, creado: true };
    } catch (e) {
        return { error: `No se pudo contactar a cron-job.org: ${e instanceof Error ? e.message : String(e)}` };
    }
}
