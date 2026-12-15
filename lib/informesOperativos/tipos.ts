/**
 * Informes operativos: tipos, criterios y helpers de período sin dependencias de servidor (los usan las pantallas y
 * la API). El cálculo está en lib/informesOperativos/calculo.ts. Documentación: docs/informes-operativos/.
 *
 * Regla general: cada indicador dice de dónde sale (`fuente`). Si no hay datos suficientes el valor es `null` y la
 * pantalla lo muestra como "información insuficiente" (gris), nunca como cero.
 */

export const TIPOS_INFORME = ['semanal', 'mensual'] as const;
export type TipoInforme = (typeof TIPOS_INFORME)[number];

export const ESTADOS_INFORME = ['borrador', 'generado', 'validado'] as const;
export type EstadoInforme = (typeof ESTADOS_INFORME)[number];

export const ESTADO_INFORME_INFO: Record<EstadoInforme, { label: string; tone: 'neutral' | 'info' | 'success'; ayuda: string }> = {
    borrador: { label: 'Borrador', tone: 'neutral', ayuda: 'Los datos se pueden recalcular y las conclusiones editar' },
    generado: { label: 'Generado', tone: 'info', ayuda: 'Datos congelados, listo para revisar y validar' },
    validado: { label: 'Validado', tone: 'success', ayuda: 'Definitivo: sellado y sin cambios aunque cambien los registros' },
};

export const ESQUEMA_VERSION = '1.0';

// ── Criterios ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Criterios con los que se clasifican obras y se calcula la productividad. Se guardan dentro de cada informe para
 * que un informe viejo se pueda leer con los criterios con los que se hizo.
 */
export interface CriteriosInforme {
    /** Horas de una jornada, para pasar días disponibles a horas. */
    jornadaHoras: number;
    /** Días hacia adelante (desde el fin del período) para considerar una obra "próxima a finalizar" o "a comenzar". */
    diasProximidad: number;
    /** Avance (tareas completadas sobre estimadas) desde el que una obra se considera próxima a finalizar. */
    avanceProximoFin: number;
    /** Horas medidas mínimas (en tareas con horas estimadas) para informar el rendimiento de una persona. */
    horasMinimasRendimiento: number;
    /** Tareas asignadas con vencimiento mínimas para informar el cumplimiento de una persona. */
    tareasMinimasCumplimiento: number;
    /** Rendimiento (horas estimadas ganadas / horas reales) a partir del cual se marca en verde y por debajo del cual en rojo. */
    rendimientoBueno: number;
    rendimientoBajo: number;
    /** Desvío de horas o materiales de una obra cerrada (fracción) que se marca en amarillo y en rojo. */
    desvioAtencion: number;
    desvioCritico: number;
    /** Días hacia adelante que cubre la proyección. */
    horizonteDias: number;
    /** Cantidad de períodos anteriores en la serie de evolución. */
    periodosSerie: number;
}

export function criteriosPorDefecto(tipo: TipoInforme): CriteriosInforme {
    return {
        jornadaHoras: 8,
        diasProximidad: tipo === 'semanal' ? 14 : 30,
        avanceProximoFin: 0.85,
        horasMinimasRendimiento: tipo === 'semanal' ? 8 : 24,
        tareasMinimasCumplimiento: 3,
        rendimientoBueno: 0.95,
        rendimientoBajo: 0.75,
        desvioAtencion: 0.1,
        desvioCritico: 0.25,
        horizonteDias: tipo === 'semanal' ? 14 : 28,
        periodosSerie: tipo === 'semanal' ? 8 : 6,
    };
}

// ── Datos del informe ────────────────────────────────────────────────────────────────────────────────────────────

export type Tono = 'success' | 'warning' | 'danger' | 'neutral';

export type ClasificacionObra = 'normal' | 'con_inconvenientes' | 'proxima_a_finalizar' | 'sin_actividad' | 'finalizada';

export const CLASIFICACION_OBRA_INFO: Record<ClasificacionObra, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info'; orden: number }> = {
    con_inconvenientes: { label: 'Con inconvenientes', tone: 'danger', orden: 1 },
    proxima_a_finalizar: { label: 'Próxima a finalizar', tone: 'warning', orden: 2 },
    normal: { label: 'En ejecución normal', tone: 'success', orden: 3 },
    finalizada: { label: 'Finalizada en el período', tone: 'info', orden: 4 },
    sin_actividad: { label: 'Sin actividad en el período', tone: 'neutral', orden: 5 },
};

export interface ConteosProduccion {
    obrasActivas: number;
    obrasConActividad: number;
    obrasIniciadas: number;
    obrasFinalizadas: number;
    otEjecutadas: number;
    osEmitidas: number;
    tareasCompletadas: number;
    horasTotales: number;
    horasEnObras: number;
}

export interface PuntoSerie extends ConteosProduccion {
    desde: string;
    hasta: string;
    etiqueta: string;
    /** Rendimiento global (horas estimadas de tareas completadas / horas reales en esas tareas); null sin datos. */
    rendimiento: number | null;
}

export interface ProduccionCliente {
    clienteId: string | null;
    cliente: string;
    obras: number;
    obrasConActividad: number;
    horas: number;
    otEjecutadas: number;
    osEmitidas: number;
    tareasCompletadas: number;
}

export interface Produccion extends ConteosProduccion {
    /** Obras activas al cierre del período que siguen en ejecución (no finalizadas). */
    obrasContinuan: number;
    horasExtra: number;
    horasDevolucion: number;
    /** Horas registradas sin proyecto (base, taller, administración). */
    horasSinProyecto: number;
    otAbiertasAlCierre: number;
    /** Horas certificadas en OT (ciclos firmados en el período): fuente distinta del registro de horas, no se suman. */
    horasCertificadasOt: number;
    porTipoProyecto: { tipo: string; obras: number; horas: number }[];
    anterior: ConteosProduccion;
    serie: PuntoSerie[];
    porCliente: ProduccionCliente[];
    /** Horas por OT (certificadas en los ciclos firmados del período). */
    horasPorOt: { id: string; numero: string; obra: string; cliente: string; horas: number; estado: string }[];
}

export interface ItemBitacora {
    fecha: string;
    categoria: string;
    texto: string;
    autor: string;
}

export interface MaterialObra {
    nombre: string;
    unidad: string;
    cantidad: number;
    /** Importe de referencia (precio de venta o costo de la OS, según `base`); null si no hay precio. */
    importe: number | null;
    origen: 'uso_proyecto' | 'orden_servicio' | 'orden_trabajo';
}

export interface ObraInforme {
    id: string;
    codigo: string | null;
    nombre: string;
    tipo: string;
    cliente: string;
    clienteId: string | null;
    estadoBase: string;
    /** Estado efectivo calculado (lib/proyectos/salud.ts) al momento de generar. */
    estadoActual: string;
    alertaMotivo: string | null;
    clasificacion: ClasificacionObra;
    motivos: string[];
    responsable: string | null;
    personal: { id: string; nombre: string; horas: number }[];
    asignados: string[];
    horas: number;
    horasExtra: number;
    horasDevolucion: number;
    horasAcumuladas: number;
    horasEstimadas: number;
    fechaInicio: string | null;
    fechaFin: string | null;
    inicioReal: string | null;
    tareasCompletadas: { descripcion: string; etiqueta: string | null; horasEstimadas: number }[];
    osEmitidas: { codigo: string; reporte: string }[];
    otEjecutadas: { numero: string; estado: string; tipoCierre: string | null }[];
    bitacora: ItemBitacora[];
    demoras: { cantidad: number; horas: number; motivos: string[] };
    materiales: MaterialObra[];
    /** Avance por tareas (horas estimadas completadas / totales). null si la obra no tiene tareas con horas. */
    avance: { actual: number | null; anterior: number | null; tareasTotales: number; tareasCompletadas: number };
    /** Consumo de horas reales sobre las estimadas al cierre del período (no es avance). */
    consumo: number | null;
}

export interface EmpleadoInforme {
    id: string;
    nombre: string;
    rol: string;
    posicion: string | null;
    activo: boolean;
    horas: number;
    horasEnObras: number;
    horasSinProyecto: number;
    horasExtra: number;
    horasDevolucion: number;
    diasTrabajados: number;
    diasVacaciones: number;
    diasLicencia: number;
    faltas: number;
    llegadasTarde: number;
    horasDisponibles: number;
    /** Horas en obras / horas disponibles. null si no tuvo horas disponibles. */
    utilizacion: number | null;
    asignado: boolean;
    obras: { id: string; nombre: string; horas: number }[];
    otEjecutadas: number;
    otResponsable: number;
    osEmitidas: number;
    tareasCompletadas: number;
    horasEstimadasCompletadas: number;
    cumplimiento: { asignadas: number; aTiempo: number; tarde: number; vencidas: number; porcentaje: number | null };
    rendimiento: {
        /** Horas estimadas "ganadas" (parte de las horas estimadas de las tareas completadas, según su participación). */
        horasGanadas: number;
        /** Horas reales de la persona en esas tareas. */
        horasMedidas: number;
        valor: number | null;
        /** Horas medidas / horas en obras: qué parte de su trabajo se pudo medir. */
        cobertura: number | null;
        porEtiqueta: { etiqueta: string; horasGanadas: number; horasMedidas: number; valor: number | null }[];
    };
    /** Participación en las horas de obra y en las horas ganadas del total de HDB. */
    participacionHoras: number | null;
    participacionProduccion: number | null;
    anterior: { horas: number; otEjecutadas: number; osEmitidas: number; tareasCompletadas: number; rendimiento: number | null };
}

export interface Personal {
    totalDisponible: number;
    activosEnPeriodo: number;
    asignadosAObras: number;
    sinAsignacion: number;
    horasTotales: number;
    horasDisponibles: number;
    utilizacion: number | null;
    empleados: EmpleadoInforme[];
    distribucionPorObra: { obraId: string; obra: string; personas: number; horas: number }[];
}

export interface Productividad {
    horasTotales: number;
    horasEnObras: number;
    otEjecutadas: number;
    osEmitidas: number;
    tareasCompletadas: number;
    obrasFinalizadas: number;
    rendimiento: number | null;
    horasMedidas: number;
    horasGanadas: number;
    cobertura: number | null;
    rendimientoAnterior: number | null;
    porEtiqueta: { etiqueta: string; tareas: number; horasEstimadas: number; horasReales: number; valor: number | null }[];
}

export interface MaterialCierre {
    descripcion: string;
    codigo: string | null;
    unidad: string;
    cantidadPrevista: number | null;
    cantidadUsada: number;
    importePrevisto: number | null;
    importeReal: number | null;
}

export interface ObraCerrada {
    id: string;
    codigo: string | null;
    nombre: string;
    cliente: string;
    tipo: string;
    responsable: string | null;
    personal: { nombre: string; horas: number }[];
    fechaInicioPrevista: string | null;
    inicioReal: string | null;
    fechaFin: string | null;
    finPrevisto: string | null;
    duracionDias: number | null;
    /** Días de diferencia entre el fin real y el previsto (positivo = tarde). null sin fecha comprometida. */
    diasDesvioPlazo: number | null;
    horasEstimadas: number | null;
    horasReales: number;
    horasDevolucion: number;
    desvioHoras: number | null;
    desvioHorasPct: number | null;
    finalizadaConPendientes: boolean;
    materiales: {
        fuente: 'presupuesto' | 'provision' | 'ninguna';
        filas: MaterialCierre[];
        importePrevisto: number | null;
        importeReal: number | null;
        desvioPct: number | null;
    };
    costos: {
        fuente: 'presupuesto' | 'ninguna';
        presupuestado: number | null;
        real: number | null;
        desvioPct: number | null;
        nota: string | null;
    };
}

export interface ObraProyeccion {
    id: string;
    codigo: string | null;
    nombre: string;
    cliente: string;
    fecha: string | null;
    horasPendientes: number | null;
    tareasPendientes: number;
}

export interface Proyeccion {
    desde: string;
    hasta: string;
    diasHabiles: number;
    confirmados: {
        obrasContinuan: ObraProyeccion[];
        tareasPendientes: number;
        horasPendientes: number;
        otAbiertas: { numero: string; obra: string; cliente: string; estado: string; responsable: string }[];
        horasPlanificadas: number;
        asignacionesPlanificadas: number;
        obrasAComenzar: ObraProyeccion[];
        obrasAFinalizar: ObraProyeccion[];
    };
    estimaciones: {
        horasRequeridas: number | null;
        personasRequeridas: number | null;
        capacidadHoras: number;
        personasDisponibles: number;
        obrasSinDatos: string[];
        detalle: { obra: string; horasPendientes: number; diasRestantes: number; horasEnHorizonte: number; personasDia: number }[];
    };
    alertas: { tipo: string; mensaje: string; tono: Tono }[];
    conflictos: { persona: string; fecha: string; detalle: string }[];
}

export interface ReferenciaSemanal {
    id: string;
    etiqueta: string;
    estado: string;
    resumenEjecutivo: string | null;
    conclusiones: string | null;
}

export interface AvisoDatos {
    nivel: 'info' | 'atencion';
    mensaje: string;
}

export interface DatosInforme {
    esquema: string;
    tipo: TipoInforme;
    periodo: { desde: string; hasta: string; etiqueta: string; diasHabiles: number };
    anterior: { desde: string; hasta: string; etiqueta: string };
    calculadoEn: string;
    criterios: CriteriosInforme;
    produccion: Produccion;
    obras: ObraInforme[];
    personal: Personal;
    productividad: Productividad;
    obrasCerradas: ObraCerrada[];
    proyeccion: Proyeccion;
    /** Solo en el mensual: informes semanales del mes, con sus conclusiones tal como se guardaron. */
    semanas: ReferenciaSemanal[];
    avisos: AvisoDatos[];
}

/** KPI principales guardados aparte para listar y comparar sin leer `datos`. */
export interface ResumenInforme {
    horasTotales: number;
    horasEnObras: number;
    obrasConActividad: number;
    obrasActivas: number;
    obrasIniciadas: number;
    obrasFinalizadas: number;
    otEjecutadas: number;
    osEmitidas: number;
    tareasCompletadas: number;
    personalActivo: number;
    utilizacion: number | null;
    rendimiento: number | null;
    obrasConInconvenientes: number;
}

export function resumenDe(d: DatosInforme): ResumenInforme {
    return {
        horasTotales: d.produccion.horasTotales,
        horasEnObras: d.produccion.horasEnObras,
        obrasConActividad: d.produccion.obrasConActividad,
        obrasActivas: d.produccion.obrasActivas,
        obrasIniciadas: d.produccion.obrasIniciadas,
        obrasFinalizadas: d.produccion.obrasFinalizadas,
        otEjecutadas: d.produccion.otEjecutadas,
        osEmitidas: d.produccion.osEmitidas,
        tareasCompletadas: d.produccion.tareasCompletadas,
        personalActivo: d.personal.activosEnPeriodo,
        utilizacion: d.personal.utilizacion,
        rendimiento: d.productividad.rendimiento,
        obrasConInconvenientes: d.obras.filter((o) => o.clasificacion === 'con_inconvenientes').length,
    };
}

export const INDICADORES_RESUMEN: { id: keyof ResumenInforme; label: string; formato: 'horas' | 'numero' | 'porcentaje'; mejorSiSube: boolean | null }[] = [
    { id: 'horasTotales', label: 'Horas registradas', formato: 'horas', mejorSiSube: null },
    { id: 'horasEnObras', label: 'Horas en obras', formato: 'horas', mejorSiSube: null },
    { id: 'obrasConActividad', label: 'Obras con actividad', formato: 'numero', mejorSiSube: null },
    { id: 'obrasIniciadas', label: 'Obras iniciadas', formato: 'numero', mejorSiSube: null },
    { id: 'obrasFinalizadas', label: 'Obras finalizadas', formato: 'numero', mejorSiSube: true },
    { id: 'otEjecutadas', label: 'OT ejecutadas', formato: 'numero', mejorSiSube: true },
    { id: 'osEmitidas', label: 'OS emitidas', formato: 'numero', mejorSiSube: true },
    { id: 'tareasCompletadas', label: 'Tareas de obra completadas', formato: 'numero', mejorSiSube: true },
    { id: 'personalActivo', label: 'Personal activo', formato: 'numero', mejorSiSube: null },
    { id: 'utilizacion', label: 'Utilización del personal', formato: 'porcentaje', mejorSiSube: true },
    { id: 'rendimiento', label: 'Rendimiento (estimado / real)', formato: 'porcentaje', mejorSiSube: true },
    { id: 'obrasConInconvenientes', label: 'Obras con inconvenientes', formato: 'numero', mejorSiSube: false },
];

// ── Períodos ─────────────────────────────────────────────────────────────────────────────────────────────────────

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

export function esFechaISO(s: unknown): s is string {
    if (typeof s !== 'string' || !FECHA_RE.test(s)) return false;
    const d = new Date(`${s}T12:00:00Z`);
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function sumarDiasISO(fecha: string, dias: number): string {
    const d = new Date(`${fecha}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
}

export function diasEntreISO(desde: string, hasta: string): number {
    return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);
}

export function esHabil(fecha: string): boolean {
    const d = new Date(`${fecha}T12:00:00Z`).getUTCDay();
    return d !== 0 && d !== 6;
}

export function diasHabilesEntre(desde: string, hasta: string): number {
    let n = 0;
    for (let f = desde; f <= hasta; f = sumarDiasISO(f, 1)) if (esHabil(f)) n++;
    return n;
}

/** Fecha de hoy en Argentina (UTC-3), como las fechas YYYY-MM-DD del sistema. */
export function hoyAR(): string {
    return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

export const fechaCorta = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
export const fechaLarga = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');

/** Número de semana ISO 8601. */
export function semanaISO(fecha: string): { anio: number; semana: number } {
    const [y, m, dd] = fecha.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1, dd));
    const diaSemana = d.getUTCDay() || 7; // lunes = 1 … domingo = 7
    d.setUTCDate(d.getUTCDate() + 4 - diaSemana); // jueves de la semana
    const anio = d.getUTCFullYear();
    const inicioAnio = Date.UTC(anio, 0, 1);
    const semana = Math.ceil(((d.getTime() - inicioAnio) / 86_400_000 + 1) / 7);
    return { anio, semana };
}

export interface Periodo {
    tipo: TipoInforme;
    desde: string;
    hasta: string;
    etiqueta: string;
}

/** Período que contiene la fecha: semana de lunes a domingo, o mes calendario. */
export function periodoDe(tipo: TipoInforme, fecha: string): Periodo {
    if (tipo === 'semanal') {
        const dia = (new Date(`${fecha}T12:00:00Z`).getUTCDay() + 6) % 7;
        const desde = sumarDiasISO(fecha, -dia);
        const hasta = sumarDiasISO(desde, 6);
        const { semana } = semanaISO(desde);
        return { tipo, desde, hasta, etiqueta: `Semana ${semana} · ${fechaCorta(desde)} al ${fechaLarga(hasta)}` };
    }
    const [a, m] = fecha.split('-').map(Number);
    const desde = `${a}-${String(m).padStart(2, '0')}-01`;
    const ultimo = new Date(Date.UTC(a, m, 0, 12)).toISOString().slice(0, 10);
    return { tipo, desde, hasta: ultimo, etiqueta: `${MESES[m - 1]} ${a}` };
}

export function periodoAnterior(p: Periodo): Periodo {
    return periodoDe(p.tipo, sumarDiasISO(p.desde, -1));
}

export function periodoSiguiente(p: Periodo): Periodo {
    return periodoDe(p.tipo, sumarDiasISO(p.hasta, 1));
}

/** Últimos `n` períodos que terminan en `p` (incluido), del más viejo al más nuevo. */
export function serieDePeriodos(p: Periodo, n: number): Periodo[] {
    const out: Periodo[] = [p];
    while (out.length < n) out.unshift(periodoAnterior(out[0]));
    return out;
}

// ── Formato y semáforos ──────────────────────────────────────────────────────────────────────────────────────────

export const r1 = (n: number) => Math.round(n * 10) / 10;
export const r2 = (n: number) => (isFinite(n) ? Math.round(n * 100) / 100 : 0);

export function fmtHoras(n: number | null | undefined): string {
    if (n === null || n === undefined) return '—';
    return `${r1(n).toLocaleString('es-AR')} h`;
}

export function fmtPct(n: number | null | undefined, decimales = 0): string {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: decimales, minimumFractionDigits: decimales })} %`;
}

export function fmtNum(n: number | null | undefined): string {
    if (n === null || n === undefined) return '—';
    return r1(n).toLocaleString('es-AR');
}

export function fmtMoneda(n: number | null | undefined): string {
    if (n === null || n === undefined) return '—';
    return n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
}

/** Variación relativa entre dos valores; null si no se puede calcular (anterior en cero o sin dato). */
export function variacion(actual: number | null | undefined, anterior: number | null | undefined): number | null {
    if (actual === null || actual === undefined || anterior === null || anterior === undefined || anterior === 0) return null;
    return (actual - anterior) / anterior;
}

export function tonoRendimiento(v: number | null, c: CriteriosInforme): Tono {
    if (v === null) return 'neutral';
    if (v >= c.rendimientoBueno) return 'success';
    if (v < c.rendimientoBajo) return 'danger';
    return 'warning';
}

/** Desvío positivo = se consumió más de lo previsto. */
export function tonoDesvio(desvio: number | null, c: CriteriosInforme): Tono {
    if (desvio === null) return 'neutral';
    if (desvio >= c.desvioCritico) return 'danger';
    if (desvio >= c.desvioAtencion) return 'warning';
    return 'success';
}

export function tonoCumplimiento(v: number | null): Tono {
    if (v === null) return 'neutral';
    if (v >= 0.9) return 'success';
    if (v >= 0.7) return 'warning';
    return 'danger';
}
