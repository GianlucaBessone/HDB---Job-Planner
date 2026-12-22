/**
 * Control horario: cruce por operador y día entre el registro de tiempos
 * (carga manual), la fichada GPS y la jornada controlada por un supervisor
 * (horario, horas normales y extra, novedad y llegada tarde).
 * Lo usan la API (/api/control-horario), la vista, el informe impreso y el Excel de liquidación.
 */

// Los roles habilitados se declaran en lib/viewAccess.ts.
export { CONTROL_HORARIO_ROLES, canUseControlHorario } from '@/lib/viewAccess';

/** Jornada de trabajo: horas que se proponen para pagar una carpeta médica, vacaciones o licencia paga. */
export const JORNADA_HORAS = 9;

/** Diferencia de horas a partir de la cual se marca la fila (15 min o más). */
export const TOLERANCIA_HORAS = 0.25;
/** Diferencia de horario (ingreso o egreso) a partir de la cual se marca (15 min o más: registro 07:00, GPS 07:15). */
export const TOLERANCIA_MINUTOS = 15;

/** Un registro de tiempos o una fichada GPS del día, tal como se cargó. */
export interface TramoDia {
    ingreso: string | null;
    /** null: fichada sin cierre (o registro sin egreso). */
    egreso: string | null;
    horas: number;
    proyecto: string | null;
    /** Proyecto del registro o de la fichada (null: base / empresa o causa sin proyecto). */
    projectId?: string | null;
    codigoProyecto?: string | null;
    cliente?: string | null;
    extra?: boolean;
}

// ── Novedades ────────────────────────────────────────────────────────

export type NovedadTipo = 'falta' | 'permiso' | 'carpeta_medica' | 'vacaciones' | 'licencia_paga';

export const NOVEDAD_TIPOS: NovedadTipo[] = ['falta', 'permiso', 'carpeta_medica', 'vacaciones', 'licencia_paga'];

export const NOVEDAD_INFO: Record<NovedadTipo, { label: string; plural: string; pagable: boolean; tone: 'danger' | 'warning' | 'info' | 'brand' | 'neutral' }> = {
    falta: { label: 'Falta', plural: 'Faltas', pagable: false, tone: 'danger' },
    permiso: { label: 'Permiso', plural: 'Permisos', pagable: false, tone: 'warning' },
    carpeta_medica: { label: 'Carpeta médica', plural: 'Carpetas médicas', pagable: true, tone: 'info' },
    vacaciones: { label: 'Vacaciones', plural: 'Vacaciones', pagable: true, tone: 'brand' },
    licencia_paga: { label: 'Licencia paga', plural: 'Licencias pagas', pagable: true, tone: 'neutral' },
};

export const esNovedadTipo = (v: unknown): v is NovedadTipo => typeof v === 'string' && (NOVEDAD_TIPOS as string[]).includes(v);

/**
 * Causa del registro de tiempos que es una novedad (no trabajo). "Administrativo" y otras causas
 * cuentan como horas trabajadas sin proyecto.
 */
export function causaANovedad(causa: string | null | undefined): NovedadTipo | null {
    if (!causa) return null;
    const c = causa.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    if (c.startsWith('falta') || c.includes('ausen')) return 'falta';
    if (c.startsWith('permiso')) return 'permiso';
    if (c.includes('carpeta') || c.includes('medic') || c.includes('enferm')) return 'carpeta_medica';
    if (c.includes('vacacion')) return 'vacaciones';
    if (c.includes('licencia')) return 'licencia_paga';
    return null;
}

export function esFinDeSemana(fecha: string): boolean {
    const d = new Date(`${fecha}T12:00:00`);
    return d.getDay() === 0 || d.getDay() === 6;
}

/** Horas pagables que se proponen para una novedad: la jornada en un día hábil, 0 el fin de semana o si no se paga. */
export function horasNovedadPorDefecto(tipo: NovedadTipo, fecha: string): number {
    if (!NOVEDAD_INFO[tipo].pagable) return 0;
    return esFinDeSemana(fecha) ? 0 : JORNADA_HORAS;
}

/** Registro con causa que es una novedad (falta, permiso, carpeta médica…), tal como lo cargó el operario. */
export interface NovedadRegistro {
    causa: string;
    tipo: NovedadTipo;
    horas: number;
}

/** Novedad guardada por quien controla (tabla ControlHorarioNovedad). */
export interface NovedadDia {
    tipo: NovedadTipo;
    horasPagables: number;
    observacion: string | null;
    marcadoPorNombre: string | null;
    updatedAt: string;
}

/** Tramo de un ajuste (jornada cortada: uno por bloque trabajado). */
export interface TramoHorario {
    ingreso: string;
    egreso: string;
}

export interface RegistroDia {
    /** Primer ingreso y último egreso de los registros de trabajo (sin las novedades). */
    ingreso: string | null;
    egreso: string | null;
    /** Horas trabajadas registradas (normales + extra), sin las novedades. */
    horas: number;
    horasExtra: number;
    registros: number;
    /** Causas de trabajo sin proyecto (por ejemplo "Administrativo"). */
    causas: string[];
    /** Registros con causa de novedad (falta, permiso, carpeta médica…): no son horas trabajadas. */
    novedades?: NovedadRegistro[];
    /** Cada registro del día por separado, ordenados por ingreso. */
    tramos: TramoDia[];
}

export interface GpsDia {
    ingreso: string | null;
    egreso: string | null;
    horas: number;
    fichadas: number;
    /** Hay al menos una fichada sin egreso. */
    abierta: boolean;
    /** Cada fichada del día por separado, ordenadas por ingreso. */
    tramos: TramoDia[];
}

export interface AjusteDia {
    /** Ingreso del primer tramo. */
    horaIngreso: string;
    /** Egreso del último tramo. */
    horaEgreso: string;
    /** Suma de las horas de los tramos (sin el corte). */
    horas: number;
    /** Tramos de una jornada cortada; null o vacío: un solo tramo de horaIngreso a horaEgreso. */
    tramos?: TramoHorario[] | null;
    /** Horas extra controladas (parte de `horas`); null: ajuste viejo, valen las extra del registro. */
    horasExtra?: number | null;
    observacion: string | null;
    ajustadoPorNombre: string | null;
    updatedAt: string;
}

/** Llegada tarde marcada por quien revisa (tabla LlegadaTarde). */
export interface LlegadaTardeDia {
    horaEsperada: string;
    horaLlegada: string;
    minutos: number;
    observacion: string | null;
    marcadoPorNombre: string | null;
    updatedAt: string;
}

export interface ControlHorarioRow {
    key: string;
    operatorId: string;
    operatorName: string;
    fecha: string;
    proyectos: string[];
    registro: RegistroDia | null;
    gps: GpsDia | null;
    ajuste: AjusteDia | null;
    llegadaTarde?: LlegadaTardeDia | null;
    /** Novedad guardada por quien controla. */
    novedad?: NovedadDia | null;
    /** El día está dentro de un período de vacaciones cargado. */
    vacaciones?: boolean;
}

export type EstadoControl = 'ok' | 'diferencia' | 'sin_gps' | 'sin_registro' | 'gps_abierta';

export const ESTADO_LABEL: Record<EstadoControl, string> = {
    ok: 'Coincide',
    diferencia: 'Diferencia',
    sin_gps: 'Sin fichada',
    sin_registro: 'Sin registro',
    gps_abierta: 'Fichada sin cierre',
};

// ── Horas ────────────────────────────────────────────────────────────

export function toMinutes(hhmm: string | null | undefined): number | null {
    if (!hhmm) return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
}

/** Horas exactas entre dos horarios; si el egreso es menor, cruza la medianoche. */
export function horasEntre(ingreso: string | null | undefined, egreso: string | null | undefined): number {
    const a = toMinutes(ingreso);
    const b = toMinutes(egreso);
    if (a === null || b === null) return 0;
    let diff = b - a;
    if (diff < 0) diff += 24 * 60;
    return round2(diff / 60);
}

export function round2(n: number): number {
    return Math.round(n * 100) / 100;
}

/** Diferencia en minutos entre dos horarios (b − a), o null si falta alguno. */
export function minutosEntre(a: string | null | undefined, b: string | null | undefined): number | null {
    const ma = toMinutes(a);
    const mb = toMinutes(b);
    if (ma === null || mb === null) return null;
    return mb - ma;
}

// ── Tramos y jornada cortada ─────────────────────────────────────────

/** Tramos del ajuste: los guardados o, si no hay, uno solo de ingreso a egreso. */
export function tramosAjuste(ajuste: AjusteDia | null | undefined): TramoHorario[] {
    if (!ajuste) return [];
    if (ajuste.tramos && ajuste.tramos.length > 0) return ajuste.tramos;
    return [{ ingreso: ajuste.horaIngreso, egreso: ajuste.horaEgreso }];
}

/** Suma de horas de los tramos (cada uno puede cruzar la medianoche). */
export function horasTramos(tramos: TramoHorario[]): number {
    return round2(tramos.reduce((acc, t) => acc + horasEntre(t.ingreso, t.egreso), 0));
}

/**
 * Valida los tramos de un ajuste: horarios completos, ingreso ≠ egreso, en orden y sin superponerse.
 * Solo el último tramo puede cruzar la medianoche. Devuelve el error o null.
 */
export function validarTramos(tramos: TramoHorario[]): string | null {
    if (tramos.length === 0) return 'Cargá al menos un tramo';
    let previo: number | null = null;
    for (let i = 0; i < tramos.length; i++) {
        const a = toMinutes(tramos[i].ingreso);
        const b = toMinutes(tramos[i].egreso);
        const n = tramos.length > 1 ? ` (tramo ${i + 1})` : '';
        if (a === null || b === null) return `Completá ingreso y egreso${n}`;
        if (a === b) return `El ingreso y el egreso no pueden ser iguales${n}`;
        if (previo !== null && a < previo) return `El tramo ${i + 1} empieza antes de que termine el anterior`;
        if (b < a && i < tramos.length - 1) return 'Solo el último tramo puede pasar la medianoche';
        previo = b;
    }
    return null;
}

export interface Bloque {
    ingreso: string;
    egreso: string | null;
}

/**
 * Une los tramos contiguos o superpuestos (por ejemplo dos registros 08:00–12:00 y 12:00–17:00 en distintos
 * proyectos) para quedarse con los bloques reales de trabajo: más de un bloque es una jornada cortada.
 */
export function bloques(tramos: { ingreso: string | null; egreso: string | null }[]): Bloque[] {
    const orden = tramos
        .filter(t => toMinutes(t.ingreso) !== null)
        .sort((x, y) => toMinutes(x.ingreso)! - toMinutes(y.ingreso)!);
    const out: Bloque[] = [];
    for (const t of orden) {
        const ult = out[out.length - 1];
        const ini = toMinutes(t.ingreso)!;
        const finUlt = ult ? toMinutes(ult.egreso) : null;
        if (ult && (ult.egreso === null || (finUlt !== null && ini <= finUlt))) {
            // Se superpone o es contiguo: extiende el bloque
            if (ult.egreso !== null) {
                const fin = toMinutes(t.egreso);
                if (t.egreso === null) ult.egreso = null;
                else if (fin !== null && finUlt !== null && fin > finUlt) ult.egreso = t.egreso;
            }
            continue;
        }
        out.push({ ingreso: t.ingreso!, egreso: t.egreso });
    }
    return out;
}

/** "08:00 – 12:00 / 14:00 – 18:00". */
export function formatTramos(tramos: { ingreso: string | null; egreso: string | null }[], abierta = false): string {
    if (tramos.length === 0) return '—';
    return tramos.map(t => formatRango(t.ingreso, t.egreso, abierta && !t.egreso)).join(' / ');
}

// ── Evaluación de una fila ───────────────────────────────────────────

export interface EvaluacionFila {
    estado: EstadoControl;
    /** Horas GPS − horas registro (null si falta alguna de las dos fuentes). */
    diferencia: number | null;
    /** El ingreso GPS difiere del registro más que la tolerancia. */
    ingresoDifiere: boolean;
    /** El egreso GPS difiere del registro más que la tolerancia. */
    egresoDifiere: boolean;
    /** Horas que valen para el día: las del ajuste si existe, si no las del registro. */
    horasFinales: number;
    /** Ajuste − registro (null si no hay ajuste). */
    diferenciaAjuste: number | null;
    /** La fila tiene alguna diferencia a revisar. */
    conDiferencia: boolean;
    /** Minutos que la fichada GPS entró después del ingreso registrado (null si no fue después o falta un dato). */
    minutosTarde: number | null;
    /** La fichada GPS entró 15 minutos o más después del ingreso registrado: quien revisa puede marcar llegada tarde. */
    llegadaTardePosible: boolean;
    /** El registro tiene más de un bloque de trabajo (jornada cortada). */
    jornadaCortada: boolean;
    /** Jornada cortada con la misma cantidad de bloques en registro y GPS: el horario del corte difiere 15 min o más. */
    corteDifiere: boolean;
    /** Horarios de la fichada GPS que difieren del registro (para resaltarlos en cada fichada). */
    gpsMarcado: { ingresos: string[]; egresos: string[] };
}

/** Registro de trabajo del día (null si solo hay novedades cargadas, como una carpeta médica). */
export function registroTrabajo(row: ControlHorarioRow): RegistroDia | null {
    const r = row.registro;
    return r && (r.tramos.length > 0 || r.horas > 0) ? r : null;
}

export function evaluarFila(row: ControlHorarioRow): EvaluacionFila {
    const { gps, ajuste } = row;
    const registro = registroTrabajo(row);
    // Una novedad del registro (carpeta médica, falta…) sin fichada no es una diferencia
    let estado: EstadoControl = 'ok';
    let diferencia: number | null = null;
    let ingresoDifiere = false;
    let egresoDifiere = false;
    let corteDifiere = false;
    const gpsMarcado: { ingresos: string[]; egresos: string[] } = { ingresos: [], egresos: [] };
    const bloquesRegistro = registro ? bloques(registro.tramos ?? []) : [];

    const soloNovedad = !registro && !!row.registro?.novedades?.length;
    if (registro && !gps) estado = 'sin_gps';
    else if (soloNovedad && !gps) estado = 'ok';
    else if (!registro && gps) estado = gps.abierta ? 'gps_abierta' : 'sin_registro';
    else if (registro && gps) {
        if (gps.abierta) estado = 'gps_abierta';
        // Con una fichada sin cierre las horas GPS están incompletas: no se compara
        diferencia = gps.abierta ? null : round2(gps.horas - registro.horas);
        const dIn = minutosEntre(registro.ingreso, gps.ingreso);
        const dOut = minutosEntre(registro.egreso, gps.egreso);
        ingresoDifiere = dIn !== null && Math.abs(dIn) >= TOLERANCIA_MINUTOS;
        egresoDifiere = !gps.abierta && dOut !== null && Math.abs(dOut) >= TOLERANCIA_MINUTOS;
        if (ingresoDifiere && gps.ingreso) gpsMarcado.ingresos.push(gps.ingreso);
        if (egresoDifiere && gps.egreso) gpsMarcado.egresos.push(gps.egreso);

        // Jornada cortada: si los dos tienen los mismos bloques se compara también el horario del corte
        const bloquesGps = bloques(gps.tramos ?? []);
        if (bloquesRegistro.length > 1 && bloquesGps.length === bloquesRegistro.length) {
            const difiere = (a: string | null, b: string | null) => {
                const d = minutosEntre(a, b);
                return d !== null && Math.abs(d) >= TOLERANCIA_MINUTOS;
            };
            for (let i = 0; i < bloquesRegistro.length; i++) {
                const r = bloquesRegistro[i], g = bloquesGps[i];
                if (i > 0 && difiere(r.ingreso, g.ingreso)) { corteDifiere = true; gpsMarcado.ingresos.push(g.ingreso); }
                if (i < bloquesRegistro.length - 1 && difiere(r.egreso, g.egreso)) { corteDifiere = true; if (g.egreso) gpsMarcado.egresos.push(g.egreso); }
            }
        }

        if (estado === 'ok' && (ingresoDifiere || egresoDifiere || corteDifiere || (diferencia !== null && Math.abs(diferencia) >= TOLERANCIA_HORAS))) {
            estado = 'diferencia';
        }
    }

    const dIngreso = registro && gps ? minutosEntre(registro.ingreso, gps.ingreso) : null;
    const minutosTarde = dIngreso !== null && dIngreso > 0 ? dIngreso : null;

    const horasRegistro = registro?.horas ?? 0;
    const horasFinales = ajuste ? ajuste.horas : horasRegistro;
    const diferenciaAjuste = ajuste ? round2(ajuste.horas - horasRegistro) : null;

    return {
        estado,
        diferencia,
        ingresoDifiere,
        egresoDifiere,
        horasFinales,
        diferenciaAjuste,
        conDiferencia: estado !== 'ok',
        minutosTarde,
        llegadaTardePosible: minutosTarde !== null && minutosTarde >= TOLERANCIA_MINUTOS,
        jornadaCortada: bloquesRegistro.length > 1,
        corteDifiere,
        gpsMarcado,
    };
}

// ── Jornada controlada ───────────────────────────────────────────────

export type OrigenNovedad = 'control' | 'registro' | 'vacaciones';

export const ORIGEN_NOVEDAD_LABEL: Record<OrigenNovedad, string> = {
    control: 'Marcada al controlar',
    registro: 'Cargada por el operario',
    vacaciones: 'Período de vacaciones',
};

export interface ControlDia {
    /** Quien controla guardó la jornada (ajuste o novedad). Si no, los valores salen del registro. */
    controlado: boolean;
    /** Hay algún dato del día (registro, fichada, novedad o vacaciones) que controlar. */
    conDatos: boolean;
    /** Horas trabajadas que valen (controladas o, sin control, las del registro). */
    trabajadas: number;
    normales: number;
    extra: number;
    novedad: { tipo: NovedadTipo; horas: number; origen: OrigenNovedad } | null;
    /** Horas a pagar: trabajadas + horas pagables de la novedad. */
    pagables: number;
    observacion: string | null;
    controladoPor: string | null;
}

/** Novedad propuesta por los datos del día, cuando quien controla todavía no marcó ninguna. */
export function novedadPropuesta(row: ControlHorarioRow): { tipo: NovedadTipo; horas: number; origen: OrigenNovedad } | null {
    // Lo que falta para completar la jornada: si además trabajó, no se pagan las mismas horas dos veces
    const trabajadas = registroTrabajo(row)?.horas ?? 0;
    const completar = (tipo: NovedadTipo) => round2(Math.max(0, horasNovedadPorDefecto(tipo, row.fecha) - trabajadas));

    const novedades = row.registro?.novedades ?? [];
    if (novedades.length > 0) {
        const { tipo } = novedades[0];
        return { tipo, horas: completar(tipo), origen: 'registro' };
    }
    if (row.vacaciones) return { tipo: 'vacaciones', horas: completar('vacaciones'), origen: 'vacaciones' };
    return null;
}

/** Bloques cerrados de una lista de registros o fichadas (une los contiguos). */
export function bloquesCerrados(tramos: TramoDia[] | undefined): TramoHorario[] {
    return bloques(tramos ?? []).filter((b): b is Bloque & { egreso: string } => !!b.egreso).map(b => ({ ingreso: b.ingreso, egreso: b.egreso }));
}

/** Bloques reales de la jornada según el registro (o la fichada, si no hay registro). */
export function bloquesBase(row: ControlHorarioRow): TramoHorario[] {
    const reg = registroTrabajo(row);
    return bloquesCerrados(reg ? reg.tramos : row.gps?.tramos);
}

/** Lo que se guarda al controlar una jornada (PUT /api/control-horario/dia). */
export interface ControlDiaPayload {
    tramos: TramoHorario[];
    horasExtra: number;
    novedad: { tipo: NovedadTipo; horasPagables: number } | null;
    llegadaTarde: { horaEsperada: string; horaLlegada: string } | null;
    observacion: string | null;
}

/**
 * Control de un día que no tiene nada que revisar, para guardarlo en bloque: el registro coincide con la fichada
 * (y sus horas con su propio horario) o es un día de vacaciones sin trabajo. null si hay que mirarlo.
 */
export function controlAutomatico(row: ControlHorarioRow): ControlDiaPayload | null {
    if (row.ajuste || row.novedad) return null;
    const llegadaTarde = row.llegadaTarde ? { horaEsperada: row.llegadaTarde.horaEsperada, horaLlegada: row.llegadaTarde.horaLlegada } : null;
    const reg = registroTrabajo(row);
    const propuesta = novedadPropuesta(row);

    if (!row.registro && !row.gps && propuesta?.origen === 'vacaciones') {
        return { tramos: [], horasExtra: 0, novedad: { tipo: 'vacaciones', horasPagables: propuesta.horas }, llegadaTarde, observacion: null };
    }
    if (!reg || !row.gps || propuesta || evaluarFila(row).estado !== 'ok') return null;
    const tramos = bloquesBase(row);
    if (validarTramos(tramos) || Math.abs(horasTramos(tramos) - reg.horas) > 0.02) return null;
    return { tramos, horasExtra: reg.horasExtra, novedad: null, llegadaTarde, observacion: null };
}

export function controlDia(row: ControlHorarioRow): ControlDia {
    const reg = registroTrabajo(row);
    const regExtra = reg?.horasExtra ?? 0;
    const controlado = !!(row.ajuste || row.novedad);

    let trabajadas: number;
    let extra: number;
    if (row.ajuste) {
        trabajadas = row.ajuste.horas;
        extra = row.ajuste.horasExtra ?? Math.min(regExtra, row.ajuste.horas);
    } else if (row.novedad) {
        // Novedad guardada sin horario: quien controla indicó que no trabajó
        trabajadas = 0;
        extra = 0;
    } else {
        trabajadas = reg?.horas ?? 0;
        extra = regExtra;
    }
    extra = round2(Math.max(0, Math.min(extra, trabajadas)));
    const normales = round2(trabajadas - extra);

    const novedad = row.novedad
        ? { tipo: row.novedad.tipo, horas: row.novedad.horasPagables, origen: 'control' as const }
        : controlado ? null : novedadPropuesta(row);

    return {
        controlado,
        conDatos: !!(reg || row.gps || row.registro?.novedades?.length || row.vacaciones || controlado || row.llegadaTarde),
        trabajadas: round2(trabajadas),
        normales,
        extra,
        novedad,
        pagables: round2(trabajadas + (novedad?.horas ?? 0)),
        observacion: row.ajuste?.observacion || row.novedad?.observacion || null,
        controladoPor: row.ajuste?.ajustadoPorNombre || row.novedad?.marcadoPorNombre || null,
    };
}

// ── Liquidación (totales) ────────────────────────────────────────────

export interface Liquidacion {
    /** Jornadas con algún dato. */
    dias: number;
    operadores: number;
    /** Días con horas trabajadas que valen. */
    diasTrabajados: number;
    diasControlados: number;
    /** Días con datos que todavía no se controlaron. */
    sinControlar: number;
    conDiferencia: number;
    sinGps: number;
    sinRegistro: number;
    gpsAbiertas: number;
    registroNormales: number;
    registroExtra: number;
    registroTotal: number;
    gps: number;
    /** Σ (GPS − registro) en los días que tienen ambas fuentes. */
    diferenciaNeta: number;
    normales: number;
    extra: number;
    trabajadas: number;
    novedades: Record<NovedadTipo, { dias: number; horas: number }>;
    /** Horas pagables por novedades (carpeta médica, vacaciones, licencia paga). */
    horasNovedades: number;
    pagables: number;
    llegadasTarde: number;
    minutosTarde: number;
    /** Jornadas con posible llegada tarde que todavía no se marcaron. */
    llegadasTardeSinRevisar: number;
}

export function calcularLiquidacion(rows: ControlHorarioRow[]): Liquidacion {
    const novedades = Object.fromEntries(NOVEDAD_TIPOS.map(t => [t, { dias: 0, horas: 0 }])) as Liquidacion['novedades'];
    const t: Liquidacion = {
        dias: 0, operadores: 0, diasTrabajados: 0, diasControlados: 0, sinControlar: 0, conDiferencia: 0,
        sinGps: 0, sinRegistro: 0, gpsAbiertas: 0,
        registroNormales: 0, registroExtra: 0, registroTotal: 0, gps: 0, diferenciaNeta: 0,
        normales: 0, extra: 0, trabajadas: 0, novedades, horasNovedades: 0, pagables: 0,
        llegadasTarde: 0, minutosTarde: 0, llegadasTardeSinRevisar: 0,
    };
    const ops = new Set<string>();
    for (const r of rows) {
        const c = controlDia(r);
        if (!c.conDatos) continue;
        const ev = evaluarFila(r);
        const reg = registroTrabajo(r);
        ops.add(r.operatorId);
        t.dias++;
        if (c.trabajadas > 0) t.diasTrabajados++;
        if (c.controlado) t.diasControlados++;
        else t.sinControlar++;
        if (ev.conDiferencia) t.conDiferencia++;
        if (ev.estado === 'sin_gps') t.sinGps++;
        if (ev.estado === 'sin_registro') t.sinRegistro++;
        if (ev.estado === 'gps_abierta') t.gpsAbiertas++;
        t.registroTotal += reg?.horas ?? 0;
        t.registroExtra += reg?.horasExtra ?? 0;
        t.gps += r.gps?.horas ?? 0;
        if (ev.diferencia !== null) t.diferenciaNeta += ev.diferencia;
        t.normales += c.normales;
        t.extra += c.extra;
        t.trabajadas += c.trabajadas;
        if (c.novedad) {
            t.novedades[c.novedad.tipo].dias++;
            t.novedades[c.novedad.tipo].horas += c.novedad.horas;
            t.horasNovedades += c.novedad.horas;
        }
        t.pagables += c.pagables;
        if (r.llegadaTarde) { t.llegadasTarde++; t.minutosTarde += r.llegadaTarde.minutos; }
        else if (ev.llegadaTardePosible) t.llegadasTardeSinRevisar++;
    }
    t.operadores = ops.size;
    t.registroTotal = round2(t.registroTotal);
    t.registroExtra = round2(t.registroExtra);
    t.registroNormales = round2(t.registroTotal - t.registroExtra);
    t.gps = round2(t.gps);
    t.diferenciaNeta = round2(t.diferenciaNeta);
    t.normales = round2(t.normales);
    t.extra = round2(t.extra);
    t.trabajadas = round2(t.trabajadas);
    t.horasNovedades = round2(t.horasNovedades);
    t.pagables = round2(t.pagables);
    for (const k of NOVEDAD_TIPOS) t.novedades[k].horas = round2(t.novedades[k].horas);
    return t;
}

/** Agrupa las filas por operador, en orden alfabético. */
export function agruparPorOperador(rows: ControlHorarioRow[]): { operatorId: string; nombre: string; rows: ControlHorarioRow[] }[] {
    const m = new Map<string, { operatorId: string; nombre: string; rows: ControlHorarioRow[] }>();
    for (const r of rows) {
        const g = m.get(r.operatorId) ?? { operatorId: r.operatorId, nombre: r.operatorName, rows: [] };
        g.rows.push(r);
        m.set(r.operatorId, g);
    }
    m.forEach(g => g.rows.sort((a, b) => a.fecha.localeCompare(b.fecha)));
    return Array.from(m.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Novedades del período (marcadas, cargadas por el operario o de vacaciones) y llegadas tarde, por día. */
export interface ItemNovedad {
    row: ControlHorarioRow;
    tipo: NovedadTipo | 'llegada_tarde';
    label: string;
    horas: number | null;
    detalle: string;
    origen: string;
    controlado: boolean;
}

export function listarNovedades(rows: ControlHorarioRow[]): ItemNovedad[] {
    const out: ItemNovedad[] = [];
    for (const r of rows) {
        const c = controlDia(r);
        if (c.novedad) {
            out.push({
                row: r,
                tipo: c.novedad.tipo,
                label: NOVEDAD_INFO[c.novedad.tipo].label,
                horas: c.novedad.horas,
                detalle: c.observacion || (c.novedad.origen === 'registro' ? r.registro?.novedades?.[0]?.causa || '' : ''),
                origen: ORIGEN_NOVEDAD_LABEL[c.novedad.origen],
                controlado: c.controlado,
            });
        }
        if (r.llegadaTarde) {
            out.push({
                row: r,
                tipo: 'llegada_tarde',
                label: 'Llegada tarde',
                horas: null,
                detalle: `Tenía que entrar ${r.llegadaTarde.horaEsperada}, llegó ${r.llegadaTarde.horaLlegada} (+${r.llegadaTarde.minutos} min)${r.llegadaTarde.observacion ? ` · ${r.llegadaTarde.observacion}` : ''}`,
                origen: r.llegadaTarde.marcadoPorNombre ? `Marcó ${r.llegadaTarde.marcadoPorNombre}` : 'Marcada al controlar',
                controlado: true,
            });
        }
    }
    return out.sort((a, b) => a.row.operatorName.localeCompare(b.row.operatorName, 'es') || a.row.fecha.localeCompare(b.row.fecha));
}

// ── Horas por proyecto y cliente ─────────────────────────────────────

export const SIN_CLIENTE = 'Sin cliente (interno)';
export const SIN_PROYECTO = 'Base / Empresa';

export interface HorasProyecto {
    clave: string;
    cliente: string;
    proyecto: string;
    codigo: string | null;
    registroNormales: number;
    registroExtra: number;
    /** Horas controladas repartidas según lo que el proyecto tuvo en el registro (o en la fichada) ese día. */
    controladasNormales: number;
    controladasExtra: number;
    operadores: string[];
}

interface ParteProyecto { clave: string; cliente: string; proyecto: string; codigo: string | null; normales: number; extra: number }

function partesDelDia(tramos: TramoDia[], esGps: boolean): Map<string, ParteProyecto> {
    const m = new Map<string, ParteProyecto>();
    for (const t of tramos) {
        const proyecto = t.proyecto || SIN_PROYECTO;
        const clave = t.projectId || `sin:${proyecto}`;
        const p = m.get(clave) ?? { clave, cliente: t.cliente || SIN_CLIENTE, proyecto, codigo: t.codigoProyecto ?? null, normales: 0, extra: 0 };
        if (!esGps && t.extra) p.extra += t.horas;
        else p.normales += t.horas;
        m.set(clave, p);
    }
    return m;
}

/** Reparte `horas` entre las partes según `peso` de cada una. */
function repartir(partes: ParteProyecto[], horas: number, peso: (p: ParteProyecto) => number): Map<string, number> {
    const total = partes.reduce((a, p) => a + peso(p), 0);
    const out = new Map<string, number>();
    if (horas <= 0 || total <= 0) return out;
    for (const p of partes) out.set(p.clave, (horas * peso(p)) / total);
    return out;
}

export function horasPorProyecto(rows: ControlHorarioRow[]): HorasProyecto[] {
    const res = new Map<string, HorasProyecto & { _ops: Set<string> }>();
    const acumular = (p: ParteProyecto, op: string) => {
        let h = res.get(p.clave);
        if (!h) {
            h = { clave: p.clave, cliente: p.cliente, proyecto: p.proyecto, codigo: p.codigo, registroNormales: 0, registroExtra: 0, controladasNormales: 0, controladasExtra: 0, operadores: [], _ops: new Set() };
            res.set(p.clave, h);
        }
        h._ops.add(op);
        return h;
    };
    for (const r of rows) {
        const c = controlDia(r);
        const reg = registroTrabajo(r);
        const partesReg = reg ? Array.from(partesDelDia(reg.tramos, false).values()) : [];
        for (const p of partesReg) {
            const h = acumular(p, r.operatorName);
            h.registroNormales += p.normales;
            h.registroExtra += p.extra;
        }
        if (c.trabajadas <= 0) continue;
        // Las controladas se reparten como el registro del día; si no hay registro, como la fichada
        let partes = partesReg.filter(p => p.normales + p.extra > 0);
        if (partes.length === 0 && r.gps) partes = Array.from(partesDelDia(r.gps.tramos.filter(t => t.egreso), true).values()).filter(p => p.normales > 0);
        if (partes.length === 0) partes = [{ clave: 'sin:asignar', cliente: SIN_CLIENTE, proyecto: 'Sin proyecto asignado', codigo: null, normales: 1, extra: 0 }];
        const totalReg = (p: ParteProyecto) => p.normales + p.extra;
        const hayNormales = partes.some(p => p.normales > 0);
        const hayExtra = partes.some(p => p.extra > 0);
        const norm = repartir(partes, c.normales, hayNormales ? p => p.normales : totalReg);
        const ext = repartir(partes, c.extra, hayExtra ? p => p.extra : totalReg);
        for (const p of partes) {
            const h = acumular(p, r.operatorName);
            h.controladasNormales += norm.get(p.clave) ?? 0;
            h.controladasExtra += ext.get(p.clave) ?? 0;
        }
    }
    return Array.from(res.values())
        .map(({ _ops, ...h }) => ({
            ...h,
            registroNormales: round2(h.registroNormales),
            registroExtra: round2(h.registroExtra),
            controladasNormales: round2(h.controladasNormales),
            controladasExtra: round2(h.controladasExtra),
            operadores: Array.from(_ops).sort((a, b) => a.localeCompare(b, 'es')),
        }))
        .sort((a, b) => (a.cliente === SIN_CLIENTE ? 1 : 0) - (b.cliente === SIN_CLIENTE ? 1 : 0) || a.cliente.localeCompare(b.cliente, 'es') || a.proyecto.localeCompare(b.proyecto, 'es'));
}

/** Agrupa las horas por proyecto en clientes, con su subtotal. */
export function agruparPorCliente(items: HorasProyecto[]): { cliente: string; proyectos: HorasProyecto[]; total: Omit<HorasProyecto, 'clave' | 'cliente' | 'proyecto' | 'codigo'> }[] {
    const m = new Map<string, HorasProyecto[]>();
    for (const h of items) m.set(h.cliente, [...(m.get(h.cliente) ?? []), h]);
    return Array.from(m.entries()).map(([cliente, proyectos]) => ({ cliente, proyectos, total: sumarHorasProyecto(proyectos) }));
}

export function sumarHorasProyecto(items: HorasProyecto[]): Omit<HorasProyecto, 'clave' | 'cliente' | 'proyecto' | 'codigo'> {
    const ops = new Set<string>();
    const t = { registroNormales: 0, registroExtra: 0, controladasNormales: 0, controladasExtra: 0 };
    for (const h of items) {
        t.registroNormales += h.registroNormales;
        t.registroExtra += h.registroExtra;
        t.controladasNormales += h.controladasNormales;
        t.controladasExtra += h.controladasExtra;
        h.operadores.forEach(o => ops.add(o));
    }
    return {
        registroNormales: round2(t.registroNormales),
        registroExtra: round2(t.registroExtra),
        controladasNormales: round2(t.controladasNormales),
        controladasExtra: round2(t.controladasExtra),
        operadores: Array.from(ops).sort((a, b) => a.localeCompare(b, 'es')),
    };
}

// ── Días del período ─────────────────────────────────────────────────

/** Todas las fechas entre from y to (inclusive), YYYY-MM-DD. */
export function fechasDelPeriodo(from: string, to: string): string[] {
    const out: string[] = [];
    const d = new Date(`${from}T12:00:00Z`);
    const fin = new Date(`${to}T12:00:00Z`);
    for (let i = 0; d <= fin && i < 400; i++) {
        out.push(d.toISOString().slice(0, 10));
        d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
}

/**
 * Días de lunes a viernes ya pasados sin registro, fichada ni novedad de una persona: posibles faltas sin marcar.
 * Los feriados también aparecen (no hay calendario de feriados cargado).
 */
export function diasHabilesSinDatos(rowsOperador: ControlHorarioRow[], from: string, to: string, hoy: string): string[] {
    const conDatos = new Set(rowsOperador.filter(r => controlDia(r).conDatos).map(r => r.fecha));
    return fechasDelPeriodo(from, to).filter(f => f < hoy && !esFinDeSemana(f) && !conDatos.has(f));
}

/** Fila vacía de un día sin registro, fichada ni novedad (para marcar una falta). */
export function filaVacia(operatorId: string, operatorName: string, fecha: string): ControlHorarioRow {
    return { key: `${operatorId}|${fecha}`, operatorId, operatorName, fecha, proyectos: [], registro: null, gps: null, ajuste: null, llegadaTarde: null, novedad: null };
}

const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export function diaSemana(fecha: string): string {
    const d = new Date(`${fecha}T12:00:00`);
    return isNaN(d.getTime()) ? '' : DIAS_SEMANA[d.getDay()];
}

// ── Formato ──────────────────────────────────────────────────────────

const horasFmt = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatHoras(n: number | null | undefined): string {
    if (n === null || n === undefined) return '—';
    return horasFmt.format(n);
}

/** Diferencia con signo: +0,50 / −1,25 / 0,00. */
export function formatDiferencia(n: number | null | undefined): string {
    if (n === null || n === undefined) return '—';
    if (Math.abs(n) < 0.005) return horasFmt.format(0);
    return `${n > 0 ? '+' : '−'}${horasFmt.format(Math.abs(n))}`;
}

export function formatRango(ingreso: string | null | undefined, egreso: string | null | undefined, abierta = false): string {
    if (!ingreso && !egreso) return '—';
    return `${ingreso || '—'} – ${abierta && !egreso ? 'sin cierre' : egreso || '—'}`;
}
