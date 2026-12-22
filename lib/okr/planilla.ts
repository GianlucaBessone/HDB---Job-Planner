/**
 * Planilla de carga masiva de indicadores (fase 7): qué períodos se piden en un mes de referencia y cómo se valida
 * cada celda. Lógica pura, sin Prisma: la usan la API (`/api/okr-kpi/registros/planilla` y `/lote`) y la pantalla.
 *
 * Mes de referencia: cada indicador aparece con el período suyo que termina en ese mes (los mensuales, el mes; los
 * trimestrales, solo si el mes cierra su trimestre; los anuales, en diciembre) y con los períodos anteriores sin
 * registro vigente ("atrasados"). Los diarios y semanales no entran: se registran desde el indicador.
 */
import { formatoISO, partesLocales, ultimoDiaDelMes } from '@/lib/datos/zonaHoraria';
import { calcularCumplimiento, errorDeValor, parsearNumero, redondearValor, type EstadoCumplimientoKpi, type MetaKpi } from './indicadores';
import { periodoAnterior, periodoDe, type Frecuencia, type Periodo } from './periodos';

/** Frecuencias que entran en la planilla mensual. */
export const FRECUENCIAS_PLANILLA: readonly Frecuencia[] = ['Mensual', 'Trimestral', 'Semestral', 'Anual'];

/** Cuántos períodos hacia atrás se buscan atrasados. */
export const MAXIMO_ATRASADOS = 12;

/** Máximo de filas por guardado. */
export const MAXIMO_LOTE = 500;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export interface MesReferencia {
    /** "2026-11" */
    clave: string;
    /** "noviembre 2026" */
    etiqueta: string;
    /** El mes en curso (todavía no terminó). */
    enCurso: boolean;
}

const claveMes = (anio: number, mes: number) => `${anio}-${String(mes).padStart(2, '0')}`;

/** Un mes "2026-11" o null si no es válido. */
export function mesDeClave(clave: string | null | undefined): { anio: number; mes: number } | null {
    const m = /^(\d{4})-(\d{2})$/.exec(clave ?? '');
    if (!m) return null;
    const anio = Number(m[1]);
    const mes = Number(m[2]);
    return mes >= 1 && mes <= 12 && anio >= 2000 && anio <= 2100 ? { anio, mes } : null;
}

/** Los meses que se pueden elegir: el actual y los `cantidad` anteriores, del más reciente al más viejo. */
export function mesesDeReferencia(hoy: Date, zona: string, cantidad = 12): MesReferencia[] {
    const p = partesLocales(hoy, zona);
    const lista: MesReferencia[] = [];
    let anio = p.anio;
    let mes = p.mes;
    for (let i = 0; i <= cantidad; i++) {
        lista.push({ clave: claveMes(anio, mes), etiqueta: `${MESES[mes - 1]} ${anio}`, enCurso: i === 0 });
        mes -= 1;
        if (mes === 0) {
            mes = 12;
            anio -= 1;
        }
    }
    return lista;
}

/** El mes que se propone: el último que terminó (el 22/12, noviembre). */
export function mesPredeterminado(hoy: Date, zona: string): string {
    return mesesDeReferencia(hoy, zona, 1)[1].clave;
}

/** Si el mes es posterior al actual (no se puede elegir). */
export function esMesFuturo(clave: string, hoy: Date, zona: string): boolean {
    return clave > mesesDeReferencia(hoy, zona, 0)[0].clave;
}

/**
 * El período de la frecuencia que termina en el mes, o null: un trimestral solo cierra en marzo, junio, septiembre
 * y diciembre; un anual, en diciembre.
 */
export function periodoQueCierraEn(frecuencia: Frecuencia, mes: string): Periodo | null {
    const m = mesDeClave(mes);
    if (!m) return null;
    const ultimo = { anio: m.anio, mes: m.mes, dia: ultimoDiaDelMes(m.anio, m.mes) };
    const p = periodoDe(frecuencia, ultimo);
    return p.fin === formatoISO(ultimo) ? p : null;
}

export interface PeriodoPlanilla {
    periodo: Periodo;
    /** Un período anterior al del mes, todavía sin registrar. */
    atrasado: boolean;
}

/**
 * Los períodos de un indicador en la planilla del mes, del más viejo al más reciente: el que cierra en el mes (tenga
 * o no valor: editarlo es reemplazarlo) y los anteriores sin registro vigente. No se pide un período que terminó
 * antes de `desde` (alta del indicador o inicio del objetivo, "AAAA-MM-DD").
 */
export function periodosDePlanilla(o: {
    frecuencia: Frecuencia;
    mes: string;
    registrados: Iterable<string>;
    desde: string | null;
    maximo?: number;
}): PeriodoPlanilla[] {
    if (!FRECUENCIAS_PLANILLA.includes(o.frecuencia)) return [];
    const m = mesDeClave(o.mes);
    if (!m) return [];
    const registrados = new Set(Array.from(o.registrados));
    const lista: PeriodoPlanilla[] = [];
    const delMes = periodoQueCierraEn(o.frecuencia, o.mes);
    const pedido = (p: Periodo) => !o.desde || o.desde <= p.fin;
    if (delMes && pedido(delMes)) lista.push({ periodo: delMes, atrasado: false });
    // Los anteriores: desde el período previo al del mes (o, si el mes no cierra ninguno, el último que terminó
    // antes de él).
    let p = delMes ? periodoAnterior(o.frecuencia, delMes) : periodoAnterior(o.frecuencia, periodoDe(o.frecuencia, { anio: m.anio, mes: m.mes, dia: 1 }));
    for (let i = 0; i < (o.maximo ?? MAXIMO_ATRASADOS); i++) {
        if (!pedido(p)) break;
        if (!registrados.has(p.clave)) lista.push({ periodo: p, atrasado: true });
        p = periodoAnterior(o.frecuencia, p);
    }
    return lista.reverse();
}

// ── Celdas ────────────────────────────────────────────────────────────────

export interface EstadoCelda {
    /** El valor listo para guardar, o null (vacía o con error). */
    valor: number | null;
    /** Por qué el valor no sirve, o null. */
    error: string | null;
    cumplimiento: { estado: EstadoCumplimientoKpi; porcentaje: number } | null;
    /** Falta la observación que exige el valor (no cumple). */
    faltaObservacion: boolean;
}

/** Mínimo de caracteres de una observación obligatoria (el mismo que pide el servidor). */
export const MINIMO_OBSERVACION = 5;

/** Valida una celda de la planilla: el texto tipeado (o pegado), su observación y el indicador. */
export function estadoCelda(texto: string, observaciones: string, kpi: MetaKpi & { tipoValor: string }): EstadoCelda {
    if (!texto.trim()) return { valor: null, error: null, cumplimiento: null, faltaObservacion: false };
    const n = parsearNumero(texto);
    const error = errorDeValor(n, kpi.tipoValor);
    if (error || n === null) return { valor: null, error: error ?? 'Escribí un número', cumplimiento: null, faltaObservacion: false };
    const valor = redondearValor(n);
    const cumplimiento = calcularCumplimiento(valor, kpi);
    return { valor, error: null, cumplimiento, faltaObservacion: cumplimiento.estado === 'No Cumple' && observaciones.trim().length < MINIMO_OBSERVACION };
}

/**
 * Lo pegado desde una planilla de cálculo (una columna o un bloque): una lista de filas, cada una con sus celdas.
 * Sin saltos de línea es una sola celda.
 */
export function celdasPegadas(texto: string): string[][] {
    const filas = texto.replace(/\r\n?/g, '\n').split('\n');
    if (filas.length > 1 && filas[filas.length - 1] === '') filas.pop();
    return filas.map(f => f.split('\t'));
}
