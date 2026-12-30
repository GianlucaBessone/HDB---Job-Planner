/**
 * Calendario de días hábiles: lunes a viernes sin los feriados nacionales.
 *
 * Los feriados salen de ArgentinaDatos y se guardan en la tabla `Feriado` (lib/feriadosServidor.ts los actualiza una
 * vez por semana). Son iguales para todos, así que quedan en memoria con `fijarFeriados` y los cálculos de fechas los
 * consultan sin recibirlos por parámetro. Antes de calcular hay que tenerlos cargados:
 *  - en el servidor, `await cargarFeriados()` (lib/feriadosServidor.ts);
 *  - en el navegador los carga el layout; la pantalla usa `useFeriados()` (lib/store/useFeriadosStore.ts) para
 *    volver a dibujarse cuando llegan.
 * Sin feriados cargados, un día hábil es de lunes a viernes.
 *
 * Los días no laborables (`puente`: puentes turísticos; `nolaborable`: Jueves Santo y otros) se trabajan en la empresa:
 * se muestran, pero cuentan como hábiles. En 2026 los tres puentes tuvieron la misma carga de horas que un día común.
 */
import { z } from 'zod';

export interface Feriado {
    fecha: string; // YYYY-MM-DD
    nombre: string;
    tipo: string; // inamovible | trasladable | puente | nolaborable
}

const SE_TRABAJAN = ['puente', 'nolaborable'];

/** Día no laborable que igual se trabaja (puente turístico, Jueves Santo…): cuenta como hábil. */
export const seTrabaja = (f: Pick<Feriado, 'tipo'>): boolean => SE_TRABAJAN.includes(f.tipo);

let vigentes: ReadonlyMap<string, Feriado> = new Map();

export function fijarFeriados(lista: Feriado[]): void {
    vigentes = new Map(lista.map((f) => [f.fecha, f]));
}

/** El feriado o día no laborable de esa fecha, si hay uno (para mostrarlo). */
export function feriadoEn(fecha: string): Feriado | undefined {
    return vigentes.get(fecha);
}

/** Feriado en el que no se trabaja (los días no laborables sí se trabajan). */
export function esFeriado(fecha: string): boolean {
    const f = vigentes.get(fecha);
    return !!f && !seTrabaja(f);
}

const aDate = (fecha: string) => new Date(`${fecha}T12:00:00Z`);

export function sumarDias(fecha: string, dias: number): string {
    const d = aDate(fecha);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
}

export function esFinDeSemana(fecha: string): boolean {
    const d = aDate(fecha).getUTCDay();
    return d === 0 || d === 6;
}

export function esDiaHabil(fecha: string): boolean {
    return !esFinDeSemana(fecha) && !esFeriado(fecha);
}

/** Días hábiles entre dos fechas, ambas incluidas. */
export function diasHabilesEntre(desde: string, hasta: string): number {
    let n = 0;
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) if (esDiaHabil(f)) n++;
    return n;
}

/** La fecha que está `n` días hábiles antes (sin contar la propia fecha). */
export function restarDiasHabiles(fecha: string, n: number): string {
    let f = fecha;
    for (let faltan = n; faltan > 0; ) {
        f = sumarDias(f, -1);
        if (esDiaHabil(f)) faltan--;
    }
    return f;
}

// ── Lectura de ArgentinaDatos ──

const respuesta = z.array(
    z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), tipo: z.string().min(1), nombre: z.string().trim().min(1) })
);

/**
 * Valida la respuesta de un año y deja un registro por fecha. Un mismo día puede traer dos (el 2/4/2026 es Malvinas y
 * Jueves Santo): gana el feriado sobre el día no laborable y se juntan los nombres. Si el formato no es el esperado, falla.
 */
export function normalizarFeriados(anio: number, datos: unknown): Feriado[] {
    const porFecha = new Map<string, Feriado>();
    for (const x of respuesta.parse(datos)) {
        if (!x.fecha.startsWith(`${anio}-`)) throw new Error(`Feriado fuera de ${anio}: ${x.fecha}`);
        const f: Feriado = { fecha: x.fecha, nombre: x.nombre, tipo: x.tipo.toLowerCase().replace(/[^a-z]/g, '') };
        const previo = porFecha.get(f.fecha);
        if (!previo) {
            porFecha.set(f.fecha, f);
            continue;
        }
        const [principal, otro] = seTrabaja(previo) && !seTrabaja(f) ? [f, previo] : [previo, f];
        porFecha.set(f.fecha, { ...principal, nombre: principal.nombre === otro.nombre ? principal.nombre : `${principal.nombre} / ${otro.nombre}` });
    }
    return Array.from(porFecha.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
}
