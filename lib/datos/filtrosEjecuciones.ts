/**
 * Filtros del historial de ejecuciones (lógica pura: la pantalla y la API usan los mismos nombres).
 */
import { instanteLocal, sumarDias, zonaValida, type FechaCalendario } from './zonaHoraria';

export const ESTADOS_EJECUCION = ['EnCurso', 'Exitosa', 'Error', 'Timeout', 'Interrumpida', 'Cancelada'] as const;
export type EstadoEjecucion = (typeof ESTADOS_EJECUCION)[number];

/** Grupos que ofrece la pantalla; también se acepta un estado puntual. */
export const GRUPOS_ESTADO: Record<string, readonly EstadoEjecucion[]> = {
    exitosas: ['Exitosa'],
    fallidas: ['Error', 'Timeout', 'Interrumpida'],
    en_curso: ['EnCurso'],
};

export const ETIQUETA_ESTADO: Record<EstadoEjecucion, string> = {
    EnCurso: 'En curso',
    Exitosa: 'Exitosa',
    Error: 'Error',
    Timeout: 'Tiempo agotado',
    Interrumpida: 'Interrumpida',
    Cancelada: 'Cancelada',
};

export const ETIQUETA_ORIGEN: Record<string, string> = {
    manual: 'Manual',
    programada: 'Programada',
    kpi: 'KPI',
    grafico: 'Gráfico',
};

export function esFallida(estado: string): boolean {
    return GRUPOS_ESTADO.fallidas.includes(estado as EstadoEjecucion);
}

export interface FiltrosEjecuciones {
    estados: EstadoEjecucion[] | null;
    origen: string | null;
    datasetId: string | null;
    categoriaId: string | null;
    desde: Date | null;
    /** Exclusivo: el día siguiente al elegido, a las 00:00. */
    hasta: Date | null;
    pagina: number;
    porPagina: number;
}

const fecha = (texto: string | null): FechaCalendario | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? '');
    if (!m) return null;
    const f = { anio: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]) };
    return f.mes >= 1 && f.mes <= 12 && f.dia >= 1 && f.dia <= 31 ? f : null;
};

/** Lee los filtros de la URL. Las fechas (AAAA-MM-DD) son días completos en la zona indicada. */
export function leerFiltrosEjecuciones(params: URLSearchParams, zonaHoraria?: string | null): FiltrosEjecuciones {
    const zona = zonaValida(zonaHoraria);
    const estado = params.get('estado');
    let estados: EstadoEjecucion[] | null = null;
    if (estado && GRUPOS_ESTADO[estado]) estados = [...GRUPOS_ESTADO[estado]];
    else if (estado && (ESTADOS_EJECUCION as readonly string[]).includes(estado)) estados = [estado as EstadoEjecucion];

    const origen = params.get('origen');
    const desde = fecha(params.get('desde'));
    const hasta = fecha(params.get('hasta'));
    const pagina = Math.max(1, Math.floor(Number(params.get('pagina')) || 1));
    const porPagina = Math.min(100, Math.max(1, Math.floor(Number(params.get('porPagina')) || 50)));

    return {
        estados,
        origen: origen && ETIQUETA_ORIGEN[origen] ? origen : null,
        datasetId: params.get('datasetId') || null,
        categoriaId: params.get('categoriaId') || null,
        desde: desde ? instanteLocal(desde, '00:00', zona) : null,
        hasta: hasta ? instanteLocal(sumarDias(hasta, 1), '00:00', zona) : null,
        pagina,
        porPagina,
    };
}
