// Reglas de la cola offline (lib/offline.ts), sin dependencias del navegador para poder probarlas.

/**
 * Mutaciones que no pueden quedar en la cola offline, con el aviso que recibe la pantalla.
 * - La firma toma al firmante de la sesión vigente al momento del envío: reenviarla más tarde
 *   podría registrarla a nombre de otro usuario que haya iniciado sesión en el equipo.
 * - La fichada tiene que llegar en el momento. Encolada, la pantalla la daba por registrada pero la
 *   jornada no aparecía abierta y el operador no podía marcar la salida ("nunca iniciada").
 */
const ENDPOINTS_NO_ENCOLABLES: Record<string, string> = {
  '/api/signatures/sign': 'Sin conexión. La firma no se guarda offline: volvé a firmar cuando haya conexión.',
  '/api/time-entries/punch': 'Sin conexión. La fichada no se registró: volvé a fichar cuando tengas señal.',
};

function rutaDe(endpoint: string): string {
  let ruta = endpoint;
  try {
    ruta = new URL(endpoint, 'http://local').pathname;
  } catch { /* usar el endpoint tal cual */ }
  return ruta.replace(/\/+$/, '');
}

/** Aviso para una mutación que requiere conexión en el momento; null si se puede encolar. */
export function avisoNoEncolable(endpoint: string): string | null {
  return ENDPOINTS_NO_ENCOLABLES[rutaDe(endpoint)] ?? null;
}

/**
 * Antigüedad máxima de un cambio encolado. Uno más viejo no se envía: lo que el usuario hizo
 * hace más de una semana ya se resolvió de otra forma y reenviarlo duplicaría datos.
 */
export const VIGENCIA_COLA_MS = 7 * 24 * 60 * 60 * 1000;

export function accionVencida(timestamp: number, ahora: number): boolean {
  return ahora - timestamp > VIGENCIA_COLA_MS;
}

/**
 * Qué hacer con un cambio encolado según la respuesta del servidor:
 * - ok: se envió.
 * - sin-sesion: no hay sesión; se reintenta cuando el usuario vuelva a entrar.
 * - rechazada: el servidor no lo acepta (validación, permisos, estado). Reintentarlo da lo mismo:
 *   se aparta y la cola sigue con el resto, en vez de trabarse para siempre.
 * - reintentar: error transitorio (5xx, timeout, conflicto, límite de pedidos).
 */
export type ResultadoSync = 'ok' | 'sin-sesion' | 'rechazada' | 'reintentar';

export function clasificarRespuestaSync(status: number): ResultadoSync {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 401) return 'sin-sesion';
  if (status === 408 || status === 409 || status === 429) return 'reintentar';
  if (status >= 400 && status < 500) return 'rechazada';
  return 'reintentar';
}
