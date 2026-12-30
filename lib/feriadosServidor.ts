/**
 * Feriados en el servidor: lectura de la tabla `Feriado` y actualización semanal desde ArgentinaDatos
 * (https://argentinadatos.com/docs/operations/get-feriados). La actualización la dispara /api/cron/reminders.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { fijarFeriados, normalizarFeriados, type Feriado } from '@/lib/feriados';

const URL_FERIADOS = 'https://api.argentinadatos.com/v1/feriados';
const DIA_MS = 86_400_000;
const CADA_MS = 7 * DIA_MS;
const VIGENCIA_MEMORIA_MS = 3_600_000;

let leidoEn = 0;
let lista: Feriado[] = [];

/** La tabla todavía no existe (falta correr prisma/sql/20261230_feriados/up.sql). */
const esTablaFaltante = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2021';

/**
 * Deja los feriados listos para los cálculos de lib/feriados.ts y los devuelve. Se releen de la base cada una hora.
 * Si la base falla o falta la tabla, sigue con los últimos que se leyeron (o ninguno: días hábiles de lunes a viernes).
 */
export async function cargarFeriados(releer = false): Promise<Feriado[]> {
    if (!releer && Date.now() - leidoEn < VIGENCIA_MEMORIA_MS) return lista;
    try {
        lista = await prisma.feriado.findMany({ select: { fecha: true, nombre: true, tipo: true }, orderBy: { fecha: 'asc' } });
        fijarFeriados(lista);
        leidoEn = Date.now();
    } catch (e) {
        if (esTablaFaltante(e)) leidoEn = Date.now();
        else console.error('[FERIADOS] no se pudieron leer', e);
    }
    return lista;
}

async function traerAnio(anio: number): Promise<Feriado[]> {
    const res = await fetch(`${URL_FERIADOS}/${anio}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return []; // año todavía sin publicar
    if (!res.ok) throw new Error(`ArgentinaDatos respondió ${res.status} para ${anio}`);
    return normalizarFeriados(anio, await res.json());
}

/**
 * Actualiza los feriados del año anterior, el actual y el próximo si pasó una semana desde la última vez. Cada año se
 * reemplaza completo (un feriado puede cambiar de fecha); si uno falla o viene vacío, se conserva lo que había. Si el
 * que falla es el año actual, se reintenta en la próxima llamada.
 */
export async function sincronizarFeriados(ahora = new Date()): Promise<{ actualizados: number[]; errores: string[] } | null> {
    const anio = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric' }).format(ahora));
    try {
        const ultima = await prisma.feriado.aggregate({ _max: { actualizadoAt: true }, where: { fecha: { startsWith: `${anio}-` } } });
        const cuando = ultima._max.actualizadoAt;
        if (cuando && ahora.getTime() - cuando.getTime() < CADA_MS) return null;
    } catch (e) {
        if (esTablaFaltante(e)) return { actualizados: [], errores: ['Falta la tabla de feriados'] };
        throw e;
    }

    const actualizados: number[] = [];
    const errores: string[] = [];
    await Promise.all([anio - 1, anio, anio + 1].map(async (a) => {
        try {
            const feriados = await traerAnio(a);
            if (feriados.length === 0) {
                if (a <= anio) errores.push(`Sin feriados para ${a}`);
                return;
            }
            await prisma.$transaction([
                prisma.feriado.deleteMany({ where: { fecha: { startsWith: `${a}-` } } }),
                prisma.feriado.createMany({ data: feriados.map((f) => ({ ...f, actualizadoAt: ahora })), skipDuplicates: true }),
            ]);
            actualizados.push(a);
        } catch (e) {
            console.error(`[FERIADOS] no se pudo actualizar ${a}`, e);
            errores.push(`${a}: ${e instanceof Error ? e.message.slice(0, 200) : 'error'}`);
        }
    }));
    if (actualizados.length) await cargarFeriados(true);
    return { actualizados: actualizados.sort(), errores };
}
