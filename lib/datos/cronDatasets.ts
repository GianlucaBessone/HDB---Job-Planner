/**
 * Corrida del cron de datasets programados (`/api/cron/datasets`).
 *
 * 1. Marca como interrumpidas las ejecuciones que quedaron en curso.
 * 2. Busca los datasets programados y activos cuya próxima ejecución ya pasó.
 * 3. Antes de ejecutar cada uno, lo **toma**: guarda la próxima ejecución solo si nadie la cambió desde que se leyó
 *    (dos llamadas simultáneas no ejecutan lo mismo, y una falla o un corte no provocan re-ejecuciones). Una
 *    programación que ya no tiene más ejecuciones (una sola vez, o vencida) queda pausada.
 * 4. Ejecuta de a `PARALELO` con un presupuesto de tiempo por llamada: lo que no entra queda para el próximo llamado.
 * 5. Manda los avisos de falla juntos al final (uno por persona).
 *
 * Si se perdieron varias ejecuciones (el cron no llamó), se ejecuta una vez y se programa la siguiente.
 */
import { prisma } from '@/lib/prisma';
import { ejecutarDataset, marcarEjecucionesInterrumpidas } from '@/lib/datasetEngine';
import { enviarAvisosDatasets } from './avisosDataset';
import type { EventoAlerta } from './alertas';
import { programacionDeDataset, proximaEjecucion } from './programacion';

export const PARALELO = 2;
/** Por debajo del `maxDuration` de la ruta (300 s), con margen para los avisos y el latido. */
export const PRESUPUESTO_MS = 240_000;

export interface ResultadoCron {
    pendientes: number;
    ejecutados: number;
    errores: number;
    /** No entraron en el presupuesto de tiempo: los toma el próximo llamado. */
    pospuestos: number;
    /** Programados sin próxima ejecución calculada: se les calculó. */
    inicializados: number;
    interrumpidas: number;
    avisos: { avisos: number; destinatarios: number };
    duracionMs: number;
    detalles: { codigo: string; estado: 'Exitosa' | 'Error' | 'Pospuesto'; error?: string }[];
}

const FILTRO_PROGRAMADOS = {
    tipoEjecucion: 'Programada',
    programacionActiva: true,
    habilitado: true,
    eliminadoEn: null,
    estado: { not: 'Inactivo' },
} as const;

const CAMPOS = {
    id: true,
    codigoDataset: true,
    tipoEjecucion: true,
    programacion: true,
    frecuencia: true,
    horaEjecucion: true,
    zonaHoraria: true,
    proximaEjecucion: true,
    timeoutSegundos: true,
} as const;

type Programado = {
    id: string;
    codigoDataset: string;
    tipoEjecucion: string;
    programacion: unknown;
    frecuencia: string | null;
    horaEjecucion: string | null;
    zonaHoraria: string | null;
    proximaEjecucion: Date | null;
    timeoutSegundos: number;
};

/** Próxima ejecución después de ahora y si la programación sigue activa. */
function siguiente(ds: Programado, ahora: Date): { proximaEjecucion: Date | null; programacionActiva?: false } {
    const p = programacionDeDataset(ds);
    const proxima = p ? proximaEjecucion(p, ds.zonaHoraria, ahora) : null;
    return proxima ? { proximaEjecucion: proxima } : { proximaEjecucion: null, programacionActiva: false };
}

export async function correrCronDatasets(opciones: { presupuestoMs?: number; paralelo?: number } = {}): Promise<ResultadoCron> {
    const inicio = Date.now();
    const presupuesto = opciones.presupuestoMs ?? PRESUPUESTO_MS;
    const paralelo = opciones.paralelo ?? PARALELO;
    const ahora = new Date();

    const interrumpidas = await marcarEjecucionesInterrumpidas();

    // Programados que nunca tuvieron próxima ejecución (por ejemplo, reactivados por otra vía): se calcula sin ejecutar.
    const sinProxima = await prisma.dataset.findMany({ where: { ...FILTRO_PROGRAMADOS, proximaEjecucion: null }, select: CAMPOS });
    for (const ds of sinProxima) {
        await prisma.dataset.updateMany({ where: { id: ds.id, proximaEjecucion: null }, data: siguiente(ds, ahora) });
    }

    const pendientes = await prisma.dataset.findMany({
        where: { ...FILTRO_PROGRAMADOS, proximaEjecucion: { lte: ahora } },
        select: CAMPOS,
        orderBy: { proximaEjecucion: 'asc' },
    });

    const detalles: ResultadoCron['detalles'] = [];
    const avisos: EventoAlerta[] = [];
    const cola = [...pendientes];

    const trabajar = async () => {
        for (let ds = cola.shift(); ds; ds = cola.shift()) {
            // Si su tiempo límite no entra en lo que queda del presupuesto, queda para el próximo llamado.
            const timeoutMs = Math.max(1, ds.timeoutSegundos || 30) * 1000;
            if (Date.now() - inicio + timeoutMs > presupuesto) {
                detalles.push({ codigo: ds.codigoDataset, estado: 'Pospuesto' });
                continue;
            }
            const tomado = await prisma.dataset.updateMany({
                where: { id: ds.id, proximaEjecucion: ds.proximaEjecucion },
                data: siguiente(ds, new Date()),
            });
            if (tomado.count === 0) continue; // lo tomó otra llamada
            try {
                await ejecutarDataset(ds.id, { origen: 'programada', avisos });
                detalles.push({ codigo: ds.codigoDataset, estado: 'Exitosa' });
            } catch (err) {
                detalles.push({ codigo: ds.codigoDataset, estado: 'Error', error: err instanceof Error ? err.message : String(err) });
            }
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(paralelo, cola.length || 1)) }, trabajar));

    const enviados = await enviarAvisosDatasets(avisos);

    return {
        pendientes: pendientes.length,
        ejecutados: detalles.filter((d) => d.estado === 'Exitosa').length,
        errores: detalles.filter((d) => d.estado === 'Error').length,
        pospuestos: detalles.filter((d) => d.estado === 'Pospuesto').length,
        inicializados: sinProxima.length,
        interrumpidas,
        avisos: enviados,
        duracionMs: Date.now() - inicio,
        detalles,
    };
}
