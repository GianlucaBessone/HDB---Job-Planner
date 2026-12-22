import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { analizarSQL, aplicarLimite } from './datos/analizarSQL';
import { compilarVisual } from './datos/compilador';
import { resolverVariables, valoresDeVariables, variablesDeFecha, type VariableDefinicion } from './datos/variables';
import { CODIGOS_PROPIOS, interpretarErrorSQL, type ErrorEjecucion } from './datos/erroresSQL';
import { limiteRecordatorio, tipoAvisoFalla, type EventoAlerta } from './datos/alertas';
import { enviarAvisosDatasets } from './datos/avisosDataset';
import { motivoTablaProtegida, esColumnaProtegida } from './datos/protegidos';
import { avisosDelPlan, tablasDelPlan, type NodoPlan } from './datos/planConsulta';

// Lo que antes vivía acá y sigue importándose desde este módulo.
export type { VariableDefinicion };

// ── Tipos ─────────────────────────────────────────────────────────────────

export interface ResultadoDataset {
    datos: Record<string, any>[];
    schema: { nombre: string; tipo: string }[];
    cantidadRegistros: number;
    duracionMs: number;
    consultaEjecutada: string;
    /** Solo al probar: lo que el plan de la consulta completa anticipa (tablas grandes enteras, productos cruzados…). */
    avisosCosto?: string[];
    /** La ejecución registrada (al ejecutar, no al probar). */
    ejecucionId?: string;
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
const TIMEOUT_PLAN_MS = 3_000;
const LIMITE_PREDETERMINADO = 10_000;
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
    opciones: { variables?: VariableDefinicion[] | null; zonaHoraria?: string | null; periodo?: { inicio: string; fin: string } | null; limite: number }
): string {
    const resuelta = resolverVariables(sql, opciones.variables, { zonaHoraria: opciones.zonaHoraria, periodo: opciones.periodo });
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

function armarResultado(datos: Record<string, any>[], duracionMs: number, sql: string): ResultadoDataset {
    // Las columnas numeric (AVG, SUM de decimales…) llegan como Decimal de Prisma: se guardan y se tipan como número.
    const schema = datos.length > 0
        ? Object.keys(datos[0]).map(key => {
            const fila = datos.find(r => r[key] !== null && r[key] !== undefined);
            return { nombre: key, tipo: detectarTipo(fila ? fila[key] : datos[0][key]) };
        })
        : [];

    const datosSerializados = datos.map(row => {
        const nueva: Record<string, any> = {};
        for (const [key, val] of Object.entries(row)) nueva[key] = valorSerializable(val);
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

// ── Plan de la consulta (avisos de costo) ─────────────────────────────────

/**
 * Avisos de costo de una consulta ya validada: pide el plan (EXPLAIN sin ANALYZE, que no la ejecuta) en una
 * transacción de solo lectura y el tamaño estimado de las tablas que lee. Si algo falla, no hay avisos: es una ayuda,
 * no un control.
 */
async function avisosDeCosto(sql: string, limite: number): Promise<string[]> {
    try {
        return await prisma.$transaction(
            async (tx) => {
                await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
                await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${TIMEOUT_PLAN_MS}`);
                const filas = await tx.$queryRawUnsafe<Record<string, unknown>[]>(`EXPLAIN (FORMAT JSON) ${sql}`);
                const crudo = filas[0]?.['QUERY PLAN'];
                const plan = (typeof crudo === 'string' ? JSON.parse(crudo) : crudo) as { Plan?: NodoPlan }[] | undefined;
                const raiz = plan?.[0]?.Plan;
                if (!raiz) return [];
                const tablas = tablasDelPlan(raiz);
                const tamanos = tablas.length > 0
                    ? await tx.$queryRaw<{ relname: string; reltuples: number }[]>`
                          SELECT relname, reltuples::float8 AS reltuples FROM pg_class
                          WHERE relkind IN ('r', 'p', 'm') AND relnamespace = 'public'::regnamespace AND relname = ANY(${tablas})`
                    : [];
                return avisosDelPlan(raiz, { filasPorTabla: Object.fromEntries(tamanos.map(t => [t.relname, Number(t.reltuples)])), limite });
            },
            { maxWait: 5_000, timeout: TIMEOUT_PLAN_MS + 3_000 }
        );
    } catch (err) {
        console.warn('[datasets] Sin plan de la consulta:', (err as Error)?.message);
        return [];
    }
}

// ── Probar una consulta (editor) ──────────────────────────────────────────

export async function testearSQL(
    sql: string,
    opciones?: {
        variables?: VariableDefinicion[] | null;
        limite?: number;
        zonaHoraria?: string | null;
        /** Con el máximo de filas del dataset, se agregan los avisos de costo de la consulta completa. */
        limiteRegistros?: number | null;
    }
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
    } catch (err) {
        const e = interpretarErrorSQL(err, TIMEOUT_PRUEBA_MS / 1000);
        throw new ErrorEjecucionDataset(e.mensaje, { ejecucionId: null, codigo: e.codigo, sugerencia: e.sugerencia });
    }
    const resultado = armarResultado(datos, Date.now() - inicio, sqlEjecutar);
    if (opciones?.limiteRegistros !== undefined) {
        // El plan es el de la consulta como corre programada (con el máximo del dataset), no el de la prueba.
        const limite = Math.min(Math.max(1, Math.floor(opciones.limiteRegistros ?? LIMITE_PREDETERMINADO) || LIMITE_PREDETERMINADO), LIMITE_MAXIMO);
        const completa = prepararConsulta(sql, { variables: opciones.variables, zonaHoraria: opciones.zonaHoraria, limite });
        resultado.avisosCosto = await avisosDeCosto(completa, limite);
    }
    return resultado;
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

/** Hasta cuántos valores distintos devuelve `valoresDistintos`. */
export const LIMITE_VALORES_DISTINTOS = 100;

/**
 * Valores distintos de una columna, como texto, para elegir el valor de un filtro sin escribirlo.
 * Respeta las tablas y columnas protegidas y corre con el mismo aislamiento de solo lectura que las pruebas.
 */
export async function valoresDistintos(
    nombreTabla: string,
    columna: string,
    buscar?: string | null
): Promise<{ valores: string[]; hayMas: boolean }> {
    const motivo = motivoTablaProtegida(nombreTabla);
    if (motivo) throw new ErrorConsultaDataset([`La tabla "${nombreTabla}" está protegida (${motivo}).`]);
    if (esColumnaProtegida(nombreTabla, columna)) {
        throw new ErrorConsultaDataset([`La columna "${columna}" de "${nombreTabla}" está protegida.`]);
    }
    const existe = await prisma.$queryRaw<{ n: number }[]>`
        SELECT 1 AS n FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${nombreTabla} AND column_name = ${columna}
    `;
    if (existe.length === 0) throw new ErrorConsultaDataset([`La columna "${columna}" no existe en "${nombreTabla}".`]);

    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const texto = (s: string) => `'${s.replace(/'/g, "''")}'`;
    const col = `${q(columna)}::text`;
    const filtro = buscar?.trim()
        ? ` AND ${col} ILIKE ${texto(`%${buscar.trim().replace(/[\\%_]/g, m => `\\${m}`)}%`)}`
        : '';
    const sql = `SELECT DISTINCT ${col} AS valor FROM ${q(nombreTabla)} WHERE ${q(columna)} IS NOT NULL${filtro} ORDER BY 1 LIMIT ${LIMITE_VALORES_DISTINTOS + 1}`;

    let filas: Record<string, any>[];
    try {
        filas = await ejecutarSoloLectura(sql, 5_000);
    } catch (err) {
        const e = interpretarErrorSQL(err, 5);
        throw new ErrorEjecucionDataset(e.mensaje, { ejecucionId: null, codigo: e.codigo, sugerencia: e.sugerencia });
    }
    const valores = filas.map(f => String(f.valor));
    return { valores: valores.slice(0, LIMITE_VALORES_DISTINTOS), hayMas: valores.length > LIMITE_VALORES_DISTINTOS };
}

// ── Ejecutar Dataset ──────────────────────────────────────────────────────

/** `grafico` queda por las ejecuciones viejas que pedían los gráficos del tablero (la sección se quitó en la fase 12). */
export type OrigenEjecucion = 'manual' | 'programada' | 'kpi' | 'grafico';

export const ORIGENES_EJECUCION: readonly OrigenEjecucion[] = ['manual', 'programada', 'kpi', 'grafico'];

/** La ejecución quedó registrada con error: trae el mensaje en lenguaje llano y el id para ver el detalle. */
export class ErrorEjecucionDataset extends Error {
    ejecucionId: string | null;
    codigo: string;
    sugerencia?: string;
    constructor(mensaje: string, datos: { ejecucionId: string | null; codigo: string; sugerencia?: string }) {
        super(mensaje);
        this.name = 'ErrorEjecucionDataset';
        this.ejecucionId = datos.ejecucionId;
        this.codigo = datos.codigo;
        this.sugerencia = datos.sugerencia;
    }
}

export interface OpcionesEjecucion {
    /** Trae 10 filas y no registra nada (vista previa). */
    preview?: boolean;
    usuarioId?: string | null;
    usuarioNombre?: string | null;
    origen?: OrigenEjecucion;
    /** KPI que pidió la ejecución (origen kpi). */
    kpiId?: string | null;
    /** Período que calcula el KPI: valores de {{INICIO_PERIODO}} y {{FIN_PERIODO}} (AAAA-MM-DD). */
    periodo?: { inicio: string; fin: string } | null;
    /** @deprecated usar `origen`. */
    tipo?: 'Manual' | 'Programada';
    /**
     * Si se pasa, los avisos de falla se juntan acá en lugar de mandarse (el cron los manda todos juntos al final).
     * Si no, se mandan enseguida, sin avisar a quien ejecutó.
     */
    avisos?: EventoAlerta[];
}

/** Ejecuciones que quedaron "en curso" más del doble de su tiempo límite (el proceso se cortó): pasan a Interrumpida. */
export async function marcarEjecucionesInterrumpidas(): Promise<number> {
    return prisma.$executeRaw`
        UPDATE "DatasetEjecucion" e
        SET "estado" = 'Interrumpida',
            "fechaFin" = NOW(),
            "errorCodigo" = ${CODIGOS_PROPIOS.INTERRUMPIDA},
            "mensajeError" = 'La ejecución se cortó antes de terminar (el proceso se reinició o superó el tiempo del servidor).'
        FROM "Dataset" d
        WHERE e."datasetId" = d."id"
          AND e."estado" = 'EnCurso'
          AND e."fechaEjecucion" < NOW() - make_interval(secs => LEAST(GREATEST(d."timeoutSegundos", 1), ${TIMEOUT_MAXIMO_S}) * 2 + 60)
    `;
}

export async function ejecutarDataset(datasetId: string, opciones: OpcionesEjecucion = {}): Promise<ResultadoDataset> {
    const dataset = await prisma.dataset.findUnique({
        where: { id: datasetId },
        select: {
            id: true,
            codigoDataset: true,
            nombre: true,
            categoriaId: true,
            estado: true,
            eliminadoEn: true,
            modoConsulta: true,
            consultaSQL: true,
            definicionVisual: true,
            variables: true,
            zonaHoraria: true,
            limiteRegistros: true,
            timeoutSegundos: true,
        },
    });

    if (!dataset || dataset.eliminadoEn) {
        throw new Error('Dataset no encontrado');
    }

    const variables = (dataset.variables as unknown as VariableDefinicion[]) || [];
    const timeoutS = Math.min(Math.max(1, dataset.timeoutSegundos || 30), TIMEOUT_MAXIMO_S);

    // Vista previa: no deja rastro en el historial ni toca el estado del dataset.
    if (opciones.preview) {
        const sql = prepararConsulta(consultaBase(dataset), { variables, zonaHoraria: dataset.zonaHoraria, periodo: opciones.periodo, limite: LIMITE_PRUEBA });
        const inicio = Date.now();
        try {
            return armarResultado(await ejecutarSoloLectura(sql, timeoutS * 1000), Date.now() - inicio, sql);
        } catch (err) {
            const e = interpretarErrorSQL(err, timeoutS);
            throw new ErrorEjecucionDataset(e.mensaje, { ejecucionId: null, codigo: e.codigo, sugerencia: e.sugerencia });
        }
    }

    const origen: OrigenEjecucion = opciones.origen ?? (opciones.tipo === 'Programada' ? 'programada' : 'manual');
    let usuarioNombre = opciones.usuarioNombre ?? null;
    if (opciones.usuarioId && !usuarioNombre) {
        const op = await prisma.operator.findUnique({ where: { id: opciones.usuarioId }, select: { nombreCompleto: true } });
        usuarioNombre = op?.nombreCompleto ?? null;
    }

    // La fila se crea al empezar: si el proceso se corta, queda "en curso" y el cron la marca interrumpida.
    const inicio = new Date();
    const ejecucion = await prisma.datasetEjecucion.create({
        data: {
            datasetId,
            fechaEjecucion: inicio,
            estado: 'EnCurso',
            origen,
            tipo: origen === 'programada' ? 'Programada' : 'Manual',
            usuarioId: opciones.usuarioId || null,
            usuarioNombre,
            kpiId: opciones.kpiId || null,
        },
        select: { id: true },
    });

    const fallar = async (e: ErrorEjecucion, extra: { consultaEjecutada?: string | null; variables?: Record<string, string>; errores?: string[] }) => {
        const fin = new Date();
        await prisma.datasetEjecucion.update({
            where: { id: ejecucion.id },
            data: {
                estado: e.esTimeout ? 'Timeout' : 'Error',
                fechaFin: fin,
                duracionMs: fin.getTime() - inicio.getTime(),
                cantidadRegistros: 0,
                mensajeError: e.mensaje,
                consultaEjecutada: extra.consultaEjecutada ?? null,
                variables: extra.variables && Object.keys(extra.variables).length > 0 ? extra.variables : undefined,
                errorCodigo: e.codigo,
                errorDetalle: { tecnico: e.tecnico, sugerencia: e.sugerencia ?? null, errores: extra.errores ?? null },
            },
        });
        await registrarFalla(dataset, ejecucion.id, e.mensaje, fin, opciones);
        throw new ErrorEjecucionDataset(e.mensaje, { ejecucionId: ejecucion.id, codigo: e.codigo, sugerencia: e.sugerencia });
    };

    // 1. Preparar la consulta. Si no se puede ejecutar, queda registrado igual.
    let base: string;
    try {
        base = consultaBase(dataset);
    } catch (err: any) {
        const visual = dataset.modoConsulta === 'Visual' && !!dataset.definicionVisual;
        const codigo = visual ? CODIGOS_PROPIOS.VISUAL_INVALIDA : CODIGOS_PROPIOS.SIN_CONSULTA;
        const mensaje = err instanceof ErrorConsultaDataset
            ? (visual ? `La consulta visual está incompleta: ${err.errores.join(' ')}` : err.errores.join(' '))
            : `La consulta visual no se pudo armar: ${err?.message ?? err}`;
        return fallar({ codigo, mensaje, tecnico: String(err?.message ?? err), esTimeout: false }, {});
    }
    const opcionesVariables = { zonaHoraria: dataset.zonaHoraria, periodo: opciones.periodo };
    const valores = valoresDeVariables(base, variables, opcionesVariables);

    let sql: string;
    try {
        sql = prepararConsulta(base, { variables, ...opcionesVariables, limite: dataset.limiteRegistros || 10_000 });
    } catch (err: any) {
        const errores: string[] = err instanceof ErrorConsultaDataset ? err.errores : [String(err?.message ?? err)];
        return fallar(
            { codigo: CODIGOS_PROPIOS.SQL_INVALIDO, mensaje: errores.join(' '), tecnico: errores.join('\n'), esTimeout: false },
            { consultaEjecutada: resolverVariables(base, variables, opcionesVariables), variables: valores, errores }
        );
    }

    // 2. Ejecutar en solo lectura con el límite de tiempo del dataset.
    let datos: Record<string, any>[];
    try {
        datos = await ejecutarSoloLectura(sql, timeoutS * 1000);
    } catch (err) {
        return fallar(interpretarErrorSQL(err, timeoutS), { consultaEjecutada: sql, variables: valores });
    }

    // 3. Registrar el resultado.
    const fin = new Date();
    const resultado = armarResultado(datos, fin.getTime() - inicio.getTime(), sql);
    await prisma.datasetEjecucion.update({
        where: { id: ejecucion.id },
        data: {
            estado: 'Exitosa',
            fechaFin: fin,
            duracionMs: resultado.duracionMs,
            cantidadRegistros: resultado.cantidadRegistros,
            consultaEjecutada: sql,
            variables: Object.keys(valores).length > 0 ? valores : undefined,
        },
    });
    // Un período que no es el de hoy (recalcular un mes pasado) queda en el historial, pero no reemplaza el último
    // resultado del dataset, que sigue siendo el de su consulta con las fechas de hoy.
    const otroPeriodo = !!opciones.periodo && esOtroPeriodo(opciones.periodo, dataset.zonaHoraria, inicio);
    await registrarExito(dataset, ejecucion.id, resultado, fin, opciones, { guardarResultado: !otroPeriodo });
    return { ...resultado, ejecucionId: ejecucion.id };
}

/** El período no es el predeterminado de {{INICIO_PERIODO}} / {{FIN_PERIODO}} (el mes en curso en la zona del dataset). */
function esOtroPeriodo(periodo: { inicio: string; fin: string }, zonaHoraria: string | null | undefined, ahora: Date): boolean {
    const hoy = variablesDeFecha({ zonaHoraria, ahora });
    return periodo.inicio !== hoy.INICIO_MES || periodo.fin !== hoy.FIN_MES;
}

function consultaBase(dataset: { modoConsulta: string; consultaSQL: string | null; definicionVisual: unknown; zonaHoraria?: string | null }): string {
    if (dataset.modoConsulta === 'Visual' && dataset.definicionVisual) {
        const r = compilarVisual(dataset.definicionVisual, { zonaHoraria: dataset.zonaHoraria });
        if (!r.sql) throw new ErrorConsultaDataset(r.problemas);
        return r.sql;
    }
    if (dataset.consultaSQL?.trim()) return dataset.consultaSQL;
    throw new ErrorConsultaDataset(['El dataset no tiene una consulta definida.']);
}

type DatasetAviso = { id: string; codigoDataset: string; nombre: string; categoriaId: string | null; estado: string };

async function despacharAvisos(evento: EventoAlerta, opciones: OpcionesEjecucion) {
    if (opciones.avisos) {
        opciones.avisos.push(evento);
        return;
    }
    await enviarAvisosDatasets([evento], { excluir: opciones.usuarioId ? [opciones.usuarioId] : [] });
}

/**
 * Falla: suma una falla consecutiva y, si corresponde, avisa. El aviso se "toma" con una actualización
 * condicional sobre alertaEnviadaEn, así dos ejecuciones simultáneas no avisan dos veces.
 */
async function registrarFalla(dataset: DatasetAviso, ejecucionId: string, mensaje: string, ahora: Date, opciones: OpcionesEjecucion) {
    try {
        const actualizado = await prisma.dataset.update({
            where: { id: dataset.id },
            data: {
                ultimaEjecucion: ahora,
                estado: dataset.estado === 'Inactivo' ? 'Inactivo' : 'Error',
                fallasConsecutivas: { increment: 1 },
            },
            select: { fallasConsecutivas: true },
        });
        const tomado = await prisma.dataset.updateMany({
            where: { id: dataset.id, OR: [{ alertaEnviadaEn: null }, { alertaEnviadaEn: { lte: limiteRecordatorio(ahora) } }] },
            data: { alertaEnviadaEn: ahora },
        });
        if (tomado.count === 0) return;
        await despacharAvisos({
            tipo: tipoAvisoFalla(actualizado.fallasConsecutivas),
            datasetId: dataset.id,
            codigoDataset: dataset.codigoDataset,
            nombre: dataset.nombre,
            categoriaId: dataset.categoriaId,
            ejecucionId,
            mensaje,
            fallasConsecutivas: actualizado.fallasConsecutivas,
        }, opciones);
    } catch (e) {
        console.error('[DATASETS] no se pudo registrar la falla de', dataset.codigoDataset, e);
    }
}

/** Éxito: guarda el resultado, pone en cero las fallas y, si se había avisado la falla, avisa que se recuperó. */
async function registrarExito(dataset: DatasetAviso, ejecucionId: string, resultado: ResultadoDataset, ahora: Date, opciones: OpcionesEjecucion, extra: { guardarResultado: boolean } = { guardarResultado: true }) {
    const recuperado = await prisma.dataset.updateMany({
        where: { id: dataset.id, alertaEnviadaEn: { not: null } },
        data: { alertaEnviadaEn: null },
    });
    await prisma.dataset.update({
        where: { id: dataset.id },
        data: {
            ...(extra.guardarResultado && { ultimoResultado: resultado.datos as any, ultimoSchema: resultado.schema as any }),
            ultimaEjecucion: ahora,
            estado: dataset.estado === 'Error' ? 'Activo' : dataset.estado,
            fallasConsecutivas: 0,
        },
    });
    if (recuperado.count === 0) return;
    try {
        await despacharAvisos({
            tipo: 'recuperacion',
            datasetId: dataset.id,
            codigoDataset: dataset.codigoDataset,
            nombre: dataset.nombre,
            categoriaId: dataset.categoriaId,
            ejecucionId,
        }, opciones);
    } catch (e) {
        console.error('[DATASETS] no se pudo avisar la recuperación de', dataset.codigoDataset, e);
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** Decimal de Prisma (columnas numeric): `Prisma.Decimal` o un objeto con su forma (otra copia de decimal.js). */
function esDecimal(valor: any): boolean {
    return valor instanceof Prisma.Decimal || (!!valor && typeof valor === 'object' && typeof valor.toNumber === 'function' && 'd' in valor && 'e' in valor && 's' in valor);
}

/** bigint y Decimal como número (un Decimal que no entra en un número queda como texto). */
function valorSerializable(valor: any): any {
    if (typeof valor === 'bigint') return Number(valor);
    if (esDecimal(valor)) {
        const n = Number(valor.toString());
        return Number.isFinite(n) ? n : valor.toString();
    }
    return valor;
}

function detectarTipo(valor: any): string {
    if (valor === null || valor === undefined) return 'null';
    if (typeof valor === 'number') return 'number';
    if (typeof valor === 'bigint') return 'number';
    if (esDecimal(valor)) return 'number';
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
