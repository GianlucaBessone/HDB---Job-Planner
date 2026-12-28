import type { ClaseRecurso, RubroCosto } from '@/lib/costos/calculo';
import type { UnidadAdicional } from '@/lib/presupuestosServicio/adicionales';
import type { ValoresTarifa } from '@/lib/viajes';

/** Vehículo, equipo, viático u otro rubro en el formulario (los números se editan como texto). */
export interface FormAdicional {
    key: string;
    id: string | null;
    rubro: RubroCosto;
    recursoId: string | null;
    descripcion: string;
    unidad: UnidadAdicional;
    cantidad: string;
    /** Previsto, sin IVA. Vacío: sin cargar. */
    costoUnitario: string;
    precioUnitario: string;
    ivaPorcentaje: number;
}

export interface RecursoCotizable {
    id: string;
    nombre: string;
    clase: ClaseRecurso;
    identificacion: string | null;
    unidad: UnidadAdicional;
    /** Ausente sin permiso para ver costos. */
    costo?: number | null;
}

/** Respuesta de GET /api/presupuestos-servicio/recursos. */
export interface DatosCotizables { recursos: RecursoCotizable[]; tarifa: ValoresTarifa | null }
