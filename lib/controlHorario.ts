/**
 * Control horario: cruce por operador y día entre el registro de tiempos
 * (carga manual), la fichada GPS y el ajuste que valida un supervisor.
 * Lo usan la API (/api/control-horario), la vista y el informe impreso.
 */

// Los roles habilitados se declaran en lib/viewAccess.ts.
export { CONTROL_HORARIO_ROLES, canUseControlHorario } from '@/lib/viewAccess';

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
    extra?: boolean;
}

/** Tramo de un ajuste (jornada cortada: uno por bloque trabajado). */
export interface TramoHorario {
    ingreso: string;
    egreso: string;
}

export interface RegistroDia {
    ingreso: string | null;
    egreso: string | null;
    horas: number;
    horasExtra: number;
    registros: number;
    causas: string[];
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

export function evaluarFila(row: ControlHorarioRow): EvaluacionFila {
    const { registro, gps, ajuste } = row;
    let estado: EstadoControl = 'ok';
    let diferencia: number | null = null;
    let ingresoDifiere = false;
    let egresoDifiere = false;
    let corteDifiere = false;
    const gpsMarcado: { ingresos: string[]; egresos: string[] } = { ingresos: [], egresos: [] };
    const bloquesRegistro = registro ? bloques(registro.tramos ?? []) : [];

    if (registro && !gps) estado = 'sin_gps';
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

// ── Totales ──────────────────────────────────────────────────────────

export interface TotalesControl {
    dias: number;
    operadores: number;
    horasRegistro: number;
    horasExtra: number;
    horasGps: number;
    /** Σ (GPS − registro) en los días que tienen ambas fuentes. */
    diferenciaNeta: number;
    horasAjustadas: number;
    ajustes: number;
    horasFinales: number;
    filasConDiferencia: number;
    sinGps: number;
    sinRegistro: number;
    gpsAbiertas: number;
    /** Llegadas tarde marcadas por quien revisa. */
    llegadasTarde: number;
    /** Jornadas con posible llegada tarde que todavía no se marcaron. */
    llegadasTardeSinRevisar: number;
}

export function calcularTotales(rows: ControlHorarioRow[]): TotalesControl {
    const t: TotalesControl = {
        dias: rows.length,
        operadores: new Set(rows.map(r => r.operatorId)).size,
        horasRegistro: 0,
        horasExtra: 0,
        horasGps: 0,
        diferenciaNeta: 0,
        horasAjustadas: 0,
        ajustes: 0,
        horasFinales: 0,
        filasConDiferencia: 0,
        sinGps: 0,
        sinRegistro: 0,
        gpsAbiertas: 0,
        llegadasTarde: 0,
        llegadasTardeSinRevisar: 0,
    };
    for (const r of rows) {
        const ev = evaluarFila(r);
        t.horasRegistro += r.registro?.horas ?? 0;
        t.horasExtra += r.registro?.horasExtra ?? 0;
        t.horasGps += r.gps?.horas ?? 0;
        if (ev.diferencia !== null) t.diferenciaNeta += ev.diferencia;
        if (r.ajuste) { t.horasAjustadas += r.ajuste.horas; t.ajustes++; }
        t.horasFinales += ev.horasFinales;
        if (ev.conDiferencia) t.filasConDiferencia++;
        if (ev.estado === 'sin_gps') t.sinGps++;
        if (ev.estado === 'sin_registro') t.sinRegistro++;
        if (ev.estado === 'gps_abierta') t.gpsAbiertas++;
        if (r.llegadaTarde) t.llegadasTarde++;
        else if (ev.llegadaTardePosible) t.llegadasTardeSinRevisar++;
    }
    t.horasRegistro = round2(t.horasRegistro);
    t.horasExtra = round2(t.horasExtra);
    t.horasGps = round2(t.horasGps);
    t.diferenciaNeta = round2(t.diferenciaNeta);
    t.horasAjustadas = round2(t.horasAjustadas);
    t.horasFinales = round2(t.horasFinales);
    return t;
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
