/**
 * Costo de la hora de cada persona: lo que le cuesta a la empresa, con cargas sociales. Cálculo puro (sin base).
 *
 * No es el valor hora que se cobra (lib/manoObra/tarifa.ts). Para una persona, un día y un proyecto:
 *
 *   base    = costo propio de la persona, o el costo de su posición ese día
 *   costo   = base × (1 + recargo) × (hora extra ? factor : 1)
 *   recargo = el del proyecto si tiene; si no, el del cliente; si no, 0 %
 *
 * Todo tiene fecha de vigencia: cambiar un costo o una posición no modifica lo ya trabajado. Una fecha anterior al
 * primer costo cargado usa ese primer costo y queda marcada como aproximada. Sin costo cargado no se calcula en $0:
 * las horas quedan en `horasSinCosto`.
 */

export interface ConVigencia {
    vigenteDesde: string; // YYYY-MM-DD
}
export interface CondicionPersona extends ConVigencia {
    categoriaId: string | null;
    /** Costo propio; null = el de la posición. */
    costoHora: number | null;
}
export interface CostoPosicion extends ConVigencia {
    costoHora: number;
}
export interface Recargo extends ConVigencia {
    porcentaje: number;
}
export interface FactorExtra extends ConVigencia {
    factor: number;
}

export interface TablaCostos {
    condiciones: Map<string, CondicionPersona[]>;
    /** Posición actual (Operator.manoObraCategoriaId), para quien no tiene condiciones cargadas. */
    posicionActual: Map<string, string | null>;
    posiciones: Map<string, CostoPosicion[]>;
    recargosCliente: Recargo[];
    recargosProyecto: Recargo[];
    factoresExtra: FactorExtra[];
}

export const FACTOR_EXTRA_POR_DEFECTO = 2;

export type OrigenCosto = 'persona' | 'posicion' | 'sin_costo';
export type OrigenRecargo = 'proyecto' | 'cliente';

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** La fila que rige en una fecha: la última que empezó ese día o antes. No hace falta que vengan ordenadas. */
export function vigenteEn<T extends ConVigencia>(filas: readonly T[] | undefined, fecha: string): T | null {
    let mejor: T | null = null;
    for (const f of filas || []) if (f.vigenteDesde <= fecha && (!mejor || f.vigenteDesde > mejor.vigenteDesde)) mejor = f;
    return mejor;
}

/** Como `vigenteEn`, pero antes de la primera fila usa la primera (`aproximado`). */
function vigenteOPrimera<T extends ConVigencia>(filas: readonly T[] | undefined, fecha: string): { fila: T; aproximado: boolean } | null {
    const fila = vigenteEn(filas, fecha);
    if (fila) return { fila, aproximado: false };
    if (!filas?.length) return null;
    return { fila: filas.reduce((a, b) => (b.vigenteDesde < a.vigenteDesde ? b : a)), aproximado: true };
}

export interface CostoBase {
    costoHora: number | null;
    origen: OrigenCosto;
    categoriaId: string | null;
    aproximado: boolean;
}

/** Costo hora de una persona en una fecha, sin recargo ni extras. */
export function costoBase(t: TablaCostos, operatorId: string, fecha: string): CostoBase {
    const cond = vigenteOPrimera(t.condiciones.get(operatorId), fecha);
    const categoriaId = cond ? cond.fila.categoriaId : t.posicionActual.get(operatorId) ?? null;
    if (cond && cond.fila.costoHora !== null) {
        return { costoHora: cond.fila.costoHora, origen: 'persona', categoriaId, aproximado: cond.aproximado };
    }
    const pos = categoriaId ? vigenteOPrimera(t.posiciones.get(categoriaId), fecha) : null;
    if (!pos) return { costoHora: null, origen: 'sin_costo', categoriaId, aproximado: false };
    return { costoHora: pos.fila.costoHora, origen: 'posicion', categoriaId, aproximado: pos.aproximado || Boolean(cond?.aproximado) };
}

/** Costo hora de una posición en una fecha, sin recargo ni extras: para cotizar, cuando todavía no se sabe quién va. */
export function costoDePosicion(t: Pick<TablaCostos, 'posiciones'>, categoriaId: string, fecha: string): number | null {
    return vigenteOPrimera(t.posiciones.get(categoriaId), fecha)?.fila.costoHora ?? null;
}

/** Recargo que rige en una fecha. El del proyecto reemplaza al del cliente (no se suman), aunque sea 0. */
export function recargoEn(t: Pick<TablaCostos, 'recargosCliente' | 'recargosProyecto'>, fecha: string): { porcentaje: number; origen: OrigenRecargo } | null {
    const p = vigenteEn(t.recargosProyecto, fecha);
    if (p) return { porcentaje: p.porcentaje, origen: 'proyecto' };
    const c = vigenteEn(t.recargosCliente, fecha);
    return c ? { porcentaje: c.porcentaje, origen: 'cliente' } : null;
}

export function factorExtraEn(filas: readonly FactorExtra[], fecha: string): number {
    return vigenteEn(filas, fecha)?.factor ?? FACTOR_EXTRA_POR_DEFECTO;
}

export interface RegistroHoras {
    operatorId: string;
    fecha: string;
    horas: number;
    extra: boolean;
    devolucion: boolean;
}

export interface ManoObraPersona {
    operatorId: string;
    /** Horas trabajadas (las extras cuentan una vez). */
    horas: number;
    horasExtra: number;
    /** Lo que se cobra: horas × valor hora, extras dobles. */
    venta: number;
    costo: number;
    /** Costo promedio de una hora normal, con recargo. null si ninguna hora tiene costo. */
    costoHora: number | null;
    origenCosto: OrigenCosto;
    horasSinCosto: number;
    aproximado: boolean;
}

export interface ResumenManoObra {
    personas: ManoObraPersona[];
    horas: number;
    horasExtra: number;
    /** Horas de devolución: no se cobran ni se costean. */
    horasDevolucion: number;
    venta: number;
    costo: number;
    horasSinCosto: number;
    aproximado: boolean;
}

/** Factor con el que se cobran las horas extra: el mismo que usa el cobro de las órdenes de servicio. */
export const FACTOR_EXTRA_VENTA = 2;

/** Horas, venta y costo de un proyecto por persona. `valorHora` da lo que se cobra por la hora de cada uno. */
export function resumirManoObra(registros: readonly RegistroHoras[], t: TablaCostos, valorHora: (operatorId: string) => number): ResumenManoObra {
    type Acum = Omit<ManoObraPersona, 'costoHora'> & { equivalentes: number };
    const porPersona = new Map<string, Acum>();
    let horasDevolucion = 0;
    for (const r of registros) {
        const horas = r.horas > 0 ? r.horas : 0;
        if (!horas) continue;
        if (r.devolucion) { horasDevolucion += horas; continue; }
        const p: Acum = porPersona.get(r.operatorId)
            || { operatorId: r.operatorId, horas: 0, horasExtra: 0, venta: 0, costo: 0, origenCosto: 'sin_costo', horasSinCosto: 0, aproximado: false, equivalentes: 0 };
        porPersona.set(r.operatorId, p);
        p.horas += horas;
        if (r.extra) p.horasExtra += horas;
        p.venta += horas * (r.extra ? FACTOR_EXTRA_VENTA : 1) * valorHora(r.operatorId);

        const base = costoBase(t, r.operatorId, r.fecha);
        if (base.costoHora === null) { p.horasSinCosto += horas; continue; }
        const equivalentes = horas * (r.extra ? factorExtraEn(t.factoresExtra, r.fecha) : 1);
        p.equivalentes += equivalentes;
        p.costo += equivalentes * base.costoHora * (1 + (recargoEn(t, r.fecha)?.porcentaje ?? 0) / 100);
        p.origenCosto = base.origen;
        if (base.aproximado) p.aproximado = true;
    }
    const personas = Array.from(porPersona.values())
        .map(({ equivalentes, ...p }) => ({
            ...p,
            horas: r2(p.horas),
            horasExtra: r2(p.horasExtra),
            venta: r2(p.venta),
            costo: r2(p.costo),
            horasSinCosto: r2(p.horasSinCosto),
            costoHora: equivalentes > 0 ? r2(p.costo / equivalentes) : null,
        }))
        .sort((a, b) => b.horas - a.horas);
    const suma = (k: 'horas' | 'horasExtra' | 'venta' | 'costo' | 'horasSinCosto') => r2(personas.reduce((a, p) => a + p[k], 0));
    return {
        personas,
        horas: suma('horas'),
        horasExtra: suma('horasExtra'),
        horasDevolucion: r2(horasDevolucion),
        venta: suma('venta'),
        costo: suma('costo'),
        horasSinCosto: suma('horasSinCosto'),
        aproximado: personas.some((p) => p.aproximado),
    };
}

/** Margen sobre lo que se cobra. El porcentaje es null si no hay venta. */
export function margen(venta: number, costo: number): { importe: number; porcentaje: number | null } {
    return { importe: r2(venta - costo), porcentaje: venta > 0 ? (venta - costo) / venta : null };
}
