/**
 * Panel de rentabilidad: avance, costo proyectado al cierre, margen de referencia, alertas y qué tan confiables son
 * los datos de cada proyecto. Cálculo puro, sin base. Todo sin IVA.
 */
import { r2 } from '@/lib/manoObra/costo';
import type { Cuenta, FilaCuenta } from '@/lib/costos/calculo';

export const MARGEN_MINIMO_DEFECTO = 20;
/** Con menos avance, dividir por él da proyecciones disparatadas. */
export const AVANCE_MINIMO = 0.1;
/** Diferencia tolerada entre lo proyectado y lo previsto antes de avisar. */
const TOLERANCIA_PROYECCION = 0.05;

// ── Avance y proyección ────────────────────────────────────────────

/** Avance por tareas completadas, pesadas por sus horas. null si no hay tareas con horas. */
export function avanceTareas(tareas: readonly { horasEstimadas: number; completada: boolean }[]): number | null {
    const total = tareas.reduce((a, t) => a + t.horasEstimadas, 0);
    return total > 0 ? tareas.filter((t) => t.completada).reduce((a, t) => a + t.horasEstimadas, 0) / total : null;
}

export interface Proyeccion {
    costo: number;
    /** tareas: según el avance de las tareas; horas: según las horas estimadas; previsto: lo que queda del presupuesto. */
    metodo: 'tareas' | 'horas' | 'previsto';
}

export interface DatosProyeccion {
    finalizado: boolean;
    cuenta: Cuenta;
    avance: number | null;
    horas: number;
    horasEstimadas: number;
}

/**
 * Costo al cierre de una obra en curso. La mano de obra se proyecta por el avance; el resto de los rubros, con
 * presupuesto, llega al menos a lo previsto y, sin presupuesto, queda en lo cargado. null si no hay con qué estimar.
 */
export function proyectarCosto({ finalizado, cuenta, avance, horas, horasEstimadas }: DatosProyeccion): Proyeccion | null {
    if (finalizado || cuenta.costo === null) return null;
    const manoObra = cuenta.filas.find((f) => f.id === 'mano_obra')?.costo ?? 0;
    const porTareas = avance !== null && avance >= AVANCE_MINIMO && manoObra > 0 ? manoObra / avance : null;

    if (cuenta.previsto) {
        const alMenosPrevisto = (f: FilaCuenta) => Math.max(f.costo ?? 0, f.previsto ?? 0);
        const costo = cuenta.filas.reduce((a, f) => a + (f.id === 'mano_obra' && porTareas !== null ? porTareas : alMenosPrevisto(f)), 0);
        return { costo: r2(costo), metodo: porTareas !== null ? 'tareas' : 'previsto' };
    }
    const resto = cuenta.costo - manoObra;
    if (porTareas !== null) return { costo: r2(resto + porTareas), metodo: 'tareas' };
    if (manoObra > 0 && horasEstimadas > 0 && horas >= horasEstimadas * AVANCE_MINIMO) {
        return { costo: r2(resto + manoObra * Math.max(1, horasEstimadas / horas)), metodo: 'horas' };
    }
    return null;
}

// ── Margen de referencia ───────────────────────────────────────────

export interface Referencia {
    /**
     * final: proyecto terminado. a_la_fecha: en curso sin presupuesto (la venta crece con el trabajo, así que se compara
     * con lo gastado). proyectado: en curso con presupuesto (la venta ya es la total: se compara con el costo al cierre).
     */
    tipo: 'final' | 'a_la_fecha' | 'proyectado';
    venta: number;
    costo: number;
    margen: number;
    porcentaje: number | null;
}

export function margenReferencia(cuenta: Cuenta, finalizado: boolean, proyeccion: Proyeccion | null): Referencia | null {
    if (cuenta.costo === null) return null;
    const proyectado = !finalizado && cuenta.previsto !== null && proyeccion !== null;
    const costo = proyectado ? proyeccion.costo : cuenta.costo;
    return {
        tipo: finalizado ? 'final' : proyectado ? 'proyectado' : 'a_la_fecha',
        venta: cuenta.venta,
        costo,
        margen: r2(cuenta.venta - costo),
        porcentaje: cuenta.venta > 0 ? (cuenta.venta - costo) / cuenta.venta : null,
    };
}

// ── Confianza de los datos ─────────────────────────────────────────

export type Confianza = 'completo' | 'aproximado' | 'incompleto' | 'sin_movimiento';
export const CONFIANZA_LABEL: Record<Confianza, string> = {
    completo: 'Completos',
    aproximado: 'Aproximados',
    incompleto: 'Incompletos',
    sin_movimiento: 'Sin movimiento',
};

export interface DatosConfianza {
    finalizado: boolean;
    conMovimiento: boolean;
    costoManoObraAproximado: boolean;
    faltantes: { horasSinCosto: number; horasSinOrden: number; horasAMano: number; materialesSinCosto: number; materialesAproximados: number; viajesSinRendir: number; alquileresAbiertos: number; combustibleRepetido: number; rubrosSinCargar: string[]; facturasDeMas: number; facturasRepetidas: number; facturasSueltas: number };
    faltantesPrevisto: { horasSinCosto: number; materialesSinCosto: number; adicionalesSinCosto: number } | null;
}

const cuantos = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-AR')} ${n === 1 ? uno : varios}`;

export const previstoIncompleto = (f: DatosConfianza['faltantesPrevisto']) => f !== null && f.horasSinCosto + f.materialesSinCosto + f.adicionalesSinCosto > 0;

/** Incompleto: falta sumar costos, el margen real es menor. Aproximado: está todo, pero algún importe puede cambiar. */
export function confianzaDatos({ finalizado, conMovimiento, costoManoObraAproximado, faltantes: f, faltantesPrevisto }: DatosConfianza): { nivel: Confianza; motivos: string[] } {
    if (!conMovimiento) return { nivel: 'sin_movimiento', motivos: ['Todavía no tiene horas, materiales ni costos cargados'] };
    const faltan = [
        f.horasSinCosto > 0 && `${f.horasSinCosto.toLocaleString('es-AR')} h de personas sin costo`,
        f.materialesSinCosto > 0 && `${cuantos(f.materialesSinCosto, 'material', 'materiales')} sin costo`,
        finalizado && f.rubrosSinCargar.length > 0 && `Sin costo cargado: ${f.rubrosSinCargar.join(', ')}`,
    ].filter((x): x is string => Boolean(x));
    const dudosos = [
        costoManoObraAproximado && 'Horas anteriores al primer costo de mano de obra cargado',
        f.horasSinOrden > 0 && `${f.horasSinOrden.toLocaleString('es-AR')} h sin elegir orden de trabajo: lo que se cobra es estimado`,
        f.horasAMano > 0 && `${f.horasAMano.toLocaleString('es-AR')} h cargadas a mano en órdenes de trabajo, sin vincular al registro`,
        f.materialesAproximados > 0 && `${cuantos(f.materialesAproximados, 'material', 'materiales')} con costo aproximado`,
        f.viajesSinRendir > 0 && `${cuantos(f.viajesSinRendir, 'viaje', 'viajes')} sin cerrar`,
        f.alquileresAbiertos > 0 && `${cuantos(f.alquileresAbiertos, 'alquiler', 'alquileres')} sin fecha de fin`,
        f.combustibleRepetido > 0 && 'El combustible puede estar contado dos veces',
        f.facturasDeMas > 0 && `${cuantos(f.facturasDeMas, 'costo cargado', 'costos cargados')} por menos de lo facturado`,
        f.facturasRepetidas > 0 && cuantos(f.facturasRepetidas, 'factura puede estar contada dos veces', 'facturas pueden estar contadas dos veces'),
        f.facturasSueltas > 0 && `${cuantos(f.facturasSueltas, 'factura asignada', 'facturas asignadas')} a algo que ya no está en el proyecto`,
        previstoIncompleto(faltantesPrevisto) && 'Al costo previsto le faltan costos',
    ].filter((x): x is string => Boolean(x));
    return { nivel: faltan.length ? 'incompleto' : dudosos.length ? 'aproximado' : 'completo', motivos: [...faltan, ...dudosos] };
}

// ── Alertas ────────────────────────────────────────────────────────

export const ALERTAS = ['perdida', 'supera_previsto', 'margen_bajo', 'proyeccion_alta', 'horas_excedidas'] as const;
export type AlertaId = (typeof ALERTAS)[number];
export const ALERTA_INFO: Record<AlertaId, { label: string; tono: 'danger' | 'warning' }> = {
    perdida: { label: 'Pierde plata', tono: 'danger' },
    supera_previsto: { label: 'Superó el costo previsto', tono: 'danger' },
    margen_bajo: { label: 'Margen bajo', tono: 'warning' },
    proyeccion_alta: { label: 'Va a superar lo previsto', tono: 'warning' },
    horas_excedidas: { label: 'Superó las horas', tono: 'warning' },
};

export interface DatosAlertas {
    conMovimiento: boolean;
    referencia: Referencia | null;
    costo: number | null;
    /** null también si al previsto le faltan costos: compararlo daría alertas falsas. */
    previsto: number | null;
    proyectado: number | null;
    horas: number;
    horasPrevistas: number;
    /** Porcentaje (20 = 20 %). */
    margenMinimo: number;
}

/** De la más grave a la más leve. */
export function alertasProyecto(d: DatosAlertas): AlertaId[] {
    if (!d.conMovimiento) return [];
    const r = d.referencia;
    const pierde = r !== null && r.margen < 0;
    const supera = d.previsto !== null && d.costo !== null && d.costo > d.previsto;
    const activas: Record<AlertaId, boolean> = {
        perdida: pierde,
        supera_previsto: supera,
        margen_bajo: !pierde && r !== null && r.porcentaje !== null && r.porcentaje * 100 < d.margenMinimo,
        proyeccion_alta: !supera && d.previsto !== null && d.proyectado !== null && d.proyectado > d.previsto * (1 + TOLERANCIA_PROYECCION),
        horas_excedidas: d.horasPrevistas > 0 && d.horas > d.horasPrevistas,
    };
    return ALERTAS.filter((a) => activas[a]);
}

// ── Filas y totales ────────────────────────────────────────────────

export interface FilaPanel {
    id: string;
    codigo: string | null;
    nombre: string;
    clienteId: string | null;
    cliente: string;
    tipo: string;
    estado: string;
    finalizado: boolean;
    presupuesto: string | null;
    /** Desde cuándo y hasta cuándo se trabajó (YYYY-MM-DD). Una obra en curso llega hasta hoy. */
    desde: string | null;
    hasta: string | null;
    avance: number | null;
    horas: number;
    horasPrevistas: number;
    venta: number;
    previsto: number | null;
    costo: number;
    proyeccion: Proyeccion | null;
    referencia: Referencia;
    /** Margen esperado al cotizar (0,35 = 35 %). */
    margenPrevisto: number | null;
    rubros: { id: string; label: string; venta: number | null; previsto: number | null; costo: number }[];
    alertas: AlertaId[];
    confianza: Confianza;
    motivos: string[];
}

export interface RespuestaPanel { filas: FilaPanel[]; margenMinimo: number; puedeConfigurar: boolean; actualizado: string;
    /** Facturas de proveedores que nadie asignó todavía. null: sin permiso para verlas o falta la migración. */
    facturasPendientes: { cantidad: number; importe: number } | null;
}

/** Un proyecto entra en el período si se trabajó en él en algún momento. Sin fechas, solo entra sin período. */
export function enPeriodo(f: Pick<FilaPanel, 'desde' | 'hasta'>, desde: string, hasta: string): boolean {
    if (!desde && !hasta) return true;
    const inicio = f.desde ?? f.hasta;
    const fin = f.hasta ?? f.desde;
    if (!inicio || !fin) return false;
    return (!hasta || inicio <= hasta) && (!desde || fin >= desde);
}

export function totalesPanel(filas: readonly FilaPanel[]) {
    const suma = (f: (x: FilaPanel) => number, de: readonly FilaPanel[] = filas) => r2(de.reduce((a, x) => a + f(x), 0));
    const conDatos = filas.filter((f) => f.confianza !== 'sin_movimiento');
    const venta = suma((f) => f.referencia.venta, conDatos);
    const margen = suma((f) => f.referencia.margen, conDatos);
    const conPrevisto = filas.filter((f) => f.previsto !== null && f.confianza !== 'sin_movimiento');
    const previsto = suma((f) => f.previsto!, conPrevisto);
    return {
        proyectos: filas.length,
        conDatos: conDatos.length,
        completos: filas.filter((f) => f.confianza === 'completo').length,
        incompletos: filas.filter((f) => f.confianza === 'incompleto').length,
        venta,
        costo: suma((f) => f.costo, conDatos),
        margen,
        porcentaje: venta > 0 ? margen / venta : null,
        proyectados: conDatos.filter((f) => f.referencia.tipo === 'proyectado').length,
        /** Costo al cierre (o final) contra lo previsto, solo de los proyectos con presupuesto. */
        desvio: conPrevisto.length ? { importe: r2(suma((f) => f.referencia.costo, conPrevisto) - previsto), previsto, proyectos: conPrevisto.length } : null,
        horas: suma((f) => f.horas),
        conAlertas: filas.filter((f) => f.alertas.length > 0).length,
    };
}

/** Margen por cliente, del que menos deja al que más. */
export function margenPorCliente(filas: readonly FilaPanel[]) {
    const m = new Map<string, { clienteId: string; cliente: string; venta: number; margen: number; proyectos: number }>();
    for (const f of filas) {
        if (f.confianza === 'sin_movimiento') continue;
        const clave = f.clienteId ?? f.cliente;
        const c = m.get(clave) ?? { clienteId: clave, cliente: f.cliente || 'Sin cliente', venta: 0, margen: 0, proyectos: 0 };
        c.venta = r2(c.venta + f.referencia.venta);
        c.margen = r2(c.margen + f.referencia.margen);
        c.proyectos++;
        m.set(clave, c);
    }
    return Array.from(m.values()).sort((a, b) => a.margen - b.margen);
}
