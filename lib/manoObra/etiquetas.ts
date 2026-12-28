/** Origen del valor hora según la regla de tarifas (P20). Sin dependencias de servidor: se usa en pantallas. */
export type OrigenTarifa = 'proyecto_persona' | 'proyecto_categoria' | 'excepcion_persona' | 'cliente_categoria' | 'categoria' | 'por_defecto';

export const ETIQUETA_ORIGEN_TARIFA: Record<OrigenTarifa, string> = {
    proyecto_persona: 'Valor del proyecto para la persona',
    proyecto_categoria: 'Valor del proyecto',
    excepcion_persona: 'Excepción del cliente',
    cliente_categoria: 'Valor del cliente',
    categoria: 'Valor de la posición',
    por_defecto: 'Valor por defecto',
};
