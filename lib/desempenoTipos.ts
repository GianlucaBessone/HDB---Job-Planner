/**
 * Desempeño del personal: tipos, etiquetas y reglas de visibilidad sin dependencias de servidor (los usan las
 * pantallas y la API). Documentación: docs/rrhh/DESEMPENO.md.
 */

export const TIPOS_REGISTRO = ['informe', 'llamado_atencion', 'nota'] as const;
export type TipoRegistro = (typeof TIPOS_REGISTRO)[number];

export const TIPO_REGISTRO_INFO: Record<TipoRegistro, { label: string; corto: string; tone: 'brand' | 'danger' | 'info' }> = {
    informe: { label: 'Informe de desempeño', corto: 'Informe', tone: 'brand' },
    llamado_atencion: { label: 'Llamado de atención', corto: 'Llamado de atención', tone: 'danger' },
    nota: { label: 'Nota de RRHH', corto: 'Nota de RRHH', tone: 'info' },
};

export const VISIBILIDADES = ['interno', 'compartido'] as const;
export type Visibilidad = (typeof VISIBILIDADES)[number];

export const VISIBILIDAD_INFO: Record<Visibilidad, { label: string; ayuda: string }> = {
    interno: { label: 'Interno', ayuda: 'Solo supervisión, RRHH y administración' },
    compartido: { label: 'Compartido con la persona', ayuda: 'La persona lo ve en su ficha' },
};

export const GRAVEDADES = ['leve', 'moderada', 'grave'] as const;
export type Gravedad = (typeof GRAVEDADES)[number];
export const GRAVEDAD_INFO: Record<Gravedad, { label: string; tone: 'warning' | 'danger' | 'neutral' }> = {
    leve: { label: 'Leve', tone: 'neutral' },
    moderada: { label: 'Moderada', tone: 'warning' },
    grave: { label: 'Grave', tone: 'danger' },
};

/** Los llamados de atención siempre los ve la persona; informes y notas, solo si se comparten. */
export function visibleParaLaPersona(r: { tipo: string; visibilidad: string }): boolean {
    return r.tipo === 'llamado_atencion' || r.visibilidad === 'compartido';
}

/** Criterios que puntúa quien evalúa (1 a 5). La IA los usa junto con los datos del período. */
export const CRITERIOS = [
    { id: 'asistencia', label: 'Asistencia y puntualidad' },
    { id: 'calidad', label: 'Calidad del trabajo' },
    { id: 'productividad', label: 'Productividad y cumplimiento de plazos' },
    { id: 'seguridad', label: 'Seguridad y uso de EPP' },
    { id: 'equipo', label: 'Trabajo en equipo y comunicación' },
    { id: 'iniciativa', label: 'Iniciativa y compromiso' },
] as const;
export type CriterioId = (typeof CRITERIOS)[number]['id'];

export const CALIFICACION_INFO: Record<number, { label: string; tone: 'danger' | 'warning' | 'neutral' | 'success' | 'info' }> = {
    1: { label: 'Insatisfactorio', tone: 'danger' },
    2: { label: 'Por debajo de lo esperado', tone: 'warning' },
    3: { label: 'Cumple lo esperado', tone: 'neutral' },
    4: { label: 'Supera lo esperado', tone: 'info' },
    5: { label: 'Sobresaliente', tone: 'success' },
};

/** Mismo límite y formatos que los documentos del legajo (PDF o imagen escaneada). */
export { ARCHIVO_LEGAJO_MAX_BYTES as ARCHIVO_DESEMPENO_MAX_BYTES } from '@/lib/legajoTipos';

// ── Datos del período ───────────────────────────────────────────────────────────────────────────────

export interface ParametrosInforme {
    desde: string; // YYYY-MM-DD
    hasta: string; // YYYY-MM-DD
    /** Hora de entrada de referencia para contar llegadas tarde (HH:mm). */
    horaEntrada: string;
    /** Minutos de tolerancia antes de contar una llegada tarde. */
    toleranciaMin: number;
}

export interface MetricasDesempeno {
    parametros: ParametrosInforme;
    /** Días hábiles (lunes a viernes) del período, sin contar vacaciones. */
    diasHabiles: number;
    horas: {
        total: number;
        extra: number;
        diasTrabajados: number;
        promedioPorDia: number;
        porMes: { mes: string; horas: number }[];
    };
    ausencias: {
        faltas: number;
        carpetasMedicas: number;
        otras: { causa: string; dias: number }[];
        fechasFaltas: string[];
        fechasCarpetas: string[];
    };
    puntualidad: {
        /** Días con hora de ingreso conocida. */
        diasConIngreso: number;
        llegadasTarde: number;
        /** De ellas, las que marcó quien revisó el control horario (falta en informes anteriores a esa función). */
        marcadas?: number;
        minutosPromedioTarde: number;
        /** origen: 'marcada' en el control horario o 'estimada' contra la hora de entrada de referencia. */
        fechas: { fecha: string; ingreso: string; minutos: number; origen?: 'marcada' | 'estimada' }[];
    };
    proyectos: { nombre: string; codigo: string | null; horas: number; dias: number }[];
    tareas: { asignadas: number; completadas: number; aTiempo: number; vencidasSinCompletar: number };
    formacion: {
        capacitacionesAprobadas: number;
        capacitacionesReprobadas: number;
        capacitacionesPendientes: number;
        puntajePromedio: number | null;
        competenciasVigentes: number;
        competenciasVencidas: number;
    };
    vacaciones: { dias: number };
    viajes: number;
    sugerencias: number;
    llamadosAtencion: { total: number; graves: number; titulos: string[] };
    fichadasObservadas: number;
}

// ── Análisis ────────────────────────────────────────────────────────────────────────────────────────

export interface AccionPlanMejora {
    objetivo: string;
    acciones: string[];
    indicador: string;
    plazo: string;
    responsable: string;
}

export interface CambioDesempeno {
    aspecto: string;
    antes: string;
    ahora: string;
    tendencia: 'mejora' | 'estable' | 'empeora';
}

export interface AnalisisDesempeno {
    resumen: string;
    fortalezas: string[];
    aspectosAMejorar: string[];
    alertas: string[];
    calificacionSugerida: number | null;
    planMejora: AccionPlanMejora[];
    comparacion: {
        tendencia: 'mejora' | 'estable' | 'empeora' | 'mixta' | 'sin_anterior';
        resumen: string;
        cambios: CambioDesempeno[];
    };
}

export const TENDENCIA_INFO: Record<AnalisisDesempeno['comparacion']['tendencia'], { label: string; tone: 'success' | 'neutral' | 'danger' | 'warning' }> = {
    mejora: { label: 'Mejoró', tone: 'success' },
    estable: { label: 'Estable', tone: 'neutral' },
    empeora: { label: 'Empeoró', tone: 'danger' },
    mixta: { label: 'Cambios mixtos', tone: 'warning' },
    sin_anterior: { label: 'Primer informe', tone: 'neutral' },
};

export function analisisVacio(): AnalisisDesempeno {
    return {
        resumen: '',
        fortalezas: [],
        aspectosAMejorar: [],
        alertas: [],
        calificacionSugerida: null,
        planMejora: [],
        comparacion: { tendencia: 'sin_anterior', resumen: '', cambios: [] },
    };
}

// ── Registro ────────────────────────────────────────────────────────────────────────────────────────

export interface RegistroDesempeno {
    id: string;
    tipo: TipoRegistro;
    titulo: string;
    fecha: string;
    visibilidad: Visibilidad;
    contenido: string | null;
    gravedad: Gravedad | null;
    periodoDesde: string | null;
    periodoHasta: string | null;
    calificacion: number | null;
    criterios: { id: string; puntaje: number }[];
    metricas: MetricasDesempeno | null;
    analisis: AnalisisDesempeno | null;
    analizadoConIa: boolean;
    informeAnteriorId: string | null;
    archivoNombre: string | null;
    archivoTipo: string | null;
    tieneArchivo: boolean;
    conocidoAt: string | null;
    creadoPorNombre: string | null;
    actualizadoPorNombre: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface HistorialDesempeno {
    registros: RegistroDesempeno[];
    /** Quien mira puede crear, editar y borrar. */
    gestiona: boolean;
    /** Es la propia persona: solo ve lo compartido y los llamados de atención. */
    propia: boolean;
    /** El almacenamiento de archivos está configurado. */
    adjuntos: boolean;
}

/** Fecha de hoy en Argentina (YYYY-MM-DD). */
export const hoyArgentina = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

export function sumarMeses(iso: string, meses: number): string {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + meses);
    return d.toISOString().slice(0, 10);
}
