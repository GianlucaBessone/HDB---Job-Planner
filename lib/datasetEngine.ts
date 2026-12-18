import { prisma } from './prisma';
import { analizarSQL, aplicarLimite } from './datos/analizarSQL';
import { construirSQLDesdeVisual, type DefinicionVisual } from './datos/consultaVisual';
import { resolverVariables, type VariableDefinicion } from './datos/variables';
import { calcularProximaEjecucion } from './datos/programacion';
import { motivoTablaProtegida, esColumnaProtegida } from './datos/protegidos';

// Lo que antes vivía acá y sigue importándose desde este módulo.
export { construirSQLDesdeVisual, calcularProximaEjecucion };
export type { DefinicionVisual, VariableDefinicion };

// ── Tipos ─────────────────────────────────────────────────────────────────

export interface ResultadoDataset {
    datos: Record<string, any>[];
    schema: { nombre: string; tipo: string }[];
    cantidadRegistros: number;
    duracionMs: number;
    consultaEjecutada: string;
}

/** Consulta rechazada antes de ejecutarse (sintaxis, datos protegidos, variables). */
export class ErrorConsultaDataset extends Error {
    errores: string[];
    constructor(errores: string[]) {
        super(`Consulta no válida: ${errores.join(' ')}`);
        this.name = 'ErrorConsultaDataset';
        this.errores = errores;
    }
}

const LIMITE_PRUEBA = 10;
const LIMITE_MAXIMO = 50_000;
const TIMEOUT_PRUEBA_MS = 15_000;
const TIMEOUT_MAXIMO_S = 300;
const LOCK_TIMEOUT_MS = 5_000;

// ── Validación ────────────────────────────────────────────────────────────

/**
 * Valida una consulta tal como se guarda (con sus `{{VARIABLES}}`).
 * La resuelve con las variables del dataset y la analiza.
 */
export function validarSQL(
    sql: string,
    variables?: VariableDefinicion[] | null,
    zonaHoraria?: string | null
): { valido: boolean; errores: string[] } {
    const resuelta = resolverVariables(sql ?? '', variables, { zonaHoraria });
    const { valido, errores } = analizarSQL(resuelta);
    return { valido, errores };
}

/** Resuelve variables, analiza y limita. Lanza ErrorConsultaDataset si no se puede ejecutar. */
function prepararConsulta(
    sql: string,
    opciones: { variables?: VariableDefinicion[] | null; zonaHoraria?: string | null; limite: number }
): string {
    const resuelta = resolverVariables(sql, opciones.variables, { zonaHoraria: opciones.zonaHoraria });
    const analisis = analizarSQL(resuelta);
    if (!analisis.valido) throw new ErrorConsultaDataset(analisis.errores);
    const limite = Math.min(Math.max(1, Math.floor(opciones.limite) || LIMITE_PRUEBA), LIMITE_MAXIMO);
    return aplicarLimite(resuelta, analisis.limite, limite);
}

// ── Ejecución de solo lectura ─────────────────────────────────────────────

/**
 * Ejecuta la consulta en una transacción de solo lectura con límite de tiempo.
 * `SET LOCAL` vale solo para esta transacción: no queda aplicado en la conexión
 * del pool que después usa el resto del sistema.
 */
async function ejecutarSoloLectura(sql: string, timeoutMs: number): Promise<Record<string, any>[]> {
    const ms = Math.max(1_000, Math.floor(timeoutMs));
    return prisma.$transaction(
        async (tx) => {
            await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
            await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${ms}`);
            await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = ${LOCK_TIMEOUT_MS}`);
            return tx.$queryRawUnsafe<Record<string, any>[]>(sql);
        },
        { maxWait: 10_000, timeout: ms + 5_000 }
    );
}

/** Mensaje de PostgreSQL sin el envoltorio de Prisma. */
function mensajeDeError(err: any): string {
    const texto: string = err?.message || 'Error desconocido al ejecutar la consulta';
    const m = texto.match(/Message: `([\s\S]*?)`/);
    return (m ? m[1] : texto).trim();
}

function esTimeout(mensaje: string): boolean {
    return /statement timeout|canceling statement|timed out|timeout/i.test(mensaje);
}

function armarResultado(datos: Record<string, any>[], duracionMs: number, sql: string): ResultadoDataset {
    const schema = datos.length > 0
        ? Object.keys(datos[0]).map(key => {
            const fila = datos.find(r => r[key] !== null && r[key] !== undefined);
            return { nombre: key, tipo: detectarTipo(fila ? fila[key] : datos[0][key]) };
        })
        : [];

    const datosSerializados = datos.map(row => {
        const nueva: Record<string, any> = {};
        for (const [key, val] of Object.entries(row)) {
            nueva[key] = typeof val === 'bigint' ? Number(val) : val;
        }
        return nueva;
    });

    return {
        datos: datosSerializados,
        schema,
        cantidadRegistros: datosSerializados.length,
        duracionMs,
        consultaEjecutada: sql,
    };
}

// ── Probar una consulta (editor) ──────────────────────────────────────────

export async function testearSQL(
    sql: string,
    opciones?: { variables?: VariableDefinicion[] | null; limite?: number; zonaHoraria?: string | null }
): Promise<ResultadoDataset> {
    const sqlEjecutar = prepararConsulta(sql, {
        variables: opciones?.variables,
        zonaHoraria: opciones?.zonaHoraria,
        limite: opciones?.limite || LIMITE_PRUEBA,
    });

    const inicio = Date.now();
    let datos: Record<string, any>[];
    try {
        datos = await ejecutarSoloLectura(sqlEjecutar, TIMEOUT_PRUEBA_MS);
    } catch (err: any) {
        const mensaje = mensajeDeError(err);
        throw new Error(esTimeout(mensaje) ? `La consulta superó el tiempo máximo de prueba (${TIMEOUT_PRUEBA_MS / 1000} s).` : mensaje);
    }
    return armarResultado(datos, Date.now() - inicio, sqlEjecutar);
}

/**
 * Consulta de muestra de una tabla con las columnas que se pueden leer
 * (sin las protegidas). La usa el editor para mostrar filas de ejemplo.
 */
export async function consultaMuestraTabla(nombreTabla: string, limite = 5): Promise<string> {
    const motivo = motivoTablaProtegida(nombreTabla);
    if (motivo) throw new ErrorConsultaDataset([`La tabla "${nombreTabla}" está protegida (${motivo}).`]);

    const columnas = await prisma.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${nombreTabla}
        ORDER BY ordinal_position
    `;
    if (columnas.length === 0) throw new ErrorConsultaDataset([`La tabla "${nombreTabla}" no existe.`]);

    const permitidas = columnas.map(c => c.column_name).filter(c => !esColumnaProtegida(nombreTabla, c));
    if (permitidas.length === 0) throw new ErrorConsultaDataset([`La tabla "${nombreTabla}" no tiene columnas disponibles.`]);

    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    return `SELECT ${permitidas.map(q).join(', ')}\nFROM ${q(nombreTabla)}\nLIMIT ${Math.max(1, Math.min(50, limite))}`;
}

// ── Ejecutar Dataset ──────────────────────────────────────────────────────

export async function ejecutarDataset(
    datasetId: string,
    opciones?: {
        preview?: boolean;       // Si true, trae 10 filas y no registra la ejecución
        usuarioId?: string;
        tipo?: 'Manual' | 'Programada';
    }
): Promise<ResultadoDataset> {
    const dataset = await prisma.dataset.findUnique({
        where: { id: datasetId },
        select: {
            id: true,
            estado: true,
            modoConsulta: true,
            consultaSQL: true,
            definicionVisual: true,
            variables: true,
            zonaHoraria: true,
            limiteRegistros: true,
            timeoutSegundos: true,
        },
    });

    if (!dataset) {
        throw new Error('Dataset no encontrado');
    }

    const registrar = !opciones?.preview;
    const registrarEjecucion = async (datos: {
        estado: string;
        duracionMs: number;
        cantidadRegistros: number;
        mensajeError: string | null;
        consultaEjecutada: string | null;
    }) => {
        await prisma.datasetEjecucion.create({
            data: {
                datasetId,
                ...datos,
                usuarioId: opciones?.usuarioId || null,
                tipo: opciones?.tipo || 'Manual',
            },
        });
    };
    const estadoTrasError = dataset.estado === 'Inactivo' ? 'Inactivo' : 'Error';

    // 1. Preparar la consulta. Si no se puede ejecutar, queda registrado igual.
    let sql: string;
    try {
        let base: string;
        if (dataset.modoConsulta === 'Visual' && dataset.definicionVisual) {
            base = construirSQLDesdeVisual(dataset.definicionVisual as unknown as DefinicionVisual);
        } else if (dataset.consultaSQL) {
            base = dataset.consultaSQL;
        } else {
            throw new ErrorConsultaDataset(['El dataset no tiene una consulta definida.']);
        }
        sql = prepararConsulta(base, {
            variables: (dataset.variables as unknown as VariableDefinicion[]) || [],
            zonaHoraria: dataset.zonaHoraria,
            limite: opciones?.preview ? LIMITE_PRUEBA : (dataset.limiteRegistros || 10_000),
        });
    } catch (err: any) {
        if (registrar) {
            await registrarEjecucion({
                estado: 'Error',
                duracionMs: 0,
                cantidadRegistros: 0,
                mensajeError: err.message || 'No se pudo preparar la consulta',
                consultaEjecutada: null,
            });
            await prisma.dataset.update({
                where: { id: datasetId },
                data: { ultimaEjecucion: new Date(), estado: estadoTrasError },
            });
        }
        throw err;
    }

    // 2. Ejecutar en solo lectura con el límite de tiempo del dataset.
    const timeoutMs = Math.min(Math.max(1, dataset.timeoutSegundos || 30), TIMEOUT_MAXIMO_S) * 1000;
    const inicio = Date.now();
    let datos: Record<string, any>[] = [];
    let error: string | null = null;
    let estado = 'Exitosa';

    try {
        datos = await ejecutarSoloLectura(sql, timeoutMs);
    } catch (err: any) {
        error = mensajeDeError(err);
        estado = esTimeout(error) ? 'Timeout' : 'Error';
        if (estado === 'Timeout') error = `La consulta superó el tiempo máximo (${timeoutMs / 1000} s). ${error}`;
    }

    const resultado = armarResultado(datos, Date.now() - inicio, sql);

    // 3. Registrar la ejecución (salvo vista previa).
    if (registrar) {
        await registrarEjecucion({
            estado,
            duracionMs: resultado.duracionMs,
            cantidadRegistros: resultado.cantidadRegistros,
            mensajeError: error,
            consultaEjecutada: sql,
        });

        await prisma.dataset.update({
            where: { id: datasetId },
            data: estado === 'Exitosa'
                ? {
                    ultimoResultado: resultado.datos as any,
                    ultimoSchema: resultado.schema as any,
                    ultimaEjecucion: new Date(),
                    estado: dataset.estado === 'Error' ? 'Activo' : dataset.estado,
                }
                : { ultimaEjecucion: new Date(), estado: estadoTrasError },
        });
    }

    if (estado !== 'Exitosa') {
        throw new Error(error || 'Error al ejecutar el dataset');
    }

    return resultado;
}

// ── Extraer valor para KPI ────────────────────────────────────────────────

export function extraerValorParaKpi(
    datos: Record<string, any>[],
    campoValor: string,
    funcionAgregacion?: string | null
): number | null {
    if (!datos || datos.length === 0) return null;

    const func = funcionAgregacion?.toUpperCase() || '';

    // Handle COUNT
    if (func === 'COUNT') {
        if (!campoValor || campoValor === '*') {
            return datos.length;
        }
        return datos.filter(row => row[campoValor] !== null && row[campoValor] !== undefined).length;
    }

    // For other functions, extract numeric values
    const valores = datos
        .map(row => {
            const val = row[campoValor];
            if (val === null || val === undefined) return NaN;
            return typeof val === 'number' ? val : parseFloat(val);
        })
        .filter(v => !isNaN(v));

    if (valores.length === 0) return null;

    switch (func) {
        case 'SUM': return valores.reduce((a, b) => a + b, 0);
        case 'AVG': return valores.reduce((a, b) => a + b, 0) / valores.length;
        case 'MIN': return Math.min(...valores);
        case 'MAX': return Math.max(...valores);
        case 'LAST': return valores[0]; // Already sorted desc in most queries
        default: return valores[0]; // Sin agregación: primer valor
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function detectarTipo(valor: any): string {
    if (valor === null || valor === undefined) return 'null';
    if (typeof valor === 'number') return 'number';
    if (typeof valor === 'bigint') return 'number';
    if (typeof valor === 'boolean') return 'boolean';
    if (valor instanceof Date) return 'date';
    if (typeof valor === 'string') {
        // Check if it looks like a date
        if (/^\d{4}-\d{2}-\d{2}/.test(valor)) return 'date';
        return 'string';
    }
    if (typeof valor === 'object') return 'json';
    return 'string';
}
