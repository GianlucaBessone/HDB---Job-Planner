import type { AccesoSesion } from '@/lib/permisosServer';
import { sinCostosPrevistos } from './servicio';

type Acceso = Pick<AccesoSesion, 'puede'>;

/** Costo previsto de vehículos, equipos, viáticos y materiales de un presupuesto. El de mano de obra va aparte. */
export const veCostosPrevistos = (a: Acceso) => a.puede('proyectos.costos') || a.puede('costos.cargar');

/** Es información de sueldos: tiene su propio permiso. */
export const veCostoManoObra = (a: Acceso) => a.puede('mano_obra.costos_ver') || a.puede('mano_obra.costos_gestionar');

export function presentarPresupuesto<P extends Parameters<typeof sinCostosPrevistos>[0]>(p: P, acceso: Acceso): P {
    return veCostosPrevistos(acceso) ? p : sinCostosPrevistos(p);
}
