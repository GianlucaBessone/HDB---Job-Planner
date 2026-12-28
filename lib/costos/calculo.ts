/**
 * Costos reales de un proyecto, sin mano de obra (esa parte está en lib/manoObra/costo.ts). Cálculo puro, sin base:
 * lo usan el servidor, las pantallas y las pruebas.
 *
 * Todos los importes son lo que le cuesta a la empresa, sin IVA, para compararlos con la venta neta.
 */
import { r2 } from '@/lib/manoObra/costo';

// ── Catálogos ──────────────────────────────────────────────────────

export const CLASES_RECURSO = ['vehiculo', 'equipo'] as const;
export type ClaseRecurso = (typeof CLASES_RECURSO)[number];
export const CLASE_LABEL: Record<ClaseRecurso, string> = { vehiculo: 'Vehículo', equipo: 'Equipo' };

export const PROPIEDADES = ['propio', 'alquilado'] as const;
export type Propiedad = (typeof PROPIEDADES)[number];
export const PROPIEDAD_LABEL: Record<Propiedad, string> = { propio: 'Propio', alquilado: 'Alquilado' };

export const UNIDADES_RECURSO = ['km', 'hora', 'dia', 'semana', 'mes'] as const;
export type UnidadRecurso = (typeof UNIDADES_RECURSO)[number];
/** `total`: un importe único, sin cantidad (un subcontrato, un flete). */
export const UNIDADES_COSTO = [...UNIDADES_RECURSO, 'total'] as const;
export type UnidadCosto = (typeof UNIDADES_COSTO)[number];
export const UNIDAD_LABEL: Record<UnidadCosto, string> = { km: 'km', hora: 'hora', dia: 'día', semana: 'semana', mes: 'mes', total: 'importe único' };
const UNIDAD_PLURAL: Record<UnidadCosto, string> = { km: 'km', hora: 'horas', dia: 'días', semana: 'semanas', mes: 'meses', total: '' };

export function cantidadTxt(cantidad: number, unidad: string): string {
    if (unidad === 'total') return 'Importe único';
    const u = unidad as UnidadCosto;
    return `${cantidad.toLocaleString('es-AR', { maximumFractionDigits: 2 })} ${cantidad === 1 ? UNIDAD_LABEL[u] ?? unidad : UNIDAD_PLURAL[u] ?? unidad}`;
}

export const RUBROS_COSTO = ['vehiculo', 'equipo', 'subcontrato', 'viatico', 'otro'] as const;
export type RubroCosto = (typeof RUBROS_COSTO)[number];
export const RUBRO_LABEL: Record<RubroCosto, string> = {
    vehiculo: 'Vehículos',
    equipo: 'Equipos y alquileres',
    subcontrato: 'Subcontratos',
    viatico: 'Viajes y viáticos',
    otro: 'Otros costos',
};

// ── Períodos ───────────────────────────────────────────────────────

const DIAS_POR_UNIDAD: Record<string, number> = { dia: 1, semana: 7, mes: 30 };

/** Se puede dejar abierto (sigue sumando hasta hoy) solo lo que se paga por tiempo de calendario. */
export const admiteEnCurso = (unidad: string) => unidad in DIAS_POR_UNIDAD;

/** Días, semanas o meses entre dos fechas, las dos incluidas. Semanas y meses (30 días) en proporción. */
export function periodos(unidad: string, desde: string, hasta: string): number {
    const dias = Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000) + 1;
    return dias > 0 ? r2(dias / (DIAS_POR_UNIDAD[unidad] ?? 1)) : 0;
}

export interface CargaCosto {
    fecha: string;
    enCurso: boolean;
    cantidad: number;
    unidad: string;
    costoUnitario: number;
}

/** Cantidad y total de una carga. Un alquiler en curso suma hasta hoy. */
export function valorizarCarga(c: CargaCosto, hoy: string): { cantidad: number; total: number } {
    const cantidad = c.enCurso ? periodos(c.unidad, c.fecha, hoy) : c.cantidad;
    return { cantidad, total: r2(cantidad * c.costoUnitario) };
}

// ── Materiales ─────────────────────────────────────────────────────

/**
 * El 20/10/2026 se importaron los costos de proveedor. Antes, el campo "costo" del catálogo tenía valores que no
 * eran costos (en general, el precio sin IVA): lo cargado antes usa el primer costo importado y queda aproximado.
 */
export const COSTOS_MATERIAL_DESDE = '2026-10-21';

export interface CambioCosto {
    /** Fecha y hora del cambio (ISO). */
    en: string;
    anterior: number;
}

/**
 * Costo de un producto en un momento: si después cambió, el valor anterior al primer cambio; si no, el actual.
 * Devuelve null si no tenía costo: no se calcula en $ 0.
 */
export function costoMaterialEn(costoActual: number, cambios: readonly CambioCosto[], momento: string): { costo: number | null; aproximado: boolean } {
    const aproximado = momento < COSTOS_MATERIAL_DESDE;
    const desde = aproximado ? COSTOS_MATERIAL_DESDE : momento;
    let primero: CambioCosto | null = null;
    for (const c of cambios) if (c.en > desde && (!primero || c.en < primero.en)) primero = c;
    // Sin costo en ese momento (se cargó después): el actual, aproximado
    if (primero && !(primero.anterior > 0)) return { costo: costoActual > 0 ? costoActual : null, aproximado: true };
    const costo = primero ? primero.anterior : costoActual;
    return { costo: costo > 0 ? costo : null, aproximado };
}

// ── Cuenta del proyecto ────────────────────────────────────────────

export interface FilaCuenta {
    id: string;
    label: string;
    /** Lo que se cobra, sin IVA. null: no se cobra por separado. */
    venta: number | null;
    /** null: sin permiso para verlo. */
    costo: number | null;
    /** Costo previsto en el presupuesto. null o ausente: no hay o no se puede ver. */
    previsto?: number | null;
}

export interface Cuenta {
    filas: FilaCuenta[];
    venta: number;
    /** null si hay un costo que no se puede ver: mostrar la suma sin él dejaría deducirlo o confundiría. */
    costo: number | null;
    costoVisible: number;
    margen: { importe: number; porcentaje: number | null } | null;
    /** Costo previsto y margen esperado al cotizar. null si no hay presupuesto o hay un costo que no se puede ver. */
    previsto: { costo: number; margen: { importe: number; porcentaje: number | null } } | null;
}

const margenDe = (venta: number, costo: number) => ({ importe: r2(venta - costo), porcentaje: venta > 0 ? (venta - costo) / venta : null });

/** Suma las filas. Con algún costo oculto no hay costo total ni margen (tampoco previstos). */
export function armarCuenta(filas: FilaCuenta[], conPrevisto = false): Cuenta {
    const venta = r2(filas.reduce((a, f) => a + (f.venta ?? 0), 0));
    const costoVisible = r2(filas.reduce((a, f) => a + (f.costo ?? 0), 0));
    const costo = filas.some((f) => f.costo === null) ? null : costoVisible;
    const previsto = !conPrevisto || filas.some((f) => f.previsto === null || f.previsto === undefined) ? null : r2(filas.reduce((a, f) => a + f.previsto!, 0));
    return {
        filas, venta, costo, costoVisible,
        margen: costo === null ? null : margenDe(venta, costo),
        previsto: previsto === null ? null : { costo: previsto, margen: margenDe(venta, previsto) },
    };
}
