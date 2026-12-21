/**
 * Avisos de falla de datasets: a quién se avisa y qué se dice (lógica pura, sin base).
 *
 * Cuándo se avisa (lo decide el motor con actualizaciones condicionales sobre `Dataset.alertaEnviadaEn`):
 * - al pasar de bien a mal (primera falla);
 * - si sigue fallando, un recordatorio cada 24 h como mucho;
 * - al recuperarse, solo a quien lo pidió (`avisarRecuperacion`).
 * Una corrida del cron junta todos los eventos y cada persona recibe un solo aviso.
 */

export const INTERVALO_RECORDATORIO_MS = 24 * 60 * 60 * 1000;

export type TipoAviso = 'falla' | 'recordatorio' | 'recuperacion';

export interface EventoAlerta {
    tipo: TipoAviso;
    datasetId: string;
    codigoDataset: string;
    nombre: string;
    categoriaId: string | null;
    ejecucionId: string;
    /** Mensaje del error, en lenguaje llano (fallas y recordatorios). */
    mensaje?: string | null;
    fallasConsecutivas?: number;
}

export interface SuscripcionAlerta {
    operatorId: string;
    datasetId: string | null;
    categoriaId: string | null;
    avisarRecuperacion: boolean;
    push: boolean;
}

export interface AvisoPorPersona {
    operatorId: string;
    eventos: EventoAlerta[];
    push: boolean;
}

/** Hasta cuándo un aviso anterior impide mandar otro: si se avisó antes de esta fecha, toca recordatorio. */
export function limiteRecordatorio(ahora: Date): Date {
    return new Date(ahora.getTime() - INTERVALO_RECORDATORIO_MS);
}

/** Con el contador ya incrementado: 1 es la primera falla; más, un recordatorio de que sigue fallando. */
export function tipoAvisoFalla(fallasConsecutivas: number): 'falla' | 'recordatorio' {
    return fallasConsecutivas <= 1 ? 'falla' : 'recordatorio';
}

/**
 * Reparte los eventos entre los suscriptores, sin repetir: quien sigue un dataset y también su categoría
 * recibe el evento una vez. Las recuperaciones van solo a quien las pidió.
 * @param excluir personas que no reciben aviso (la que ejecutó a mano ya vio el error en pantalla).
 * @param habilitado filtro final (usuario activo y con acceso a datasets).
 */
export function agruparAvisos(
    eventos: readonly EventoAlerta[],
    suscripciones: readonly SuscripcionAlerta[],
    opciones: { excluir?: readonly string[]; habilitado?: (operatorId: string) => boolean } = {}
): AvisoPorPersona[] {
    const excluir = new Set(opciones.excluir ?? []);
    const porPersona = new Map<string, { eventos: Map<string, EventoAlerta>; push: boolean }>();

    for (const evento of eventos) {
        for (const s of suscripciones) {
            const coincide = (s.datasetId !== null && s.datasetId === evento.datasetId)
                || (s.categoriaId !== null && evento.categoriaId !== null && s.categoriaId === evento.categoriaId);
            if (!coincide) continue;
            if (evento.tipo === 'recuperacion' && !s.avisarRecuperacion) continue;
            if (excluir.has(s.operatorId)) continue;
            if (opciones.habilitado && !opciones.habilitado(s.operatorId)) continue;

            let p = porPersona.get(s.operatorId);
            if (!p) {
                p = { eventos: new Map(), push: false };
                porPersona.set(s.operatorId, p);
            }
            p.eventos.set(`${evento.datasetId}:${evento.ejecucionId}`, evento);
            if (s.push) p.push = true;
        }
    }

    return Array.from(porPersona.entries()).map(([operatorId, p]) => ({
        operatorId,
        eventos: Array.from(p.eventos.values()),
        push: p.push,
    }));
}

/** Clave para mandar un solo aviso a todas las personas que reciben exactamente los mismos eventos. */
export function claveEventos(eventos: readonly EventoAlerta[]): string {
    return eventos.map((e) => `${e.tipo}:${e.datasetId}:${e.ejecucionId}`).sort().join('|');
}

const etiqueta = (e: EventoAlerta) => `${e.codigoDataset} · ${e.nombre}`;

function recortar(texto: string, max: number): string {
    const limpio = texto.replace(/\s+/g, ' ').trim();
    return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
}

/** Título, texto y enlace del aviso. */
export function textoAviso(eventos: readonly EventoAlerta[]): { titulo: string; mensaje: string; url: string } {
    const fallas = eventos.filter((e) => e.tipo !== 'recuperacion');
    const recuperados = eventos.filter((e) => e.tipo === 'recuperacion');

    if (eventos.length === 1) {
        const e = eventos[0];
        const url = `/datasets?dataset=${encodeURIComponent(e.datasetId)}&ejecucion=${encodeURIComponent(e.ejecucionId)}`;
        if (e.tipo === 'recuperacion') {
            return { titulo: `${e.codigoDataset} volvió a funcionar`, mensaje: `${etiqueta(e)}: la última ejecución terminó bien.`, url };
        }
        if (e.tipo === 'recordatorio') {
            const veces = e.fallasConsecutivas && e.fallasConsecutivas > 1 ? `Lleva ${e.fallasConsecutivas} ejecuciones con error. ` : '';
            return {
                titulo: `${e.codigoDataset} sigue fallando`,
                mensaje: `${etiqueta(e)}. ${veces}Último error: ${recortar(e.mensaje || 'sin detalle', 300)}`,
                url,
            };
        }
        return { titulo: `Falló el dataset ${e.codigoDataset}`, mensaje: `${etiqueta(e)}. ${recortar(e.mensaje || 'sin detalle', 300)}`, url };
    }

    const partes: string[] = [];
    if (fallas.length > 0) partes.push(`${fallas.length} ${fallas.length === 1 ? 'dataset con error' : 'datasets con error'}`);
    if (recuperados.length > 0) partes.push(`${recuperados.length} ${recuperados.length === 1 ? 'recuperado' : 'recuperados'}`);
    const lineas = [
        ...fallas.map((e) => `- ${etiqueta(e)}: ${recortar(e.mensaje || 'sin detalle', 160)}`),
        ...recuperados.map((e) => `- ${etiqueta(e)}: volvió a funcionar`),
    ];
    return {
        titulo: partes.join(' y ').replace(/^./, (c) => c.toUpperCase()),
        mensaje: lineas.join('\n'),
        url: fallas.length > 0 ? '/datasets?tab=ejecuciones&estado=fallidas' : '/datasets',
    };
}
