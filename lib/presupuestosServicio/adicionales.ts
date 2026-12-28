/**
 * Vehículos, equipos, subcontratos, viáticos y otros rubros de un presupuesto. Puro: sin base ni React.
 *
 * Cada línea tiene un precio (lo que se cobra, con o sin IVA según la lista) y un costo previsto (lo que le va a
 * costar a la empresa, sin IVA). Con precio 0 no se cobra aparte: no aparece en el documento del cliente, pero su
 * costo cuenta en el margen esperado.
 */
import { RUBROS_COSTO, UNIDADES_COSTO, cantidadTxt, type RubroCosto, type UnidadCosto } from '@/lib/costos/calculo';
import { MEDIOS_TRANSPORTE, kmTotales, precalcularCostos, type OpcionesPrecalculo, type ValoresTarifa } from '@/lib/viajes';
import { r2 } from '@/lib/manoObra/costo';

export const UNIDADES_ADICIONAL = [...UNIDADES_COSTO, 'unidad'] as const;
export type UnidadAdicional = (typeof UNIDADES_ADICIONAL)[number];
export const UNIDAD_ADICIONAL_LABEL: Record<UnidadAdicional, string> = { km: 'km', hora: 'hora', dia: 'día', semana: 'semana', mes: 'mes', total: 'importe único', unidad: 'unidad' };

/** Unidad en el documento: "días", "km"… Sin unidad para un importe único. */
export function unidadDocumento(unidad: string, cantidad: number): string | null {
    if (unidad === 'total') return null;
    if (unidad === 'unidad') return 'u.';
    return cantidadTxt(cantidad, unidad as UnidadCosto).split(' ').slice(1).join(' ');
}

/** Precio de venta para un costo neto y un recargo, en la convención de la lista (con o sin IVA). */
export function precioDesdeCosto(costo: number, recargo: number, ivaPorcentaje: number, ivaDiscriminado: boolean): number {
    return r2(costo * (1 + recargo / 100) * (ivaDiscriminado ? 1 : 1 + ivaPorcentaje / 100));
}

export interface CostoAdicionales {
    porRubro: Record<RubroCosto, number>;
    /** Líneas sin costo cargado: no se suman como $ 0. */
    sinCosto: number;
}

export function costoAdicionales(lineas: readonly { rubro: string; cantidad: number; costoUnitario?: number | null }[]): CostoAdicionales {
    const porRubro = Object.fromEntries(RUBROS_COSTO.map((r) => [r, 0])) as Record<RubroCosto, number>;
    let sinCosto = 0;
    for (const l of lineas) {
        if (l.costoUnitario === null || l.costoUnitario === undefined) sinCosto++;
        else porRubro[l.rubro as RubroCosto] += l.cantidad * l.costoUnitario;
    }
    for (const r of RUBROS_COSTO) porRubro[r] = r2(porRubro[r]);
    return { porRubro, sinCosto };
}

// ── Viaje ──────────────────────────────────────────────────────────

export interface OpcionesViaje extends OpcionesPrecalculo {
    personas: number;
    dias: number;
    noches: number;
    /** Cuántas veces se hace el recorrido. */
    viajes: number;
}

export interface LineaViaje { descripcion: string; unidad: UnidadAdicional; cantidad: number; costoUnitario: number }

/** Líneas de viáticos de una obra con los valores de referencia de Viajes y viáticos. */
export function lineasDeViaje(t: ValoresTarifa, o: OpcionesViaje): LineaViaje[] {
    const personas = Math.max(0, o.personas);
    const lineas: LineaViaje[] = [];
    const medio = MEDIOS_TRANSPORTE.find((m) => m.value === o.medioTransporte);
    const km = r2(kmTotales(o.kmIda, o.idaYVuelta) * Math.max(0, o.viajes));
    if (medio?.tarifa && km > 0) lineas.push({ descripcion: 'Traslados', unidad: 'km', cantidad: km, costoUnitario: t[medio.tarifa] || 0 });
    for (const c of precalcularCostos(t, { ...o, kmIda: 0 })) {
        const noche = c.base === 'por_persona_noche';
        const cantidad = r2(personas * Math.max(0, noche ? o.noches : o.dias));
        if (cantidad > 0) lineas.push({ descripcion: `${(c.descripcion || '').split(' (')[0]}, por persona y ${noche ? 'noche' : 'día'}`, unidad: 'unidad', cantidad, costoUnitario: c.monto });
    }
    return lineas;
}
