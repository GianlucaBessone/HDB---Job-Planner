/** Reglas de `ConfirmarEliminacion`: motivo mínimo y código escrito (sin distinguir mayúsculas). */
export function validarEliminacion({
    motivo,
    motivoMinimo,
    pedirMotivo,
    codigoEscrito,
    codigo,
    exigirCodigo,
}: {
    motivo: string;
    motivoMinimo: number;
    pedirMotivo: boolean;
    codigoEscrito: string;
    codigo?: string;
    exigirCodigo: boolean;
}): { motivoValido: boolean; codigoValido: boolean; valido: boolean } {
    const motivoValido = !pedirMotivo || motivo.trim().length >= motivoMinimo;
    const codigoValido = !exigirCodigo || !codigo || codigoEscrito.trim().toLowerCase() === codigo.trim().toLowerCase();
    return { motivoValido, codigoValido, valido: motivoValido && codigoValido };
}
