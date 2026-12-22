/**
 * Carga masiva de indicadores en el servidor (fase 7): la planilla de un mes y el guardado en lote. Las reglas de
 * cada registro son las de `validarRegistro` (las mismas que al registrar uno solo); las de la planilla, de
 * `planilla.ts`.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatoISO } from '@/lib/datos/zonaHoraria';
import { recalcularAvanceOkr, recalcularKpi } from '@/lib/okrKpiEngine';
import { ErrorBaja } from './errores';
import { esAutomatico, formatearValor, sentidoValido, tipoValorValido } from './indicadores';
import { SELECCION_REGISTRO, WHERE_KPI_VISIBLE, ZONA_KPI, datosDeRegistroNuevo, validarRegistro, type UsuarioRegistro } from './kpiServidor';
import { FRECUENCIAS_PLANILLA, mesPredeterminado, mesesDeReferencia, periodosDePlanilla } from './planilla';
import { etiquetaCorta, fechaDeRegistro, frecuenciaEfectiva, periodoAnterior, periodoDeClave } from './periodos';
import type { FilaPlanilla, KpiPlanilla, Planilla, ResultadoFilaLote, ResultadoLote } from './tipos';

const SELECCION_PLANILLA = {
    id: true, codigoKpi: true, nombre: true, estado: true, fechaCreacion: true, frecuenciaMedicion: true, tipoRegistro: true,
    sentido: true, tipoValor: true, unidadMedida: true, valorObjetivo: true, valorMinimoAceptable: true, valorMaximoEsperado: true,
    okr: { select: { id: true, codigoOkr: true, nombre: true, estado: true, fechaInicio: true } },
    area: { select: { id: true, nombre: true } },
    sector: { select: { id: true, nombre: true } },
    categoria: { select: { id: true, nombre: true } },
    responsableCarga: { select: { id: true, nombreCompleto: true } },
    dataset: { select: { codigoDataset: true, nombre: true } },
} satisfies Prisma.KpiSelect;

/**
 * La planilla del mes: cada indicador activo (y con su objetivo activo) en el período que cierra en el mes y en los
 * anteriores sin registrar, con el valor vigente de cada uno y el del período previo.
 */
export async function planillaDelMes(mes: string, hoy = new Date(), opciones: { responsableId?: string } = {}): Promise<Planilla> {
    const kpis = await prisma.kpi.findMany({
        where: {
            ...WHERE_KPI_VISIBLE,
            estado: 'Activo',
            AND: [{ OR: [{ okrId: null }, { okr: { estado: 'Activo' } }] }],
            ...(opciones.responsableId ? { responsableCargaId: opciones.responsableId } : {}),
        },
        select: SELECCION_PLANILLA,
        orderBy: { codigoKpi: 'asc' },
    });
    const enPlanilla = kpis.filter(k => FRECUENCIAS_PLANILLA.includes(frecuenciaEfectiva(k.frecuenciaMedicion)));
    const fueraDePlanilla = kpis
        .filter(k => !enPlanilla.includes(k) && !esAutomatico(k))
        .map(k => ({ id: k.id, codigoKpi: k.codigoKpi, nombre: k.nombre, frecuencia: frecuenciaEfectiva(k.frecuenciaMedicion) }));

    // Las claves que pueden entrar: los períodos que puede pedir la planilla y los anteriores de cada uno (para
    // mostrar el valor previo). Las de frecuencias distintas no se confunden ("2026-11", "2026-T4", "2026-S2", "2026").
    const claves = new Set<string>();
    for (const f of FRECUENCIAS_PLANILLA) {
        for (const { periodo } of periodosDePlanilla({ frecuencia: f, mes, registrados: [], desde: null })) {
            claves.add(periodo.clave);
            claves.add(periodoAnterior(f, periodo).clave);
        }
    }

    const ids = enPlanilla.map(k => k.id);
    const [vigentes, primeros] = ids.length === 0 ? [[], []] : await Promise.all([
        prisma.kpiHistorico.findMany({
            where: { kpiId: { in: ids }, estado: 'vigente', periodo: { in: Array.from(claves) } },
            select: { id: true, kpiId: true, periodo: true, valorObtenido: true, usuarioRegistroNombre: true, createdAt: true, origen: true, comentario: true },
        }),
        prisma.kpiHistorico.groupBy({ by: ['kpiId'], where: { kpiId: { in: ids }, estado: 'vigente' }, _min: { fechaMedicion: true } }),
    ]);
    const porClave = new Map(vigentes.map(r => [`${r.kpiId}:${r.periodo}`, r]));
    const primero = new Map(primeros.map(p => [p.kpiId, p._min.fechaMedicion]));

    const filas: FilaPlanilla[] = [];
    for (const k of enPlanilla) {
        const f = frecuenciaEfectiva(k.frecuenciaMedicion);
        const automatico = esAutomatico(k);
        // Desde cuándo se mide (como en la grilla): el alta o el registro más viejo; nunca antes del objetivo.
        const masViejo = primero.get(k.id);
        const desdeKpi = masViejo && masViejo < k.fechaCreacion ? masViejo : k.fechaCreacion;
        const desde = k.okr?.fechaInicio && k.okr.fechaInicio > desdeKpi ? k.okr.fechaInicio : desdeKpi;

        const registrados = vigentes.filter(r => r.kpiId === k.id && r.periodo).map(r => r.periodo as string);
        const periodos = periodosDePlanilla({ frecuencia: f, mes, registrados, desde: formatoISO(fechaDeRegistro(desde, ZONA_KPI)) })
            // Un automático se muestra solo en el período del mes, sin editar: no tiene "atrasados" que cargar a mano.
            .filter(p => !automatico || !p.atrasado);
        const kpi: KpiPlanilla = {
            id: k.id,
            codigoKpi: k.codigoKpi,
            nombre: k.nombre,
            okr: k.okr ? { id: k.okr.id, codigoOkr: k.okr.codigoOkr, nombre: k.okr.nombre } : null,
            area: k.area,
            sector: k.sector,
            categoria: k.categoria,
            responsableCarga: k.responsableCarga,
            sentido: sentidoValido(k.sentido),
            tipoValor: tipoValorValido(k.tipoValor),
            unidadMedida: k.unidadMedida,
            valorObjetivo: k.valorObjetivo,
            valorMinimoAceptable: k.valorMinimoAceptable,
            valorMaximoEsperado: k.valorMaximoEsperado,
            frecuencia: f,
            automatico,
            dataset: k.dataset,
        };
        // Los valores del indicador, del período más reciente al más viejo (solo los de su frecuencia).
        const propios = vigentes
            .filter(r => r.kpiId === k.id && r.periodo && periodoDeClave(f, r.periodo))
            .sort((x, y) => ((y.periodo as string) > (x.periodo as string) ? 1 : -1));
        for (const { periodo, atrasado } of periodos) {
            const actual = porClave.get(`${k.id}:${periodo.clave}`);
            // El último valor antes del período (aunque el inmediato anterior falte).
            const anterior = propios.find(r => (r.periodo as string) < periodo.clave);
            filas.push({
                clave: `${k.id}:${periodo.clave}`,
                kpi,
                periodo,
                atrasado,
                actual: actual
                    ? { id: actual.id, valor: actual.valorObtenido, usuario: actual.usuarioRegistroNombre, fecha: actual.createdAt.toISOString(), origen: actual.origen, comentario: actual.comentario }
                    : null,
                anterior: anterior ? { etiqueta: etiquetaCorta(f, periodoDeClave(f, anterior.periodo as string)!), valor: anterior.valorObtenido } : null,
            });
        }
    }
    return { mes, meses: mesesDeReferencia(hoy, ZONA_KPI), filas, fueraDePlanilla };
}

// ── Guardado en lote ──────────────────────────────────────────────────────

export interface FilaLote {
    kpiId: string;
    periodo: string;
    valor: number;
    observaciones?: string | null;
    /** El registro vigente que vio quien carga (si el período ya tenía valor). */
    reemplazaId?: string | null;
}

/** Otra carga cambió un período entre la lectura y la escritura: se reintenta el lote completo. */
class Reintentar extends Error {}

/** Un registro guardado por el lote, para la auditoría. */
export interface RegistroAuditable {
    registroId: string;
    kpiId: string;
    codigoKpi: string;
    periodo: string;
    valor: number;
    anteriorId: string | null;
    anteriorValor: number | null;
}

/**
 * Guarda las filas en una sola transacción. Cada fila se valida como un registro individual; una fila con error o
 * con un valor que otra persona cargó mientras tanto (conflicto) vuelve con su motivo y las demás se guardan. Cada
 * indicador y cada objetivo se recalculan una sola vez. Si otra carga toca los mismos períodos a la vez, el lote se
 * reintenta (hasta tres veces) con los valores nuevos: lo que cambió vuelve como conflicto.
 */
export async function registrarLote(filas: FilaLote[], usuario: UsuarioRegistro, ahora = new Date()): Promise<{ resultado: ResultadoLote; auditables: RegistroAuditable[] }> {
    for (let intento = 1; ; intento++) {
        try {
            return await prisma.$transaction(tx => guardarLote(tx, filas, usuario, ahora), { timeout: 60_000, maxWait: 10_000 });
        } catch (e: any) {
            const concurrencia = e instanceof Reintentar || e?.code === 'P2002';
            if (concurrencia && intento < 3) continue;
            if (concurrencia) throw new ErrorBaja('Otras personas están registrando los mismos períodos en este momento. Volvé a guardar en unos segundos.', 409);
            throw e;
        }
    }
}

async function guardarLote(tx: Prisma.TransactionClient, filas: FilaLote[], usuario: UsuarioRegistro, ahora: Date): Promise<{ resultado: ResultadoLote; auditables: RegistroAuditable[] }> {
    const ids = Array.from(new Set(filas.map(f => f.kpiId)));
    const kpis = new Map(
        (await tx.kpi.findMany({ where: { id: { in: ids }, ...WHERE_KPI_VISIBLE }, select: SELECCION_REGISTRO })).map(k => [k.id, k])
    );
    const vigentes = new Map(
        (
            await tx.kpiHistorico.findMany({
                where: { estado: 'vigente', OR: filas.map(f => ({ kpiId: f.kpiId, periodo: f.periodo })) },
                select: { id: true, kpiId: true, periodo: true, valorObtenido: true, usuarioRegistroNombre: true, createdAt: true },
            })
        ).map(r => [`${r.kpiId}:${r.periodo}`, r])
    );

    const resultados: ResultadoFilaLote[] = [];
    const nuevos: { clave: string; datos: ReturnType<typeof datosDeRegistroNuevo>; anteriorId: string | null; anteriorValor: number | null; codigoKpi: string }[] = [];
    const vistas = new Set<string>();
    for (const fila of filas) {
        const clave = `${fila.kpiId}:${fila.periodo}`;
        if (vistas.has(clave)) {
            resultados.push({ clave, resultado: 'error', mensaje: 'El período está dos veces en la carga.' });
            continue;
        }
        vistas.add(clave);
        const kpi = kpis.get(fila.kpiId);
        if (!kpi) {
            resultados.push({ clave, resultado: 'error', mensaje: 'El indicador ya no existe o fue eliminado.' });
            continue;
        }
        if (esAutomatico(kpi)) {
            // En la planilla no se carga un automático, aunque lo permita: se hace desde el indicador, con su motivo.
            resultados.push({ clave, resultado: 'error', mensaje: `${kpi.codigoKpi} se actualiza desde ${kpi.dataset ? `el dataset ${kpi.dataset.codigoDataset}` : 'un dataset'}: no se carga en la planilla.` });
            continue;
        }
        let v: ReturnType<typeof validarRegistro>;
        try {
            v = validarRegistro(kpi, fila, 'manual', ahora);
        } catch (e) {
            if (e instanceof ErrorBaja) {
                resultados.push({ clave, resultado: 'error', mensaje: e.message });
                continue;
            }
            throw e;
        }
        const anterior = vigentes.get(clave);
        if (anterior ? fila.reemplazaId !== anterior.id : !!fila.reemplazaId) {
            resultados.push(
                anterior
                    ? {
                          clave,
                          resultado: 'conflicto',
                          mensaje: `${anterior.usuarioRegistroNombre ?? 'Otra persona'} registró ${formatearValor(anterior.valorObtenido, kpi)} (${anterior.createdAt.toLocaleString('es-AR', { timeZone: ZONA_KPI, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })}). Revisalo y confirmá si querés reemplazarlo.`,
                          conflicto: { id: anterior.id, valor: anterior.valorObtenido, usuario: anterior.usuarioRegistroNombre, fecha: anterior.createdAt.toISOString() },
                      }
                    : // El valor que se quería reemplazar ya no está vigente y el período quedó sin valor (se eliminó el indicador y se restauró, por ejemplo).
                      { clave, resultado: 'conflicto', mensaje: 'El valor que ibas a reemplazar cambió. Volvé a cargar la planilla.' }
            );
            continue;
        }
        nuevos.push({
            clave,
            datos: datosDeRegistroNuevo(kpi.id, v, usuario, { origen: 'manual', ahora }),
            anteriorId: anterior?.id ?? null,
            anteriorValor: anterior?.valorObtenido ?? null,
            codigoKpi: kpi.codigoKpi,
        });
        resultados.push({ clave, resultado: 'guardado', reemplazo: !!anterior });
    }

    const auditables: RegistroAuditable[] = [];
    if (nuevos.length > 0) {
        // 1. Los valores que se reemplazan dejan de estar vigentes (condicional: si otra carga ya lo hizo, se reintenta).
        const reemplazados = nuevos.filter(n => n.anteriorId).map(n => n.anteriorId as string);
        if (reemplazados.length > 0) {
            const r = await tx.kpiHistorico.updateMany({ where: { id: { in: reemplazados }, estado: 'vigente' }, data: { estado: 'reemplazado' } });
            if (r.count !== reemplazados.length) throw new Reintentar();
        }
        // 2. Los registros nuevos, en una consulta (el índice único parcial frena una carga simultánea del período).
        const creados = await tx.kpiHistorico.createManyAndReturn({
            data: nuevos.map(n => n.datos),
            select: { id: true, kpiId: true, periodo: true, valorObtenido: true, usuarioRegistroNombre: true, createdAt: true, origen: true },
        });
        const porClave = new Map(creados.map(c => [`${c.kpiId}:${c.periodo}`, c]));
        // 3. Cada reemplazado apunta a su reemplazo.
        const pares = nuevos.filter(n => n.anteriorId).map(n => ({ viejo: n.anteriorId as string, nuevo: porClave.get(n.clave)!.id }));
        if (pares.length > 0) {
            await tx.$executeRaw`
                UPDATE "KpiHistorico" h SET "reemplazadoPorId" = v.nuevo
                FROM unnest(${pares.map(p => p.viejo)}::text[], ${pares.map(p => p.nuevo)}::text[]) AS v(viejo, nuevo)
                WHERE h."id" = v.viejo`;
        }
        for (const r of resultados) {
            const c = porClave.get(r.clave);
            if (r.resultado === 'guardado' && c) {
                r.registro = { id: c.id, valor: c.valorObtenido, usuario: c.usuarioRegistroNombre, fecha: c.createdAt.toISOString(), origen: c.origen };
            }
        }
        for (const n of nuevos) {
            auditables.push({
                registroId: porClave.get(n.clave)!.id,
                kpiId: n.datos.kpiId,
                codigoKpi: n.codigoKpi,
                periodo: n.datos.periodo,
                valor: n.datos.valorObtenido,
                anteriorId: n.anteriorId,
                anteriorValor: n.anteriorValor,
            });
        }
        // 4. Cada indicador una vez y, después, cada objetivo una vez.
        const okrs = new Set<string>();
        for (const kpiId of Array.from(new Set(nuevos.map(n => n.datos.kpiId)))) {
            const okrId = await recalcularKpi(kpiId, tx, { conObjetivo: false });
            if (okrId) okrs.add(okrId);
        }
        for (const okrId of Array.from(okrs)) await recalcularAvanceOkr(okrId, tx);
    }

    return {
        resultado: {
            guardados: resultados.filter(r => r.resultado === 'guardado').length,
            conflictos: resultados.filter(r => r.resultado === 'conflicto').length,
            errores: resultados.filter(r => r.resultado === 'error').length,
            filas: resultados,
        },
        auditables,
    };
}

/**
 * Para el aviso de Inicio: cuántos valores le faltan cargar a la persona (indicadores manuales a su cargo) en el
 * último mes que terminó, o null si no le falta ninguno.
 */
export async function pendientesDeCarga(responsableId: string, hoy = new Date()): Promise<{ mes: string; etiqueta: string; cantidad: number } | null> {
    const mes = mesPredeterminado(hoy, ZONA_KPI);
    const p = await planillaDelMes(mes, hoy, { responsableId });
    const cantidad = p.filas.filter(f => !f.kpi.automatico && !f.actual).length;
    if (cantidad === 0) return null;
    return { mes, etiqueta: p.meses.find(m => m.clave === mes)?.etiqueta ?? mes, cantidad };
}
