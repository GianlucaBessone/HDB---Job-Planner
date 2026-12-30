/**
 * Traduce fallas de la base a un mensaje para el usuario. El texto original de Prisma (consulta, servidor, puerto) no
 * sirve en pantalla y expone datos internos: queda solo en el log del servidor.
 */

export const MENSAJE_BASE_NO_DISPONIBLE = 'El sistema no está disponible en este momento. Probá de nuevo en unos minutos y, si sigue, avisale a tu supervisor.';

// Sin conexión, tiempo de conexión agotado, conexión cortada y sin conexiones libres en el pool.
const CODIGOS_CONEXION = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

/** true si el error viene de Prisma (cualquiera de sus clases). */
export function esErrorDePrisma(e: unknown): boolean {
    return e instanceof Error && e.name.startsWith('PrismaClient');
}

/** true si no se pudo usar la base: caída, suspendida o sin cupo. */
export function esBaseNoDisponible(e: unknown): boolean {
    if (!esErrorDePrisma(e)) return false;
    if ((e as Error).name === 'PrismaClientInitializationError') return true;
    const codigo = (e as { code?: unknown }).code;
    return typeof codigo === 'string' && CODIGOS_CONEXION.has(codigo);
}

/** Mensaje y status para responder: 503 si la base no está disponible; si no, 500 sin el detalle técnico de Prisma. */
export function errorParaUsuario(e: unknown, porDefecto: string): { error: string; status: 500 | 503 } {
    if (esBaseNoDisponible(e)) return { error: MENSAJE_BASE_NO_DISPONIBLE, status: 503 };
    if (e instanceof Error && e.message && !esErrorDePrisma(e)) return { error: e.message, status: 500 };
    return { error: porDefecto, status: 500 };
}
