/**
 * Programación de ejecuciones de un dataset.
 *
 * Se guarda como JSON en `Dataset.programacion` (validado con `programacionEsquema`) y se interpreta en la zona
 * horaria del dataset (`Dataset.zonaHoraria`, la misma de las variables de fecha). `proximaEjecucion` devuelve
 * siempre un instante posterior a `desde`: el cron calcula la siguiente antes de ejecutar y nunca repite la que
 * acaba de tomar.
 *
 * Tipos:
 * - `una_vez`: una fecha y hora.
 * - `cada_horas`: cada N horas desde una hora (y hasta otra, opcional), los días elegidos.
 * - `diaria`: todos los días o solo de lunes a viernes, a una o varias horas.
 * - `semanal`: uno o varios días de la semana, a una o varias horas.
 * - `mensual`: un día del mes (el 29, 30 o 31 caen el último día en los meses más cortos), el último día, o una
 *   regla de calendario ("primer lunes", "último día hábil"), a una o varias horas.
 *
 * "Día hábil" es de lunes a viernes; los feriados no se consideran.
 * Sin dependencias nuevas: el calendario se calcula con `zonaHoraria.ts` (date-fns-tz). Corre igual en el servidor
 * y en el navegador, así lo que muestra el editor es lo que va a hacer el cron.
 */
import { z } from 'zod';
import {
    type FechaCalendario,
    horaValida,
    instanteLocal,
    partesLocales,
    sumarDias,
    ultimoDiaDelMes,
    zonaValida,
} from './zonaHoraria';

// ── Tipos ──────────────────────────────────────────────────────────────────

/** Días en el orden de `Date.getDay()` (0 = domingo). */
export const DIAS = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'] as const;
export type Dia = (typeof DIAS)[number];
/** Orden de lectura: de lunes a domingo. */
export const DIAS_SEMANA: Dia[] = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
export const DIAS_HABILES: Dia[] = ['lun', 'mar', 'mie', 'jue', 'vie'];

export const TIPOS_PROGRAMACION = ['una_vez', 'cada_horas', 'diaria', 'semanal', 'mensual'] as const;
export type TipoProgramacion = (typeof TIPOS_PROGRAMACION)[number];

export type Ordinal = 1 | 2 | 3 | 4 | 'ultimo';
export type ReglaMensual =
    | { modo: 'dia'; dia: number | 'ultimo' }
    | { modo: 'ordinal'; ordinal: Ordinal; dia: Dia | 'habil' };

interface Vigencia {
    /** AAAA-MM-DD local. Sin inicio, rige desde ahora. */
    inicio?: string | null;
    /** AAAA-MM-DD local, inclusive. Sin fin, no vence. */
    fin?: string | null;
}

export type Programacion = Vigencia & (
    | { tipo: 'una_vez'; fecha: string; hora: string }
    | { tipo: 'cada_horas'; cadaHoras: number; desde: string; hasta?: string | null; dias: Dia[] }
    | { tipo: 'diaria'; horas: string[]; soloHabiles: boolean }
    | { tipo: 'semanal'; dias: Dia[]; horas: string[] }
    | { tipo: 'mensual'; regla: ReglaMensual; horas: string[] }
);

// ── Validación ─────────────────────────────────────────────────────────────

const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const hora = z.string({ error: 'Falta la hora' }).regex(RE_HORA, 'La hora debe tener el formato HH:MM');
const fecha = z.string({ error: 'Falta la fecha' }).regex(RE_FECHA, 'La fecha debe tener el formato AAAA-MM-DD');
const fechaOpcional = z.union([fecha, z.literal(''), z.null()]).optional().transform(v => (v ? v : null));
const horas = z.array(hora).min(1, 'Elegí al menos una hora').max(24, 'Como máximo 24 horas por día');
const dias = z.array(z.enum(DIAS)).min(1, 'Elegí al menos un día');
const vigencia = { inicio: fechaOpcional, fin: fechaOpcional };

export const programacionEsquema = z
    .discriminatedUnion('tipo', [
        z.object({ tipo: z.literal('una_vez'), fecha, hora, ...vigencia }),
        z.object({
            tipo: z.literal('cada_horas'),
            cadaHoras: z.coerce.number().int().min(1, 'Cada 1 a 23 horas').max(23, 'Cada 1 a 23 horas'),
            desde: hora,
            hasta: z.union([hora, z.literal(''), z.null()]).optional().transform(v => (v ? v : null)),
            dias,
            ...vigencia,
        }),
        z.object({ tipo: z.literal('diaria'), horas, soloHabiles: z.boolean().default(false), ...vigencia }),
        z.object({ tipo: z.literal('semanal'), dias, horas, ...vigencia }),
        z.object({
            tipo: z.literal('mensual'),
            regla: z.discriminatedUnion('modo', [
                z.object({
                    modo: z.literal('dia'),
                    dia: z.union([z.literal('ultimo'), z.coerce.number().int().min(1, 'Día 1 a 31').max(31, 'Día 1 a 31')]),
                }),
                z.object({
                    modo: z.literal('ordinal'),
                    ordinal: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal('ultimo')]),
                    dia: z.union([z.enum(DIAS), z.literal('habil')]),
                }),
            ], { error: 'Elegí qué día del mes' }),
            horas,
            ...vigencia,
        }),
    ], { error: 'Elegí cómo se repite la programación' })
    .refine(p => !p.inicio || !p.fin || p.fin >= p.inicio, { message: 'La fecha de fin es anterior a la de inicio', path: ['fin'] })
    .refine(p => p.tipo !== 'cada_horas' || !p.hasta || p.hasta >= p.desde, {
        message: 'La hora "hasta" es anterior a la hora "desde"',
        path: ['hasta'],
    })
    .transform(p => normalizarProgramacion(p as Programacion));

/** Ordena horas y días y quita repetidos: dos programaciones iguales se guardan igual. */
export function normalizarProgramacion(p: Programacion): Programacion {
    const ordenarHoras = (lista: string[]) => Array.from(new Set(lista)).sort();
    const ordenarDias = (lista: Dia[]) => DIAS_SEMANA.filter(d => lista.includes(d));
    switch (p.tipo) {
        case 'cada_horas': return { ...p, dias: ordenarDias(p.dias) };
        case 'diaria': return { ...p, horas: ordenarHoras(p.horas) };
        case 'semanal': return { ...p, dias: ordenarDias(p.dias), horas: ordenarHoras(p.horas) };
        case 'mensual': return { ...p, horas: ordenarHoras(p.horas) };
        default: return p;
    }
}

/** Primer error de una programación en palabras, o null si es válida. */
export function errorProgramacion(valor: unknown): string | null {
    const r = programacionEsquema.safeParse(valor);
    return r.success ? null : r.error.issues[0]?.message ?? 'La programación no es válida';
}

/** Lee una programación guardada; null si falta o no es válida. */
export function leerProgramacion(valor: unknown): Programacion | null {
    if (!valor || typeof valor !== 'object') return null;
    const r = programacionEsquema.safeParse(valor);
    return r.success ? r.data : null;
}

/**
 * Programación de un dataset: la nueva (`programacion`) o, si no hay, la convertida de las columnas viejas
 * (`tipoEjecucion` + `frecuencia` + `horaEjecucion`). Un dataset sin migrar se sigue ejecutando igual.
 */
export function programacionDeDataset(ds: {
    programacion?: unknown;
    tipoEjecucion?: string | null;
    frecuencia?: string | null;
    horaEjecucion?: string | null;
}): Programacion | null {
    return leerProgramacion(ds.programacion) ?? programacionDesdeLegado(ds);
}

/**
 * Convierte la programación vieja a la nueva con el mismo resultado: "Cada hora" al comienzo de cada hora,
 * "Diario" todos los días, "Semanal" los domingos, "Mensual" el día 1. Sin hora válida, 06:00.
 */
export function programacionDesdeLegado(ds: {
    tipoEjecucion?: string | null;
    frecuencia?: string | null;
    horaEjecucion?: string | null;
}): Programacion | null {
    if (ds.tipoEjecucion !== 'Programada' || !ds.frecuencia) return null;
    const h = horaValida(ds.horaEjecucion) ? normalizarHora(ds.horaEjecucion!) : '06:00';
    switch (ds.frecuencia) {
        case 'Cada hora': return { tipo: 'cada_horas', cadaHoras: 1, desde: '00:00', hasta: null, dias: [...DIAS_SEMANA] };
        case 'Semanal': return { tipo: 'semanal', dias: ['dom'], horas: [h] };
        case 'Mensual': return { tipo: 'mensual', regla: { modo: 'dia', dia: 1 }, horas: [h] };
        default: return { tipo: 'diaria', horas: [h], soloHabiles: false };
    }
}

function normalizarHora(h: string): string {
    const [hh, mm] = h.trim().split(':');
    return `${hh.padStart(2, '0')}:${mm.padStart(2, '0')}`;
}

// ── Cálculo ────────────────────────────────────────────────────────────────

/** Días que se revisan hacia adelante. La regla más espaciada (mensual) se repite como mucho cada 31 días. */
const HORIZONTE_DIAS = 400;

function fechaDeTexto(texto: string): FechaCalendario {
    const [anio, mes, dia] = texto.split('-').map(Number);
    return { anio, mes, dia };
}

function comparar(a: FechaCalendario, b: FechaCalendario): number {
    return a.anio - b.anio || a.mes - b.mes || a.dia - b.dia;
}

/** Día de la semana de una fecha de calendario (0 = domingo), sin depender de la zona. */
export function diaSemana(f: FechaCalendario): number {
    return new Date(Date.UTC(f.anio, f.mes - 1, f.dia)).getUTCDay();
}

const esHabil = (f: FechaCalendario) => { const d = diaSemana(f); return d >= 1 && d <= 5; };

function coincideMensual(regla: ReglaMensual, f: FechaCalendario): boolean {
    const ultimo = ultimoDiaDelMes(f.anio, f.mes);
    if (regla.modo === 'dia') {
        const objetivo = regla.dia === 'ultimo' ? ultimo : Math.min(regla.dia, ultimo);
        return f.dia === objetivo;
    }
    if (regla.dia === 'habil') {
        if (!esHabil(f)) return false;
        if (regla.ordinal === 'ultimo') {
            for (let d = f.dia + 1; d <= ultimo; d++) if (esHabil({ ...f, dia: d })) return false;
            return true;
        }
        let n = 0;
        for (let d = 1; d <= f.dia; d++) if (esHabil({ ...f, dia: d })) n++;
        return n === regla.ordinal;
    }
    if (DIAS[diaSemana(f)] !== regla.dia) return false;
    if (regla.ordinal === 'ultimo') return f.dia + 7 > ultimo;
    return Math.ceil(f.dia / 7) === regla.ordinal;
}

function minutos(h: string): number {
    const [hh, mm] = h.split(':').map(Number);
    return hh * 60 + mm;
}

function textoHora(min: number): string {
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

/** Horas locales (ordenadas) en que corre la programación ese día; vacío si ese día no corre. */
export function horasDelDia(p: Programacion, f: FechaCalendario): string[] {
    const dia = DIAS[diaSemana(f)];
    switch (p.tipo) {
        case 'una_vez':
            return comparar(f, fechaDeTexto(p.fecha)) === 0 ? [p.hora] : [];
        case 'cada_horas': {
            if (!p.dias.includes(dia)) return [];
            const resultado: string[] = [];
            const tope = p.hasta ? minutos(p.hasta) : 23 * 60 + 59;
            for (let m = minutos(p.desde); m <= tope; m += p.cadaHoras * 60) resultado.push(textoHora(m));
            return resultado;
        }
        case 'diaria':
            return p.soloHabiles && !esHabil(f) ? [] : [...p.horas].sort();
        case 'semanal':
            return p.dias.includes(dia) ? [...p.horas].sort() : [];
        case 'mensual':
            return coincideMensual(p.regla, f) ? [...p.horas].sort() : [];
    }
}

/** Próxima ejecución posterior a `desde`, o null si ya no hay (la única vez ya pasó, o venció la vigencia). */
export function proximaEjecucion(p: Programacion, zonaHoraria: string | null | undefined, desde: Date = new Date()): Date | null {
    return proximasEjecuciones(p, zonaHoraria, desde, 1)[0] ?? null;
}

/** Las próximas `cantidad` ejecuciones posteriores a `desde`. */
export function proximasEjecuciones(
    p: Programacion,
    zonaHoraria: string | null | undefined,
    desde: Date = new Date(),
    cantidad = 5
): Date[] {
    const zona = zonaValida(zonaHoraria);
    const inicio = p.inicio ? fechaDeTexto(p.inicio) : null;
    const fin = p.fin ? fechaDeTexto(p.fin) : null;

    if (p.tipo === 'una_vez') {
        const f = fechaDeTexto(p.fecha);
        if ((inicio && comparar(f, inicio) < 0) || (fin && comparar(f, fin) > 0)) return [];
        const t = instanteLocal(f, p.hora, zona);
        return t > desde ? [t] : [];
    }

    const local = partesLocales(desde, zona);
    let dia: FechaCalendario = { anio: local.anio, mes: local.mes, dia: local.dia };
    if (inicio && comparar(inicio, dia) > 0) dia = inicio;
    const resultado: Date[] = [];
    for (let i = 0; i < HORIZONTE_DIAS && resultado.length < cantidad; i++) {
        if (fin && comparar(dia, fin) > 0) break;
        for (const h of horasDelDia(p, dia)) {
            const t = instanteLocal(dia, h, zona);
            // Con el cambio de horario dos horas locales pueden dar el mismo instante: no se repite.
            if (t > desde && !resultado.some(r => r.getTime() === t.getTime())) {
                resultado.push(t);
                if (resultado.length >= cantidad) break;
            }
        }
        dia = sumarDias(dia, 1);
    }
    return resultado;
}

// ── Descripción ────────────────────────────────────────────────────────────

const NOMBRE_DIA: Record<Dia, { corto: string; largo: string; plural: string }> = {
    lun: { corto: 'lun', largo: 'lunes', plural: 'lunes' },
    mar: { corto: 'mar', largo: 'martes', plural: 'martes' },
    mie: { corto: 'mié', largo: 'miércoles', plural: 'miércoles' },
    jue: { corto: 'jue', largo: 'jueves', plural: 'jueves' },
    vie: { corto: 'vie', largo: 'viernes', plural: 'viernes' },
    sab: { corto: 'sáb', largo: 'sábado', plural: 'sábados' },
    dom: { corto: 'dom', largo: 'domingo', plural: 'domingos' },
};

/** Rótulos de los botones de día del editor. */
export const ETIQUETA_DIA: Record<Dia, string> = {
    lun: 'Lun', mar: 'Mar', mie: 'Mié', jue: 'Jue', vie: 'Vie', sab: 'Sáb', dom: 'Dom',
};

export const NOMBRE_ORDINAL: Record<string, string> = { 1: 'primer', 2: 'segundo', 3: 'tercer', 4: 'cuarto', ultimo: 'último' };

/** "a", "a y b", "a, b y c". */
export function enumerar(lista: string[]): string {
    if (lista.length <= 1) return lista[0] ?? '';
    return `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}`;
}

const capitalizar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const mismos = (a: Dia[], b: Dia[]) => a.length === b.length && b.every(d => a.includes(d));

function textoDias(dias: Dia[], largo: boolean): string {
    const ordenados = DIAS_SEMANA.filter(d => dias.includes(d));
    if (mismos(ordenados, DIAS_SEMANA)) return 'todos los días';
    if (mismos(ordenados, DIAS_HABILES)) return largo ? 'de lunes a viernes' : 'lun a vie';
    if (mismos(ordenados, ['sab', 'dom'])) return largo ? 'sábados y domingos' : 'sáb y dom';
    if (ordenados.length === 1) return largo ? `los ${NOMBRE_DIA[ordenados[0]].plural}` : NOMBRE_DIA[ordenados[0]].plural;
    return enumerar(ordenados.map(d => (largo ? NOMBRE_DIA[d].largo : NOMBRE_DIA[d].corto)));
}

function textoRegla(r: ReglaMensual, largo: boolean): string {
    if (r.modo === 'dia') {
        if (r.dia === 'ultimo') return largo ? 'el último día de cada mes' : 'último día del mes';
        if (!largo) return `día ${r.dia} de cada mes`;
        return r.dia > 28 ? `el día ${r.dia} de cada mes (o el último, si el mes es más corto)` : `el día ${r.dia} de cada mes`;
    }
    const que = r.dia === 'habil' ? 'día hábil' : NOMBRE_DIA[r.dia].largo;
    return `${largo ? 'el ' : ''}${NOMBRE_ORDINAL[String(r.ordinal)]} ${que} del mes`;
}

function formatoFecha(texto: string): string {
    const [a, m, d] = texto.split('-');
    return `${d}/${m}/${a}`;
}

/** Corta, para el listado: "Lun, mié y vie 06:00", "Cada 3 h de 07:00 a 19:00, lun a vie", "Manual". */
export function describirProgramacion(p: Programacion | null | undefined): string {
    if (!p) return 'Manual';
    switch (p.tipo) {
        case 'una_vez': return `Una vez: ${formatoFecha(p.fecha)} ${p.hora}`;
        case 'cada_horas': {
            const cada = p.cadaHoras === 1 ? 'Cada hora' : `Cada ${p.cadaHoras} h`;
            const rango = p.hasta ? ` de ${p.desde} a ${p.hasta}` : p.desde !== '00:00' ? ` desde ${p.desde}` : '';
            const dias = mismos(p.dias, DIAS_SEMANA) ? '' : `, ${textoDias(p.dias, false)}`;
            return `${cada}${rango}${dias}`;
        }
        case 'diaria': return `${p.soloHabiles ? 'Lun a vie' : 'Todos los días'} ${enumerar(p.horas)}`;
        case 'semanal': return `${capitalizar(textoDias(p.dias, false))} ${enumerar(p.horas)}`;
        case 'mensual': return `${capitalizar(textoRegla(p.regla, false))} ${enumerar(p.horas)}`;
    }
}

const NOMBRE_ZONA: Record<string, string> = {
    'America/Argentina/Buenos_Aires': 'Argentina',
    'America/Santiago': 'Chile',
    'America/Montevideo': 'Uruguay',
    'America/Asuncion': 'Paraguay',
    'America/Sao_Paulo': 'Brasil (San Pablo)',
    'America/La_Paz': 'Bolivia',
    'America/Lima': 'Perú',
    'America/Bogota': 'Colombia',
    'America/Mexico_City': 'México',
    'America/New_York': 'Estados Unidos (Nueva York)',
    'Europe/Madrid': 'España',
    UTC: 'UTC',
};

/** Zonas que ofrece el editor. Cualquier otra zona IANA también es válida. */
export const ZONAS_HORARIAS = Object.keys(NOMBRE_ZONA);

export function nombreZona(zona: string | null | undefined): string {
    const z = zonaValida(zona);
    return NOMBRE_ZONA[z] ?? z;
}

/**
 * Completa, para el editor: "Lunes, miércoles y viernes a las 06:00 (hora de Argentina). Desde hoy, sin fecha
 * de fin."
 */
export function describirProgramacionLarga(p: Programacion, zonaHoraria?: string | null): string {
    const zona = zonaValida(zonaHoraria);
    const aLas = (lista: string[]) => `a las ${enumerar(lista)}`;
    let frase: string;
    switch (p.tipo) {
        case 'una_vez': frase = `Una sola vez, el ${formatoFecha(p.fecha)} a las ${p.hora}`; break;
        case 'cada_horas': {
            const cada = p.cadaHoras === 1 ? 'Cada hora' : `Cada ${p.cadaHoras} horas`;
            const rango = p.hasta ? `, de ${p.desde} a ${p.hasta}` : `, desde las ${p.desde}`;
            frase = `${cada}${rango}, ${textoDias(p.dias, true)}`;
            break;
        }
        case 'diaria': frase = `${p.soloHabiles ? 'De lunes a viernes' : 'Todos los días'} ${aLas(p.horas)}`; break;
        case 'semanal': frase = `${capitalizar(textoDias(p.dias, true))} ${aLas(p.horas)}`; break;
        case 'mensual': frase = `${capitalizar(textoRegla(p.regla, true))} ${aLas(p.horas)}`; break;
    }
    let texto = `${frase} (${zona === 'UTC' ? 'UTC' : `hora de ${nombreZona(zona)}`}).`;
    if (p.tipo !== 'una_vez') {
        const desde = p.inicio ? `Desde el ${formatoFecha(p.inicio)}` : 'Desde hoy';
        texto += p.fin ? ` ${desde} hasta el ${formatoFecha(p.fin)}.` : ` ${desde}, sin fecha de fin.`;
    }
    return texto;
}

/** Programación con la que arranca el editor: de lunes a viernes a las 06:00. */
export function programacionInicial(): Programacion {
    return { tipo: 'diaria', horas: ['06:00'], soloHabiles: true };
}

// ── Lo que se guarda ───────────────────────────────────────────────────────

/**
 * `tipoEjecucion` y `proximaEjecucion` que corresponden a una programación. Pausada, vencida o ya ejecutada (una
 * sola vez) queda sin próxima ejecución.
 */
export function estadoProgramacion(
    p: Programacion | null,
    activa: boolean,
    zonaHoraria: string | null | undefined,
    ahora: Date = new Date()
): { tipoEjecucion: 'Manual' | 'Programada'; proximaEjecucion: Date | null } {
    if (!p) return { tipoEjecucion: 'Manual', proximaEjecucion: null };
    return { tipoEjecucion: 'Programada', proximaEjecucion: activa ? proximaEjecucion(p, zonaHoraria, ahora) : null };
}
