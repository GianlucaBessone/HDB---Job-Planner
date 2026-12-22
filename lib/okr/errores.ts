/** Error de una regla de objetivos o indicadores, con el código HTTP y datos para la pantalla. */
export class ErrorBaja extends Error {
    estado: number;
    datos: Record<string, unknown>;
    constructor(mensaje: string, estado: number, datos: Record<string, unknown> = {}) {
        super(mensaje);
        this.estado = estado;
        this.datos = datos;
    }
}

/** Respuesta de un ErrorBaja, o null si es otro error (500). */
export function respuestaDeError(e: unknown): { cuerpo: Record<string, unknown>; estado: number } | null {
    if (e instanceof ErrorBaja) return { cuerpo: { error: e.message, ...e.datos }, estado: e.estado };
    return null;
}
