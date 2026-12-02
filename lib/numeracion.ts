import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * Numeración común de documentos (P41): un solo numerador atómico (`Numerador`, una fila por serie y año) para todos
 * los documentos. Formato `SERIE-AAAA-NNNN`; las series comerciales y de inventario conservan sus 6 dígitos para no
 * cortar la continuidad de los números ya emitidos.
 *
 * Antes cada documento tenía su propio contador (nueve tablas `*Counter`) o contaba filas / tomaba el último código,
 * lo que podía repetir un número con dos altas al mismo tiempo (y en las actas de EPP contaba todas las de la historia).
 *
 * La primera vez que una serie se usa en un año, el numerador arranca desde lo ya emitido: el mayor número de los
 * documentos de esa serie y año. Los contadores anteriores se pasaron al numerador y se borraron
 * (migración 20261202_borrar_contadores).
 */

type Db = Prisma.TransactionClient | PrismaClient;

interface DefinicionSerie {
    /** Lo que se ve: "OT", "VTA", "EPP-ENT"… */
    prefijo: string;
    digitos: 4 | 6;
    /** Tabla y columna donde se guarda el código (para continuar desde lo emitido). */
    tabla: string;
    columna: string;
}

export const SERIES = {
    OT: { prefijo: 'OT', digitos: 4, tabla: 'OrdenTrabajo', columna: 'numeroOT' },
    PR: { prefijo: 'PR', digitos: 4, tabla: 'Project', columna: 'codigoProyecto' },
    OS: { prefijo: 'OS', digitos: 4, tabla: 'OrdenServicio', columna: 'codigoOS' },
    IT: { prefijo: 'IT', digitos: 4, tabla: 'TechnicalReport', columna: 'reportNumber' },
    PS: { prefijo: 'PS', digitos: 6, tabla: 'PresupuestoServicio', columna: 'numero' },
    PLG: { prefijo: 'PLG', digitos: 4, tabla: 'Pliego', columna: 'codigo' },
    VTA: { prefijo: 'VTA', digitos: 6, tabla: 'Venta', columna: 'numero' },
    REM: { prefijo: 'REM', digitos: 6, tabla: 'RemitoEntrega', columna: 'numero' },
    COT: { prefijo: 'COT', digitos: 6, tabla: 'Cotizacion', columna: 'numero' },
    REC: { prefijo: 'REC', digitos: 6, tabla: 'CuentaCorrienteMovimiento', columna: 'numero' },
    ND: { prefijo: 'ND', digitos: 6, tabla: 'CuentaCorrienteMovimiento', columna: 'numero' },
    NCC: { prefijo: 'NC', digitos: 6, tabla: 'CuentaCorrienteMovimiento', columna: 'numero' },
    MOV: { prefijo: 'MOV', digitos: 6, tabla: 'ProductoStockMovimiento', columna: 'numero' },
    OPI: { prefijo: 'OPI', digitos: 6, tabla: 'StockOperacion', columna: 'numero' },
    CNT: { prefijo: 'CNT', digitos: 6, tabla: 'ConteoInventario', columna: 'numero' },
    OC: { prefijo: 'OC', digitos: 6, tabla: 'OrdenCompra', columna: 'numero' },
    // Antes las recepciones salían como REC-…, igual que los recibos de cuenta corriente: ahora tienen su prefijo.
    RCP: { prefijo: 'RCP', digitos: 6, tabla: 'RecepcionCompra', columna: 'numero' },
    EPP: { prefijo: 'EPP-ENT', digitos: 4, tabla: 'EppDelivery', columna: 'codigoActa' },
    TCK: { prefijo: 'TCK', digitos: 4, tabla: 'Ticket', columna: 'codigo' },
    VJE: { prefijo: 'VJE', digitos: 4, tabla: 'Viaje', columna: 'codigo' },
    CAPA: { prefijo: 'CAPA', digitos: 4, tabla: 'Tarea', columna: 'codigo' },
    NC: { prefijo: 'NC', digitos: 4, tabla: 'NoConformidad', columna: 'codigoNC' },
    RSK: { prefijo: 'RSK', digitos: 4, tabla: 'Riesgo', columna: 'codigo' },
    OPT: { prefijo: 'OPT', digitos: 4, tabla: 'Oportunidad', columna: 'codigo' },
} satisfies Record<string, DefinicionSerie>;

export type Serie = keyof typeof SERIES;

/** Código visible: SERIE-AAAA-NNNN. */
export function formatoNumero(serie: Serie, anio: number, numero: number): string {
    const d: DefinicionSerie = SERIES[serie];
    return `${d.prefijo}-${anio}-${String(numero).padStart(d.digitos, '0')}`;
}

/** Lo ya emitido en esa serie y año: el mayor número guardado en sus documentos. */
async function emitidos(db: Db, serie: Serie, anio: number): Promise<number> {
    const d: DefinicionSerie = SERIES[serie];
    // Tabla y columna salen de SERIES (constantes), nunca de datos de entrada.
    const patron = `${d.prefijo}-${anio}-%`;
    const regex = `^${d.prefijo.replace(/-/g, '\\-')}-${anio}-([0-9]+)$`;
    const filas = await db.$queryRawUnsafe<{ max: number | null }[]>(
        `SELECT MAX(CAST(substring("${d.columna}" from $2) AS INTEGER)) AS max FROM "${d.tabla}" WHERE "${d.columna}" LIKE $1`,
        patron,
        regex
    );
    return Number(filas[0]?.max ?? 0);
}

/**
 * Reserva el siguiente número de la serie. Dentro de una transacción, pasá `tx` para que el número se libere si la
 * transacción se revierte.
 */
export async function siguienteNumero(
    serie: Serie,
    opciones: { db?: Db; anio?: number } = {}
): Promise<{ codigo: string; numero: number; anio: number }> {
    const db = opciones.db ?? prisma;
    const anio = opciones.anio ?? new Date().getFullYear();
    const actual = await db.numerador.findUnique({ where: { serie_anio: { serie, anio } }, select: { ultimo: true } });
    if (!actual) {
        const base = await emitidos(db, serie, anio);
        await db.$executeRaw`INSERT INTO "Numerador" ("serie", "anio", "ultimo", "updatedAt") VALUES (${serie}, ${anio}, ${base}, NOW()) ON CONFLICT DO NOTHING`;
    }
    const fila = await db.numerador.update({
        where: { serie_anio: { serie, anio } },
        data: { ultimo: { increment: 1 } },
        select: { ultimo: true },
    });
    return { codigo: formatoNumero(serie, anio, fila.ultimo), numero: fila.ultimo, anio };
}
