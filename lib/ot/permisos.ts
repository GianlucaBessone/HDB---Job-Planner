import type { AccesoSesion } from '@/lib/permisosServer';

/**
 * Quién gestiona una orden de trabajo: su responsable o quien tenga `ot.gestionar` (admin y supervisor por defecto,
 * ajustable en Ajustes → Accesos). Reasignar el responsable y reabrir una OT cerrada exigen `ot.gestionar`.
 * Una OT se cierra solo con la firma del cliente en el portal.
 */
export function puedeGestionarOt(acceso: Pick<AccesoSesion, 'userId' | 'puede'>, ot: { responsableId: string | null }): boolean {
    return acceso.puede('ot.gestionar') || (!!acceso.userId && ot.responsableId === acceso.userId);
}

export const SIN_PERMISO_OT = 'Solo el responsable de la orden o quien gestiona órdenes de trabajo puede hacer esto';

/** Cambiar las horas de una orden: su responsable o quien tenga `ot.editar_horas` (admin y supervisor por defecto). */
export function puedeEditarHorasOt(acceso: Pick<AccesoSesion, 'userId' | 'puede'>, ot: { responsableId: string | null }): boolean {
    return acceso.puede('ot.editar_horas') || (!!acceso.userId && ot.responsableId === acceso.userId);
}

export const SIN_PERMISO_HORAS_OT = 'Solo el responsable de la orden, un supervisor o un administrador pueden cambiar sus horas';
