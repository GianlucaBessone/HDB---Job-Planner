/** Formas de los datos que devuelve la API de datasets, tal como las usa la pantalla. */
import type { Programacion } from '@/lib/datos/programacion';

export interface CategoriaDataset {
    id: string;
    nombre: string;
    orden: number;
    activa: boolean;
    _count?: { datasets: number; suscripciones: number };
}

export interface UltimaEjecucion {
    id: string;
    estado: string;
    fechaEjecucion: string;
    fechaFin: string | null;
    duracionMs: number;
    cantidadRegistros: number;
    mensajeError: string | null;
    origen: string;
    usuarioNombre: string | null;
}

export interface DatasetFila {
    id: string;
    codigoDataset: string;
    nombre: string;
    descripcion: string | null;
    responsableId: string | null;
    categoriaId: string | null;
    estado: string;
    habilitado: boolean;
    modoConsulta: string;
    tipoEjecucion: string;
    /** La programación vieja ya convertida; null = manual. */
    programacion: Programacion | null;
    programacionTexto: string;
    programacionActiva: boolean;
    zonaHoraria: string | null;
    proximaEjecucion: string | null;
    ultimaEjecucion: string | null;
    timeoutSegundos: number;
    limiteRegistros: number;
    fallasConsecutivas: number;
    categoria: { id: string; nombre: string; orden: number } | null;
    responsable: { id: string; nombreCompleto: string } | null;
    _count: { kpisAsociados: number; historico: number; graficosAsociados: number; suscripciones: number };
    ultima: UltimaEjecucion | null;
    siguiendo: boolean;
    siguiendoPorCategoria: boolean;
}

export interface EjecucionFila {
    id: string;
    datasetId: string;
    fechaEjecucion: string;
    fechaFin: string | null;
    duracionMs: number;
    cantidadRegistros: number;
    estado: string;
    mensajeError: string | null;
    errorCodigo: string | null;
    origen: string;
    usuarioNombre: string | null;
    kpiId: string | null;
    dataset: { codigoDataset: string; nombre: string; eliminadoEn: string | null; categoria: { id: string; nombre: string } | null };
}

export interface EjecucionDetalle extends Omit<EjecucionFila, 'dataset'> {
    consultaEjecutada: string | null;
    variables: Record<string, string> | null;
    errorDetalle: { tecnico?: string | null; sugerencia?: string | null; errores?: string[] | null } | null;
    tipo: string;
    dataset: {
        id: string;
        codigoDataset: string;
        nombre: string;
        timeoutSegundos: number;
        limiteRegistros: number;
        eliminadoEn: string | null;
        categoria: { id: string; nombre: string } | null;
    };
    kpi: { id: string; codigoKpi: string; nombre: string } | null;
}

export interface Suscripcion {
    id: string;
    operatorId: string;
    datasetId: string | null;
    categoriaId: string | null;
    avisarRecuperacion: boolean;
    push: boolean;
    operator: { id: string; nombreCompleto: string; activo: boolean };
    dataset: { id: string; codigoDataset: string; nombre: string } | null;
    categoria: { id: string; nombre: string } | null;
}

export interface Operador {
    id: string;
    nombreCompleto: string;
    activo?: boolean;
    posicion?: string | null;
    role?: string | null;
}

/** Lee el error de una respuesta de la API (`{ error, detalles }`). */
export async function errorDeRespuesta(res: Response, porDefecto: string): Promise<string> {
    const cuerpo = await res.json().catch(() => null);
    if (cuerpo?.error) return cuerpo.detalles && cuerpo.detalles.length > 1 ? `${cuerpo.error} ${cuerpo.detalles.slice(1).join(' ')}` : cuerpo.error;
    return porDefecto;
}
