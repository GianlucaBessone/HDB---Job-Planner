/** Filas que devuelven las API de objetivos, indicadores, registros, áreas y categorías (`/api/okr-kpi/…`). */
import type { EstadoCumplimientoOkr, MotivoAtencion, TipoOkr } from './objetivos';
import type { EstadoCumplimientoKpi, Sentido, TipoValor } from './indicadores';
import type { Frecuencia, Periodo } from './periodos';
import type { PuntoIso, Vigencia } from './calidad';
import type { Desvio, Eficacia, EstadoPlan, PrioridadPlan, SugerenciaEficacia, Vencimiento } from './planes';

export interface Persona {
    id: string;
    nombreCompleto: string;
}

export interface Referencia {
    id: string;
    nombre: string;
}

/** Fila de un indicador (`GET /api/okr-kpi/kpi` y los indicadores de cada objetivo). */
export interface ActualizacionKpi {
    /** null: todavía no se actualizó con la configuración actual. */
    estado: 'ok' | 'error' | null;
    error: string | null;
    /** Última que terminó bien y último intento. */
    ultima: string | null;
    intento: string | null;
    ejecucionId: string | null;
    /** El período que calcula una actualización hoy. */
    periodo: Periodo;
    /** El dataset se ejecuta con programación (y con él, el indicador). */
    programado: boolean;
    programacion: string;
    proxima: string | null;
    /** La consulta usa {{INICIO_PERIODO}} y {{FIN_PERIODO}}: se puede recalcular un período pasado. */
    usaPeriodo: boolean;
}

export interface KpiFila {
    id: string;
    codigoKpi: string;
    nombre: string;
    descripcion: string | null;
    estado: string;
    esSgi: boolean;
    okr: { id: string; codigoOkr: string; nombre: string; estado: string } | null;
    area: Referencia | null;
    sector: Referencia | null;
    categoria: Referencia | null;
    responsableCarga: Persona | null;
    /** Quién responde por el objetivo (ISO 9001 §6.2.2); puede no ser quien carga. */
    responsable: Persona | null;
    vigencia: Vigencia;
    accionesPrevistas: string | null;
    recursos: string | null;
    /** Objetivo de calidad: lo que le falta a su planificación (vacío si está completa o no es del SGI). */
    faltantesIso: PuntoIso[];
    sentido: Sentido;
    tipoValor: TipoValor;
    unidadMedida: string | null;
    valorObjetivo: number;
    valorMinimoAceptable: number | null;
    valorMaximoEsperado: number | null;
    frecuencia: Frecuencia;
    tipoRegistro: string;
    automatico: boolean;
    permiteCargaManual: boolean;
    dataset: { id: string; codigoDataset: string; nombre: string } | null;
    campoValor: string | null;
    funcionAgregacion: string | null;
    periodoCalculo: 'anterior' | 'en_curso';
    /** Automático: cómo y cuándo se actualiza y cómo salió la última vez. */
    actualizacion: ActualizacionKpi | null;
    formulaCalculo: string | null;
    fuenteDatos: string | null;
    /** Valor vigente del período más reciente registrado, y su cumplimiento con la meta actual. */
    ultimoValor: number | null;
    estadoCumplimiento: EstadoCumplimientoKpi | null;
    porcentaje: number | null;
    ultimoPeriodo: Periodo | null;
    /** Cuándo y quién cargó el registro vigente más reciente (para un automático, su última actualización). */
    ultimoRegistro: { fecha: string; por: string | null; origen: string } | null;
    /** Valores vigentes de los últimos períodos registrados, del más viejo al más reciente (hasta 12). */
    tendencia: { clave: string; etiqueta: string; valor: number }[];
    /** Manual: el último período cerrado sin registrar, y cuántos faltan de los últimos 12. */
    pendiente: Periodo | null;
    faltantes: number;
    /** Automático: el último período cerrado sin actualizar. */
    desactualizado: Periodo | null;
    registros: number;
    planesAbiertos: number;
    planesVencidos: number;
    /** El último registro no cumple (o los dos últimos están en riesgo). */
    desvio: Desvio | null;
    /** Hay desvío y ningún plan lo trata (ni abierto ni creado para él). */
    desvioSinTratar: boolean;
    fechaCreacion: string;
    eliminadoEn: string | null;
}

/** @deprecated Desde la fase 6 los indicadores de un objetivo son `KpiFila`. */
export type KpiDeOkr = KpiFila;

/** Un registro (`KpiHistorico`) en el detalle de un indicador o en "Registros". */
export interface RegistroFila {
    id: string;
    kpiId: string;
    periodo: string;
    etiquetaPeriodo: string;
    valor: number;
    estadoCumplimiento: EstadoCumplimientoKpi;
    comentario: string | null;
    origen: string;
    estado: 'vigente' | 'reemplazado';
    usuario: string | null;
    /** Cuándo se cargó. */
    fecha: string;
    /** El registro que lo reemplazó (quién y cuándo corrigió el valor). */
    reemplazadoPor: { id: string; valor: number; usuario: string | null; fecha: string } | null;
    ejecucionId: string | null;
}

export interface CategoriaFila {
    id: string;
    nombre: string;
    orden: number;
    activa: boolean;
    /** Indicadores que la usan. */
    usos: number;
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
    kpis: KpiFila[];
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
    /** Indicadores que la usan. */
    usosKpi: number;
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

/** Un plan de acción de un indicador (tarea con `kpiId`), como lo devuelve el detalle. */
export interface PlanKpi {
    id: string;
    descripcion: string;
    causa: string | null;
    accionCorrectiva: string | null;
    responsable: Persona | null;
    fechaCompromiso: string | null;
    fechaCierre: string | null;
    estado: string;
    createdAt: string;
}

/** Un plan de acción en la pestaña Planes de acción (`GET /api/okr-kpi/planes-accion`). */
export interface PlanFila {
    id: string;
    /** Qué se va a hacer. */
    accion: string;
    causa: string | null;
    /** De la versión anterior del formulario (se muestra si existe). */
    accionCorrectiva: string | null;
    estado: EstadoPlan;
    prioridad: PrioridadPlan;
    responsable: Persona | null;
    creadoPor: string;
    /** AAAA-MM-DD. */
    fechaCompromiso: string | null;
    fechaCierre: string | null;
    resultado: string | null;
    avance: number;
    vencimiento: Vencimiento;
    /** Solo un plan cerrado: Pendiente hasta que se verifica. */
    eficacia: Eficacia | null;
    /** Cerrado sin verificar: lo que sugieren los períodos siguientes. */
    sugerencia: SugerenciaEficacia | null;
    kpi: {
        id: string;
        codigoKpi: string;
        nombre: string;
        esSgi: boolean;
        area: Referencia | null;
        sector: Referencia | null;
        sentido: Sentido;
        tipoValor: TipoValor;
        unidadMedida: string | null;
        valorObjetivo: number;
        valorMinimoAceptable: number | null;
        valorMaximoEsperado: number | null;
        frecuencia: Frecuencia;
        estadoCumplimiento: EstadoCumplimientoKpi | null;
    };
    /** El registro que originó el plan. */
    desvio: { registroId: string; clave: string; etiqueta: string; valor: number; estado: EstadoCumplimientoKpi; reemplazado: boolean } | null;
    ultimoComentario: { mensaje: string; autor: string; fecha: string } | null;
    comentarios: number;
    createdAt: string;
    updatedAt: string;
}

/** `GET /api/okr-kpi/planes-accion/:id`: el plan con su historia y sus verificaciones. */
export interface DetallePlan {
    plan: PlanFila;
    historia: { id: string; mensaje: string; autor: string; fecha: string }[];
    verificaciones: { id: string; fecha: string; eficaz: boolean; resultado: string; observaciones: string | null; responsable: string | null }[];
    /** Quien mira puede registrar avance (gestiona o es el responsable). */
    puedeAvanzar: boolean;
}

/** `GET /api/okr-kpi/kpi/:id`. */
export interface DetalleKpi {
    kpi: KpiFila;
    registros: RegistroFila[];
    planes: PlanFila[];
}

/** Un registro en "Registros" (`GET /api/okr-kpi/registros`), con su indicador. */
export interface RegistroConKpi extends RegistroFila {
    kpi: { id: string; codigoKpi: string; nombre: string; tipoValor: string; unidadMedida: string | null; okr: string | null; area: string | null };
}

// ── Carga masiva (fase 7) ───────────────────────────────────────────────

/** Un indicador en la planilla de carga. */
export interface KpiPlanilla {
    id: string;
    codigoKpi: string;
    nombre: string;
    okr: { id: string; codigoOkr: string; nombre: string } | null;
    area: Referencia | null;
    sector: Referencia | null;
    categoria: Referencia | null;
    responsableCarga: { id: string; nombreCompleto: string } | null;
    sentido: Sentido;
    tipoValor: TipoValor;
    unidadMedida: string | null;
    valorObjetivo: number;
    valorMinimoAceptable: number | null;
    valorMaximoEsperado: number | null;
    frecuencia: Frecuencia;
    automatico: boolean;
    dataset: { codigoDataset: string; nombre: string } | null;
}

/** Una fila de la planilla: un indicador en un período. */
export interface FilaPlanilla {
    /** `${kpiId}:${periodo}` */
    clave: string;
    kpi: KpiPlanilla;
    periodo: Periodo;
    /** Un período anterior al del mes, todavía sin registrar. */
    atrasado: boolean;
    /** El registro vigente del período (editarlo es reemplazarlo). */
    actual: { id: string; valor: number; usuario: string | null; fecha: string; origen: string; comentario: string | null } | null;
    /** El valor del período anterior. */
    anterior: { etiqueta: string; valor: number } | null;
}

/** `GET /api/okr-kpi/registros/planilla?mes=AAAA-MM`. */
export interface Planilla {
    mes: string;
    meses: { clave: string; etiqueta: string; enCurso: boolean }[];
    filas: FilaPlanilla[];
    /** Indicadores activos diarios o semanales: no entran en la carga mensual. */
    fueraDePlanilla: { id: string; codigoKpi: string; nombre: string; frecuencia: Frecuencia }[];
}

/** El resultado de cada fila de `POST /api/okr-kpi/registros/lote`. */
export interface ResultadoFilaLote {
    clave: string;
    resultado: 'guardado' | 'conflicto' | 'error';
    mensaje?: string;
    /** El registro nuevo (guardado). */
    registro?: { id: string; valor: number; usuario: string | null; fecha: string; origen: string };
    /** Reemplazó un valor. */
    reemplazo?: boolean;
    /** El valor que otra persona registró mientras tanto (conflicto). */
    conflicto?: { id: string; valor: number; usuario: string | null; fecha: string };
}

export interface ResultadoLote {
    guardados: number;
    conflictos: number;
    errores: number;
    filas: ResultadoFilaLote[];
}

/** Un dataset que puede usar un indicador automático (`/api/okr-kpi/fuentes`). */
export interface FuenteDataset {
    id: string;
    codigoDataset: string;
    nombre: string;
    categoria: string | null;
    estado: string;
    habilitado: boolean;
    ultimaEjecucion: string | null;
    /** La última ejecución falló. */
    conError: boolean;
    /** Columnas de la última ejecución (sin datos). */
    columnas: { nombre: string; tipo: string }[];
    programado: boolean;
    programacion: string;
    proxima: string | null;
    usaPeriodo: boolean;
}
