/** Filas que devuelve la API de objetivos (`GET /api/okr-kpi/okr`) y de áreas (`GET /api/okr-kpi/areas`). */
import type { EstadoCumplimientoOkr, MotivoAtencion, TipoOkr } from './objetivos';
import type { Periodo } from './periodos';

export interface Persona {
    id: string;
    nombreCompleto: string;
}

export interface Referencia {
    id: string;
    nombre: string;
}

export interface KpiDeOkr {
    id: string;
    codigoKpi: string;
    nombre: string;
    estado: string;
    estadoCumplimiento: string | null;
    ultimoValor: number | null;
    valorObjetivo: number;
    unidadMedida: string | null;
    tipoRegistro: string;
    frecuenciaMedicion: string | null;
    responsableCarga: Persona | null;
    /** ISO del registro más reciente. */
    ultimoRegistro: string | null;
    /** El último período cerrado sin registrar. */
    pendiente: Periodo | null;
    registros: number;
    planesAbiertos: number;
    planesVencidos: number;
    eliminadoEn: string | null;
}

export interface OkrFila {
    id: string;
    codigoOkr: string;
    nombre: string;
    descripcion: string | null;
    tipo: TipoOkr;
    estado: string;
    area: Referencia | null;
    sector: Referencia | null;
    responsable: Persona | null;
    fechaInicio: string | null;
    fechaFin: string | null;
    frecuenciaRevision: string | null;
    metaGlobal: string | null;
    observaciones: string | null;
    porcentajeAvance: number;
    estadoCumplimiento: EstadoCumplimientoOkr;
    /** KPI activos con datos y KPI activos. */
    conDatos: number;
    totalKpis: number;
    kpis: KpiDeOkr[];
    planesAbiertos: number;
    planesVencidos: number;
    motivos: MotivoAtencion[];
    eliminadoEn: string | null;
    eliminadoPor: string | null;
    motivoEliminacion: string | null;
}

export interface AreaFila {
    id: string;
    nombre: string;
    padreId: string | null;
    orden: number;
    activa: boolean;
    /** Objetivos que la usan (como área o como sector). */
    usos: number;
    sectores: AreaFila[];
}

/** Lo que afecta dar de baja un objetivo o un indicador (`GET …/impacto`). */
export interface ImpactoBaja {
    codigo: string;
    nombre: string;
    registros: number;
    planesAbiertos: { id: string; titulo: string; kpi: string }[];
    planesCerrados: number;
    /** Solo de un objetivo: sus indicadores sin dar de baja. */
    kpis?: { id: string; codigoKpi: string; nombre: string; registros: number }[];
    /** Solo de un indicador: su objetivo, si está dado de baja (no se puede restaurar sin él). */
    okrEliminado?: string | null;
}
