/**
 * Errores de ejecución de datasets en lenguaje llano.
 *
 * Prisma envuelve el error de PostgreSQL: `code: 'P2010'` y `meta: { code: '42703', message: '…' }`
 * (y lo repite en el texto: "Raw query failed. Code: `42703`. Message: `…`"). Acá se extrae el código SQLSTATE
 * y se arma un mensaje que entienda quien escribió la consulta; el técnico queda aparte, para el detalle.
 */

export interface ErrorEjecucion {
    /** SQLSTATE (42703, 57014…) o código propio (SIN_CONSULTA, SQL_INVALIDO, TIEMPO_AGOTADO…). */
    codigo: string;
    /** Mensaje para la persona, en castellano. */
    mensaje: string;
    /** Mensaje original de PostgreSQL o del sistema, sin el envoltorio de Prisma. */
    tecnico: string;
    /** Qué revisar, cuando hay una sugerencia concreta. */
    sugerencia?: string;
    /** El error es por tiempo agotado (la ejecución queda como Timeout). */
    esTimeout: boolean;
}

/** Códigos propios: fallas antes de llegar a PostgreSQL. */
export const CODIGOS_PROPIOS = {
    SIN_CONSULTA: 'SIN_CONSULTA',
    SQL_INVALIDO: 'SQL_INVALIDO',
    VISUAL_INVALIDA: 'VISUAL_INVALIDA',
    TIEMPO_AGOTADO: 'TIEMPO_AGOTADO',
    INTERRUMPIDA: 'INTERRUMPIDA',
    DESCONOCIDO: 'DESCONOCIDO',
} as const;

const entreComillas = (texto: string): string | null => {
    const m = texto.match(/"([^"]+)"/);
    return m ? m[1] : null;
};

/** Saca "ERROR: " y espacios del mensaje de PostgreSQL. */
function limpiar(texto: string): string {
    return texto.replace(/^\s*ERROR:\s*/i, '').trim();
}

/** Extrae SQLSTATE y mensaje técnico de un error de Prisma (o de cualquier Error). */
export function extraerErrorPostgres(err: unknown): { codigo: string | null; tecnico: string } {
    const e = err as { code?: unknown; meta?: { code?: unknown; message?: unknown; error?: unknown }; message?: unknown } | null;
    const texto = typeof e?.message === 'string' ? e.message : String(err ?? '');

    if (e?.meta && typeof e.meta.code === 'string' && typeof e.meta.message === 'string') {
        return { codigo: e.meta.code, tecnico: limpiar(e.meta.message) };
    }
    // Transacción vencida (timeout de la transacción interactiva de Prisma).
    if (e?.code === 'P2028') {
        const detalle = typeof e.meta?.error === 'string' ? e.meta.error : texto;
        return { codigo: 'P2028', tecnico: detalle.trim() };
    }
    const codigo = texto.match(/Code: `([0-9A-Z]{5})`/)?.[1] ?? null;
    const mensaje = texto.match(/Message: `([\s\S]*?)`/)?.[1] ?? texto;
    return { codigo, tecnico: limpiar(mensaje) || 'Error desconocido al ejecutar la consulta' };
}

/**
 * Traduce un error de ejecución.
 * @param timeoutSegundos tiempo límite del dataset, para el mensaje de tiempo agotado.
 */
export function interpretarErrorSQL(err: unknown, timeoutSegundos?: number): ErrorEjecucion {
    const { codigo, tecnico } = extraerErrorPostgres(err);
    const limite = timeoutSegundos ? ` (${timeoutSegundos} s)` : '';
    const nombre = entreComillas(tecnico);

    const r = (c: string, mensaje: string, sugerencia?: string, esTimeout = false): ErrorEjecucion => ({
        codigo: c, mensaje, tecnico, sugerencia, esTimeout,
    });

    switch (codigo) {
        case '42703':
            return r(codigo, nombre ? `La columna "${nombre}" no existe.` : 'La consulta usa una columna que no existe.',
                'Puede que se haya renombrado o eliminado. En esta base los nombres respetan mayúsculas y van entre comillas dobles: "fechaCreacion".');
        case '42P01':
            return r(codigo, nombre ? `La tabla "${nombre}" no existe.` : 'La consulta usa una tabla que no existe.',
                'Revisá el nombre en el diccionario de datos: respeta mayúsculas y va entre comillas dobles ("Project").');
        case '42601': {
            const cerca = tecnico.match(/at or near "([^"]*)"/)?.[1];
            return r(codigo, cerca !== undefined ? `Error de sintaxis cerca de "${cerca}".` : 'La consulta tiene un error de sintaxis.',
                'Revisá comas, paréntesis y palabras clave alrededor de ese punto.');
        }
        case '42702':
            return r(codigo, nombre ? `La columna "${nombre}" es ambigua: está en más de una tabla.` : 'Una columna es ambigua: está en más de una tabla.',
                'Anteponé el nombre o alias de la tabla: p."nombre".');
        case '42803':
            return r(codigo, 'Una columna tiene que estar en GROUP BY o dentro de una función de resumen (SUM, COUNT…).');
        case '42883':
            return r(codigo, 'Se usa una función u operador que no existe para esos tipos de datos.',
                'Suele pasar al comparar texto con números o fechas: convertí el valor (::numeric, ::date).');
        case '42804':
            return r(codigo, 'Hay tipos de datos incompatibles en la consulta.', 'Convertí el valor al tipo esperado (::numeric, ::date, ::text).');
        case '22P02':
            return r(codigo, 'Un valor no tiene el formato esperado (por ejemplo, texto donde se espera un número).',
                'Revisá los valores fijos y las variables de la consulta.');
        case '22007':
        case '22008':
            return r(codigo, 'Una fecha u hora no es válida.', 'Usá el formato AAAA-MM-DD, por ejemplo \'2026-12-31\'.');
        case '22012':
            return r(codigo, 'La consulta divide por cero.', 'Protegé el divisor: valor / NULLIF(divisor, 0).');
        case '25006':
            return r(codigo, 'La consulta intenta modificar datos. Los datasets solo pueden leer.');
        case '42501':
            return r(codigo, 'No hay permiso para leer esa tabla o columna.');
        case '55P03':
            return r(codigo, 'Una tabla estaba bloqueada por otra operación y la consulta no pudo esperar.', 'Volvé a ejecutar en unos minutos.');
        case '57014':
            return r(codigo, `La consulta superó el tiempo límite${limite}.`,
                'Filtrá por fecha, quitá columnas que no se usan o subí el tiempo límite del dataset.', true);
        case 'P2028':
            return r(CODIGOS_PROPIOS.TIEMPO_AGOTADO, `La consulta superó el tiempo límite${limite}.`,
                'Filtrá por fecha, quitá columnas que no se usan o subí el tiempo límite del dataset.', true);
    }

    if (codigo?.startsWith('08') || codigo?.startsWith('53') || codigo?.startsWith('57P')) {
        return r(codigo, 'No se pudo conectar con la base de datos o está sin recursos.', 'Volvé a ejecutar en unos minutos.');
    }
    if (!codigo && /statement timeout|canceling statement|timed out/i.test(tecnico)) {
        return r(CODIGOS_PROPIOS.TIEMPO_AGOTADO, `La consulta superó el tiempo límite${limite}.`, undefined, true);
    }
    return r(codigo ?? CODIGOS_PROPIOS.DESCONOCIDO, tecnico);
}
