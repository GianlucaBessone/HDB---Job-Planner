/**
 * Facturas de proveedores en los proyectos. Cálculo puro, sin base: lo usan el servidor, las pantallas y las pruebas.
 *
 * Cada parte de una factura hace una sola cosa:
 *  - suma: nadie lo había cargado, así que es un costo nuevo del proyecto;
 *  - respalda: ya está contado (un costo cargado, un viaje o los materiales usados). Se contrasta y no suma;
 *  - general: no es de un proyecto.
 */
import { r2 } from '@/lib/manoObra/costo';
import { RUBROS_COSTO, RUBRO_LABEL, type RubroCosto } from '@/lib/costos/calculo';

export const MODOS_ASIGNACION = ['suma', 'respalda', 'general'] as const;
export type ModoAsignacion = (typeof MODOS_ASIGNACION)[number];

export const RUBROS_FACTURA = ['materiales', ...RUBROS_COSTO] as const;
export type RubroFactura = 'materiales' | RubroCosto;
export const RUBRO_FACTURA_LABEL: Record<RubroFactura, string> = { materiales: 'Materiales', ...RUBRO_LABEL };

// ── Importe ────────────────────────────────────────────────────────

export interface ImportesFactura {
    tipoComprobante?: string | null;
    letraComprobante?: string | null;
    iva21: number;
    iva10_5: number;
    iva27: number;
    percepcionesIva: number;
    percepcionesIibb: number;
    total: number;
}

/** "Factura C" o "Tique Factura A": a veces la letra está en el tipo. */
const letraDe = (f: ImportesFactura) => (f.letraComprobante || f.tipoComprobante?.match(/\s([ABCM])$/i)?.[1] || '').trim().toUpperCase();

export const esNotaDeCredito = (f: Pick<ImportesFactura, 'tipoComprobante'>) => /cr[eé]dito|^\s*NC\b/i.test(f.tipoComprobante || '');

/**
 * Lo que la factura le cuesta a la empresa, siempre positivo. Se calcula desde el total, porque los netos se cargan de
 * formas distintas: sin el IVA y las percepciones, que se recuperan. En las B y C el IVA no se recupera: cuesta el total.
 */
export function netoFactura(f: ImportesFactura): number {
    const total = Math.abs(f.total);
    const iva = ['B', 'C'].includes(letraDe(f)) ? 0 : f.iva21 + f.iva10_5 + f.iva27;
    const neto = r2(total - Math.abs(iva) - Math.abs(f.percepcionesIva + f.percepcionesIibb));
    return neto > 0 ? neto : r2(total);
}

/** Una nota de crédito resta del costo. */
export const importeConSigno = (f: Pick<ImportesFactura, 'tipoComprobante'>, importe: number) => (esNotaDeCredito(f) ? -importe : importe);

export const ESTADOS_ASIGNACION = ['sin_asignar', 'parcial', 'asignada', 'general'] as const;
export type EstadoAsignacion = (typeof ESTADOS_ASIGNACION)[number];
export const ESTADO_ASIGNACION_INFO: Record<EstadoAsignacion, { label: string; tono: 'warning' | 'info' | 'success' | 'neutral' }> = {
    sin_asignar: { label: 'Sin asignar', tono: 'warning' },
    parcial: { label: 'Falta asignar una parte', tono: 'info' },
    asignada: { label: 'Asignada', tono: 'success' },
    general: { label: 'Gasto general', tono: 'neutral' },
};

/** Diferencias de redondeo al repartir: no dejan una factura a medio asignar. */
const REDONDEO = 1;

export function estadoAsignacion(neto: number, lineas: readonly { modo: string; importe: number }[]): EstadoAsignacion {
    if (!lineas.length) return 'sin_asignar';
    if (neto - lineas.reduce((a, l) => a + l.importe, 0) > REDONDEO) return 'parcial';
    return lineas.every((l) => l.modo === 'general') ? 'general' : 'asignada';
}

// ── Contraste ──────────────────────────────────────────────────────

/** Diferencia que vale la pena mirar: más del 1 % de lo cargado. */
const importa = (diferencia: number, cargado: number) => Math.abs(diferencia) > Math.max(REDONDEO, Math.abs(cargado) * 0.01);

export interface AsignacionCuenta {
    modo: string;
    rubro: string | null;
    proyectoCostoId: string | null;
    viajeId: string | null;
    /** Con signo: una nota de crédito viene en negativo. */
    importe: number;
}

export interface Contraste {
    facturado: number;
    cargado: number;
    /** Facturado menos cargado. */
    diferencia: number;
    /**
     * de_mas: se facturó más de lo cargado, el costo real es mayor. de_menos: falta facturar o se cargó de más.
     * Un alquiler en curso, un viaje o los materiales pueden tener solo una parte facturada: ahí de_menos no se marca.
     */
    estado: 'coincide' | 'de_mas' | 'de_menos' | 'parcial';
}

function contraste(facturado: number, cargado: number, admiteParcial: boolean): Contraste {
    const diferencia = r2(facturado - cargado);
    const estado = !importa(diferencia, cargado) ? 'coincide' : diferencia > 0 ? 'de_mas' : admiteParcial ? 'parcial' : 'de_menos';
    return { facturado: r2(facturado), cargado: r2(cargado), diferencia, estado };
}

export interface ContrasteProyecto {
    cargas: Record<string, Contraste>;
    viajes: Record<string, Contraste>;
    materiales: Contraste | null;
}

/** Lo facturado contra lo que ya estaba contado, solo en lo que alguna factura respalda. */
export function contrastarFacturas(
    asignaciones: readonly AsignacionCuenta[],
    cargas: readonly { id: string; total: number; enCurso: boolean }[],
    viajes: readonly { id: string; total: number }[],
    costoMateriales: number,
): ContrasteProyecto {
    const respaldo = asignaciones.filter((a) => a.modo === 'respalda');
    const suma = (filas: readonly AsignacionCuenta[]) => filas.reduce((a, f) => a + f.importe, 0);
    const por = <T extends { id: string; total: number }>(items: readonly T[], clave: 'proyectoCostoId' | 'viajeId', parcial: (x: T) => boolean) =>
        Object.fromEntries(items.flatMap((x) => {
            const filas = respaldo.filter((a) => a[clave] === x.id);
            return filas.length ? [[x.id, contraste(suma(filas), x.total, parcial(x))]] : [];
        }));
    const deMateriales = respaldo.filter((a) => a.rubro === 'materiales');
    return {
        cargas: por(cargas, 'proyectoCostoId', (c) => c.enCurso),
        viajes: por(viajes, 'viajeId', () => true),
        materiales: deMateriales.length ? contraste(suma(deMateriales), costoMateriales, true) : null,
    };
}

export const contrastesDe = (c: ContrasteProyecto): Contraste[] => [...Object.values(c.cargas), ...Object.values(c.viajes), ...(c.materiales ? [c.materiales] : [])];

// ── Coincidencias ──────────────────────────────────────────────────

/** Último grupo de números sin ceros adelante: "FA 0003-00012345" y "12345" son el mismo. Menos de 3 cifras no alcanza. */
export function claveComprobante(n: string | null | undefined): string | null {
    const clave = (n?.match(/\d+/g)?.pop() ?? '').replace(/^0+/, '');
    return clave.length >= 3 ? clave : null;
}

export interface FacturaComparable { proveedorId: string; numeroComprobante: string | null }
export interface CargaComparable { proveedorId: string | null; comprobante: string | null }

/** La carga parece ser lo mismo que la factura: igual número de comprobante o, si la carga no lo tiene, igual proveedor. */
export function pareceLaMisma(f: FacturaComparable, c: CargaComparable): boolean {
    const deCarga = claveComprobante(c.comprobante);
    if (deCarga) return deCarga === claveComprobante(f.numeroComprobante);
    return c.proveedorId !== null && c.proveedorId === f.proveedorId;
}

export const mismoComprobante = (a: string | null | undefined, b: string | null | undefined) => {
    const clave = claveComprobante(a);
    return clave !== null && clave === claveComprobante(b);
};

export interface CargaDestino extends CargaComparable { id: string; total: number; conFactura: boolean }

/**
 * Qué parece ser esta factura en el proyecto: el costo o el viaje con el mismo comprobante, el costo del mismo
 * proveedor de importe más parecido o, si vino por una orden de compra, materiales que entraron por stock.
 */
export function sugerirDestino(
    f: FacturaComparable & { neto: number; conOrdenDeCompra: boolean },
    cargas: readonly CargaDestino[],
    viajes: readonly { id: string; comprobantes: readonly string[] }[],
): { tipo: 'carga' | 'viaje'; id: string } | { tipo: 'materiales' } | null {
    const porNumero = cargas.find((c) => mismoComprobante(c.comprobante, f.numeroComprobante));
    if (porNumero) return { tipo: 'carga', id: porNumero.id };
    const viaje = viajes.find((v) => v.comprobantes.some((n) => mismoComprobante(n, f.numeroComprobante)));
    if (viaje) return { tipo: 'viaje', id: viaje.id };
    if (f.conOrdenDeCompra) return { tipo: 'materiales' };
    const delProveedor = cargas.filter((c) => !c.conFactura && pareceLaMisma(f, c)).sort((a, b) => Math.abs(a.total - f.neto) - Math.abs(b.total - f.neto));
    return delProveedor.length ? { tipo: 'carga', id: delProveedor[0].id } : null;
}

/** Facturas sumadas como costo nuevo que se parecen a algo ya contado en el proyecto y sin otra factura que lo respalde. */
export function posiblesRepetidas(
    sumadas: readonly FacturaComparable[],
    cargas: readonly (CargaComparable & { id: string })[],
    comprobantesViajes: readonly (string | null)[],
    respaldadas: ReadonlySet<string>,
): number {
    const libres = cargas.filter((c) => !respaldadas.has(c.id));
    return sumadas.filter((f) => libres.some((c) => pareceLaMisma(f, c)) || comprobantesViajes.some((n) => mismoComprobante(n, f.numeroComprobante))).length;
}
