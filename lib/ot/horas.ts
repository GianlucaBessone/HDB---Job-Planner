/**
 * Horas de una orden de trabajo. Se cargan una sola vez, en el registro de tiempos: la OT guarda por persona las horas
 * registradas y las que se cobran. La diferencia es el ajuste, que lleva motivo. Cálculo puro, sin base.
 *
 * Las horas cargadas a mano antes de este cambio quedan como ajuste sin motivo: no hizo falta convertir nada.
 */
import { r2 } from '@/lib/manoObra/costo';

export const ESTADOS_OT_CON_HORAS = ['ABIERTA', 'PAUSADA'] as const;

export interface FilaHorasOt { horas: number; horasRegistradas: number; motivoAjuste: string | null }

/** Cambia las horas registradas y conserva el ajuste. Con `reemplazar`, se cobra exactamente lo registrado. */
export function conRegistradas(f: FilaHorasOt, registradas: number, reemplazar = false): FilaHorasOt {
    const nuevas = r2(registradas);
    const horas = reemplazar ? nuevas : Math.max(0, r2(f.horas + nuevas - f.horasRegistradas));
    return { horas, horasRegistradas: nuevas, motivoAjuste: horas === nuevas ? null : f.motivoAjuste };
}

export interface RegistroVenta {
    operatorId: string;
    horas: number;
    extra: boolean;
    devolucion: boolean;
    /** en_ot: se cobra por la OT. sin_ot: se eligió "Sin OT". sin_elegir: falta decirlo. */
    orden: 'en_ot' | 'sin_ot' | 'sin_elegir';
}

export const ordenDeRegistro = (r: { ordenTrabajoId: string | null; sinOrdenTrabajo: boolean }): RegistroVenta['orden'] =>
    (r.ordenTrabajoId ? 'en_ot' : r.sinOrdenTrabajo ? 'sin_ot' : 'sin_elegir');

export interface HorasOtPersona { operatorId: string; horas: number; horasRegistradas: number; importe: number }

/**
 * Lo que se cobra por la mano de obra de un proyecto con órdenes de trabajo: lo de las OT, más las horas que no están en
 * ninguna a su valor hora. Las horas que una OT tiene cargadas a mano son, casi siempre, las mismas del registro que
 * todavía no se vincularon: se descuentan de las pendientes de esa persona para no cobrarlas dos veces.
 */
export function ventaConOrdenes(registros: readonly RegistroVenta[], enOt: readonly HorasOtPersona[], valorHora: (operatorId: string) => number, factorExtra: number) {
    const aMano = new Map<string, number>();
    for (const o of enOt) aMano.set(o.operatorId, (aMano.get(o.operatorId) ?? 0) + Math.max(0, o.horas - o.horasRegistradas));
    const fuera = new Map<string, { horas: number; venta: number; pendientes: number; ventaPendiente: number }>();
    for (const r of registros) {
        if (r.devolucion || r.orden === 'en_ot' || !(r.horas > 0)) continue;
        const p = fuera.get(r.operatorId) ?? { horas: 0, venta: 0, pendientes: 0, ventaPendiente: 0 };
        fuera.set(r.operatorId, p);
        const venta = r.horas * (r.extra ? factorExtra : 1) * valorHora(r.operatorId);
        if (r.orden === 'sin_elegir') { p.pendientes += r.horas; p.ventaPendiente += venta; } else { p.horas += r.horas; p.venta += venta; }
    }
    const personas = new Map<string, { enOt: number; fueraDeOt: number; horasEnOt: number; horasFuera: number }>();
    const persona = (id: string) => {
        const p = personas.get(id) ?? { enOt: 0, fueraDeOt: 0, horasEnOt: 0, horasFuera: 0 };
        personas.set(id, p);
        return p;
    };
    let horasAMano = 0;
    fuera.forEach((f, id) => {
        const cubiertas = Math.min(f.pendientes, aMano.get(id) ?? 0);
        horasAMano += cubiertas;
        const p = persona(id);
        p.fueraDeOt = r2(f.venta + (f.pendientes > 0 ? f.ventaPendiente * (1 - cubiertas / f.pendientes) : 0));
        p.horasFuera = r2(f.horas + f.pendientes - cubiertas);
    });
    for (const o of enOt) {
        const p = persona(o.operatorId);
        p.enOt = r2(p.enOt + o.importe);
        p.horasEnOt = r2(p.horasEnOt + o.horas);
    }
    const suma = (k: 'enOt' | 'fueraDeOt' | 'horasEnOt' | 'horasFuera') => r2(Array.from(personas.values()).reduce((a, p) => a + p[k], 0));
    return {
        personas,
        enOt: suma('enOt'),
        fueraDeOt: suma('fueraDeOt'),
        venta: r2(suma('enOt') + suma('fueraDeOt')),
        horasFuera: suma('horasFuera'),
        /** Horas del registro sin orden elegida que ya están cargadas a mano en una OT. */
        horasAMano: r2(horasAMano),
    };
}

// ── Órdenes de servicio ────────────────────────────────────────────

export interface HorasOs { operadorId: string; horas: number }

/** Personas a las que se les cobran más horas que las registradas en el proyecto, contando las otras OS. */
export function horasSinRegistro(cobradas: readonly HorasOs[], otrasOs: readonly HorasOs[], registradas: readonly HorasOs[]) {
    const total = (l: readonly HorasOs[], id: string) => r2(l.filter((x) => x.operadorId === id).reduce((a, x) => a + (x.horas > 0 ? x.horas : 0), 0));
    return Array.from(new Set(cobradas.map((c) => c.operadorId).filter(Boolean))).flatMap((operadorId) => {
        const enEsta = total(cobradas, operadorId);
        const otras = total(otrasOs, operadorId);
        const registro = total(registradas, operadorId);
        const faltan = r2(Math.min(enEsta, enEsta + otras - registro));
        return faltan > 0 ? [{ operadorId, enEsta, otras, registro, faltan }] : [];
    });
}
