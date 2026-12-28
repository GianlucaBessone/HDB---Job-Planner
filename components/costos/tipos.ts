import type { Cuenta } from '@/lib/costos/calculo';
import type { ContrasteProyecto } from '@/lib/costos/facturas';
import type { OrigenTarifa } from '@/lib/manoObra/etiquetas';

/** Respuesta de GET /api/projects/[id]/cost. */
export interface CostoManoObra {
    disponible: boolean;
    total: number;
    margen: { importe: number; porcentaje: number | null };
    horasSinCosto: number;
    aproximado: boolean;
    recargo: { porcentaje: number; origen: 'proyecto' | 'cliente' } | null;
    factorExtra: number;
}

export interface CargaProyecto {
    id: string;
    rubro: string;
    recursoId: string | null;
    recurso: { nombre: string; identificacion: string | null; propiedad: string } | null;
    descripcion: string;
    fecha: string;
    fechaHasta: string | null;
    enCurso: boolean;
    cantidad: number;
    unidad: string;
    costoUnitario: number;
    total: number;
    comprobante: string | null;
    observaciones: string | null;
    creadoPorNombre: string | null;
}

export interface ViajeProyecto { id: string; codigo: string; motivo: string; estado: string; fechaInicio: string; fechaFin: string; km: number | null; total: number; combustible: number }

/** Parte de una factura de proveedor asignada al proyecto. */
export interface FacturaProyecto {
    id: string;
    facturaId: string;
    numero: string;
    proveedor: string;
    fecha: string;
    modo: string;
    rubro: string | null;
    proyectoCostoId: string | null;
    viajeId: string | null;
    /** Sin IVA. Negativo si es una nota de crédito. */
    importe: number;
}

export interface MaterialCosto {
    id: string;
    name: string;
    codigo: string | null;
    unidad: string;
    cantidad: number;
    precioUnitario: number;
    subtotal: number;
    costoUnitario: number | null;
    costoTotal: number | null;
    origenCosto: 'manual' | 'catalogo' | null;
    aproximado: boolean;
}

export interface OrdenesProyecto {
    lista: { id: string; numero: string; estado: string; registradas: number; cobradas: number; manoObra: number; materiales: number; firmado: number }[];
    manoObra: number;
    horasFuera: number;
    ventaFuera: number;
    horasSinElegir: number;
    horasAMano: number;
    sinRegistro: { id: string; nombre: string; horas: number; venta: number }[];
}

export interface CostData {
    hoy: string;
    project: { id: string; nombre: string; codigoProyecto: string | null };
    /** Presupuesto aceptado del que nació: lo cotizado es la venta. */
    presupuesto: { numero: string; manoObra: number; materiales: number; rubros: Record<string, number>; horas: number } | null;
    cuenta: Cuenta;
    personas: {
        id: string;
        nombre: string;
        posicion: string | null;
        horas: number;
        horasExtra: number;
        /** Horas que se le cobran al cliente en órdenes de trabajo. */
        horasEnOt: number;
        valorHora: number | null;
        origenTarifa: OrigenTarifa | null;
        venta: number | null;
        // Solo con permiso para ver costos de mano de obra
        costoHora?: number | null;
        costo?: number;
        horasSinCosto?: number;
        aproximado?: boolean;
    }[];
    /** null: el proyecto no tiene órdenes de trabajo. */
    ordenes: OrdenesProyecto | null;
    materials: MaterialCosto[];
    materialesOt: { id: string; orden: string; clave: string; codigo: string | null; name: string; cantidad: number; venta: number; costoUnitario: number | null; costoTotal: number | null; origenCosto: 'manual' | 'catalogo' | null; aproximado: boolean }[];
    preciosConIva: boolean;
    viajes: ViajeProyecto[];
    /** null: falta aplicar la migración. */
    cargas: CargaProyecto[] | null;
    /** null: falta aplicar la migración. */
    facturas: FacturaProyecto[] | null;
    contraste: ContrasteProyecto;
    resumen: { horas: number; horasExtra: number; horasDevolucion: number; ventaManoObra: number; ventaMateriales: number };
    /** null sin permiso para ver el costo de mano de obra. */
    costoManoObra: CostoManoObra | null;
    faltantes: { horasSinCosto: number; horasSinOrden: number; horasAMano: number; materialesSinCosto: number; materialesAproximados: number; viajesSinRendir: number; alquileresAbiertos: number; combustibleRepetido: number; rubrosSinCargar: string[]; facturasDeMas: number; facturasRepetidas: number; facturasSueltas: number };
    /** Lo que le falta al costo previsto del presupuesto. null si el proyecto no viene de uno. */
    faltantesPrevisto: { horasSinCosto: number; materialesSinCosto: number; adicionalesSinCosto: number } | null;
    finalizado: boolean;
    hasPendingReturns?: boolean;
}
