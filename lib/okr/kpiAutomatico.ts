/**
 * Actualización de indicadores automáticos (servidor).
 *
 * Un indicador automático toma su valor de un dataset: se ejecuta el dataset (o se usa el resultado de la ejecución
 * programada que acaba de terminar), se calcula el valor con la columna y la función elegidas y se guarda como
 * registro `automatico` del período que corresponde (`periodoCalculo`). Si el valor no cambió, no se crea un registro
 * nuevo. El resultado queda en el indicador (`estadoActualizacion`, `errorActualizacion`, `ultimaActualizacion`) y,
 * al pasar de bien a mal, se avisa una vez a su responsable.
 *
 * Si la consulta del dataset usa {{INICIO_PERIODO}} y {{FIN_PERIODO}}, se ejecuta con las fechas del período que se
 * calcula (y así también se puede recalcular un período pasado). Si no, el valor es el de los datos de hoy.
 */
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { sendPushNotification } from '@/lib/onesignal';
import { getAccesoDeUsuario } from '@/lib/permisosServer';
import { ErrorEjecucionDataset, ejecutarDataset } from '@/lib/datasetEngine';
import type { EventoAlerta } from '@/lib/datos/alertas';
import { variablesDeFecha } from '@/lib/datos/variables';
import { calcularValor, datasetUsaPeriodo, periodoACalcular, periodoCalculoValido, valorParaTipo } from './automaticos';
import { errorDeValor, formatearValor } from './indicadores';
import { esPeriodoFuturo, frecuenciaEfectiva, periodoDeClave, type Periodo } from './periodos';
import { ErrorBaja } from './errores';
import { WHERE_KPI_VISIBLE, ZONA_KPI, registrarValor, type UsuarioRegistro } from './kpiServidor';

/** Quien figura en los registros de una actualización programada. */
export const USUARIO_AUTOMATICO: UsuarioRegistro = { userId: null, nombre: 'Actualización automática' };

const SELECCION = {
    id: true,
    codigoKpi: true,
    nombre: true,
    estado: true,
    tipoRegistro: true,
    datasetId: true,
    campoValor: true,
    funcionAgregacion: true,
    frecuenciaMedicion: true,
    periodoCalculo: true,
    tipoValor: true,
    unidadMedida: true,
    estadoActualizacion: true,
    responsableCargaId: true,
    okr: { select: { estado: true } },
    dataset: {
        select: { id: true, codigoDataset: true, nombre: true, eliminadoEn: true, zonaHoraria: true, modoConsulta: true, consultaSQL: true, definicionVisual: true },
    },
} as const;

type KpiAutomatico = NonNullable<Awaited<ReturnType<typeof leerKpi>>>;
type DatasetDeKpi = NonNullable<KpiAutomatico['dataset']>;

const leerKpi = (id: string) => prisma.kpi.findFirst({ where: { id, ...WHERE_KPI_VISIBLE }, select: SELECCION });

// ── Avisos al responsable ──────────────────────────────────────────

export interface AvisoKpi {
    kpiId: string;
    codigoKpi: string;
    nombre: string;
    responsableId: string;
    motivo: string;
}

/** Un aviso por persona con los indicadores que pasaron a error. No avisa a `excluir` (quien actualizó a mano). */
export async function enviarAvisosKpi(avisos: readonly AvisoKpi[], opciones: { excluir?: readonly (string | null)[] } = {}): Promise<number> {
    const excluir = new Set(opciones.excluir ?? []);
    const porPersona = new Map<string, AvisoKpi[]>();
    for (const a of avisos) {
        if (excluir.has(a.responsableId)) continue;
        porPersona.set(a.responsableId, [...(porPersona.get(a.responsableId) ?? []), a]);
    }
    let enviados = 0;
    for (const [operatorId, lista] of Array.from(porPersona.entries())) {
        try {
            const acceso = await getAccesoDeUsuario(operatorId);
            if (!acceso.activo || !(acceso.puede('okr.ver') || acceso.puede('okr.gestionar'))) continue;
            const uno = lista.length === 1 ? lista[0] : null;
            const titulo = uno ? `No se pudo actualizar ${uno.codigoKpi}` : `${lista.length} indicadores no se pudieron actualizar`;
            const mensaje = uno
                ? `${uno.nombre}: ${uno.motivo}`
                : lista.map(a => `${a.codigoKpi} · ${a.nombre}: ${a.motivo}`).join('\n');
            const url = uno ? `/okr-kpi?tab=kpi&kpi=${uno.kpiId}` : '/okr-kpi?tab=kpi';
            await prisma.activity.create({
                data: {
                    type: 'KPI_ACTUALIZACION_FALLA',
                    priority: 'HIGH',
                    category: 'Indicadores',
                    title: titulo,
                    message: mensaje.slice(0, 2000),
                    entityType: 'kpi',
                    entityId: uno ? uno.kpiId : null,
                    metadata: { url, kpis: lista.map(a => a.kpiId) },
                    recipients: { create: [{ operatorId }] },
                },
            });
            await sendPushNotification({ userIds: [operatorId], title: titulo, message: uno ? mensaje : `${lista.map(a => a.codigoKpi).join(', ')}`, data: { type: 'KPI_ACTUALIZACION_FALLA', url } })
                .catch(e => console.error('[KPI] no se pudo enviar el push', e));
            enviados++;
        } catch (e) {
            console.error('[KPI] no se pudo avisar la falla de actualización a', operatorId, e);
        }
    }
    return enviados;
}

// ── Actualizar un indicador ────────────────────────────────────────

export type ResultadoActualizacion =
    | { kpiId: string; codigoKpi: string; periodo: Periodo; resultado: 'actualizado' | 'sin_cambios'; valor: number; registroId: string | null; ejecucionId: string | null }
    | { kpiId: string; codigoKpi: string; periodo: Periodo; resultado: 'error'; mensaje: string; ejecucionId: string | null };

/** Datos ya obtenidos para el período (la ejecución programada o una compartida entre indicadores del mismo dataset). */
type Fuente = { datos: Record<string, unknown>[]; ejecucionId: string | null } | { error: string; ejecucionId: string | null };

export interface OpcionesActualizacion {
    /** Período a calcular (clave). Sin él, el que corresponde por `periodoCalculo`. */
    periodo?: string | null;
    usuario?: UsuarioRegistro;
    /** Resultado que ya se obtuvo para ese período; si no, se ejecuta el dataset. */
    fuente?: Fuente;
    /** Si se pasa, los avisos se juntan acá (el cron los manda todos juntos); si no, se mandan enseguida. */
    avisos?: AvisoKpi[];
    /** Avisos de falla del dataset (los junta el cron). */
    avisosDataset?: EventoAlerta[];
    ahora?: Date;
}

const motivoCorto = (m: string) => m.replace(/\s+/g, ' ').trim().slice(0, 500);

/** El período que se calcula: el pedido (validado) o el de `periodoCalculo`. */
export function periodoDeActualizacion(kpi: Pick<KpiAutomatico, 'codigoKpi' | 'frecuenciaMedicion' | 'periodoCalculo'>, dataset: Pick<DatasetDeKpi, 'codigoDataset' | 'modoConsulta' | 'consultaSQL' | 'definicionVisual'>, clave: string | null | undefined, ahora: Date): Periodo {
    const porDefecto = periodoACalcular(kpi.frecuenciaMedicion, kpi.periodoCalculo, ahora, ZONA_KPI);
    if (!clave || clave === porDefecto.clave) return porDefecto;
    const f = frecuenciaEfectiva(kpi.frecuenciaMedicion);
    const p = periodoDeClave(f, clave);
    if (!p) throw new ErrorBaja('El período no es válido para la frecuencia del indicador.', 400, { campo: 'periodo' });
    if (esPeriodoFuturo(f, p, ahora, ZONA_KPI)) throw new ErrorBaja(`${p.etiqueta} todavía no empezó.`, 400, { campo: 'periodo' });
    if (!datasetUsaPeriodo(dataset)) {
        throw new ErrorBaja(
            `La consulta de ${dataset.codigoDataset} no usa {{INICIO_PERIODO}} y {{FIN_PERIODO}}: calcula siempre con los datos de hoy, así que no puede recalcular ${p.etiqueta}. Agregá esas variables al filtro de fechas del dataset.`,
            400,
            { campo: 'periodo' }
        );
    }
    return p;
}

/** Lo que falta para poder actualizar el indicador, o null. */
function impedimento(kpi: KpiAutomatico): { mensaje: string; estado: number } | null {
    if (kpi.tipoRegistro !== 'Dataset' || !kpi.datasetId) return { mensaje: 'El indicador no toma sus valores de un dataset.', estado: 400 };
    if (!kpi.dataset) return { mensaje: 'El dataset del indicador ya no existe.', estado: 409 };
    if (kpi.dataset.eliminadoEn) return { mensaje: `El dataset ${kpi.dataset.codigoDataset} está dado de baja.`, estado: 409 };
    if (kpi.estado !== 'Activo') return { mensaje: `${kpi.codigoKpi} está inactivo: activalo para actualizarlo.`, estado: 409 };
    if (kpi.okr && kpi.okr.estado !== 'Activo') return { mensaje: `El objetivo de ${kpi.codigoKpi} no está activo.`, estado: 409 };
    return null;
}

async function obtenerFuente(kpi: KpiAutomatico, periodo: Periodo, opciones: OpcionesActualizacion): Promise<Fuente> {
    if (opciones.fuente) return opciones.fuente;
    const usuario = opciones.usuario ?? USUARIO_AUTOMATICO;
    try {
        const r = await ejecutarDataset(kpi.dataset!.id, {
            origen: 'kpi',
            kpiId: kpi.id,
            usuarioId: usuario.userId,
            usuarioNombre: usuario.nombre,
            periodo: datasetUsaPeriodo(kpi.dataset!) ? { inicio: periodo.inicio, fin: periodo.fin } : null,
            avisos: opciones.avisosDataset,
        });
        return { datos: r.datos, ejecucionId: r.ejecucionId ?? null };
    } catch (e) {
        if (e instanceof ErrorEjecucionDataset) return { error: `El dataset ${kpi.dataset!.codigoDataset} falló: ${e.message}`, ejecucionId: e.ejecucionId };
        return { error: `No se pudo ejecutar el dataset ${kpi.dataset!.codigoDataset}: ${e instanceof Error ? e.message : String(e)}`, ejecucionId: null };
    }
}

/** Guarda el intento fallido y, si el indicador venía bien, avisa a su responsable (una vez por falla). */
async function registrarFalla(kpi: KpiAutomatico, mensaje: string, ejecucionId: string | null, ahora: Date, opciones: OpcionesActualizacion) {
    const datos = { estadoActualizacion: 'error', errorActualizacion: motivoCorto(mensaje), ultimoIntento: ahora, ultimaEjecucionId: ejecucionId };
    // Condicional: de dos actualizaciones simultáneas que fallan, solo una "toma" el cambio a error y avisa.
    const paso = await prisma.kpi.updateMany({ where: { id: kpi.id, OR: [{ estadoActualizacion: null }, { estadoActualizacion: { not: 'error' } }] }, data: datos });
    if (paso.count === 0) {
        await prisma.kpi.update({ where: { id: kpi.id }, data: datos });
        return;
    }
    if (!kpi.responsableCargaId) return;
    const aviso: AvisoKpi = { kpiId: kpi.id, codigoKpi: kpi.codigoKpi, nombre: kpi.nombre, responsableId: kpi.responsableCargaId, motivo: motivoCorto(mensaje) };
    if (opciones.avisos) opciones.avisos.push(aviso);
    else await enviarAvisosKpi([aviso], { excluir: [opciones.usuario?.userId ?? null] });
}

/**
 * Actualiza un indicador automático. Un indicador que no se puede actualizar (no es automático, inactivo, sin
 * dataset) lanza `ErrorBaja`; una falla al obtener o calcular el valor queda registrada y vuelve como `error`.
 */
export async function actualizarKpi(kpiId: string, opciones: OpcionesActualizacion = {}): Promise<ResultadoActualizacion> {
    const ahora = opciones.ahora ?? new Date();
    const usuario = opciones.usuario ?? USUARIO_AUTOMATICO;
    const kpi = await leerKpi(kpiId);
    if (!kpi) throw new ErrorBaja('Indicador no encontrado', 404);
    const imp = impedimento(kpi);
    if (imp) throw new ErrorBaja(imp.mensaje, imp.estado);
    const dataset = kpi.dataset!;
    const periodo = periodoDeActualizacion(kpi, dataset, opciones.periodo, ahora);

    const fallar = async (mensaje: string, ejecucionId: string | null): Promise<ResultadoActualizacion> => {
        await registrarFalla(kpi, mensaje, ejecucionId, ahora, opciones);
        return { kpiId, codigoKpi: kpi.codigoKpi, periodo, resultado: 'error', mensaje: motivoCorto(mensaje), ejecucionId };
    };

    const fuente = await obtenerFuente(kpi, periodo, opciones);
    if ('error' in fuente) return fallar(fuente.error, fuente.ejecucionId);
    const calculo = calcularValor(fuente.datos, kpi.campoValor, kpi.funcionAgregacion);
    if ('error' in calculo) return fallar(calculo.error, fuente.ejecucionId);
    const valor = valorParaTipo(calculo.valor, kpi.tipoValor);
    const invalido = errorDeValor(valor, kpi.tipoValor);
    if (invalido) return fallar(`El valor calculado (${formatearValor(valor, kpi)}) no sirve para el indicador: ${invalido.charAt(0).toLowerCase()}${invalido.slice(1)}.`, fuente.ejecucionId);

    // Dos intentos: si otra actualización guardó el mismo período recién, se vuelve a comparar con lo que quedó.
    for (let intento = 0; intento < 2; intento++) {
        const vigente = await prisma.kpiHistorico.findFirst({ where: { kpiId, periodo: periodo.clave, estado: 'vigente' }, select: { id: true, valorObtenido: true } });
        const listo = { estadoActualizacion: 'ok', errorActualizacion: null, ultimaActualizacion: ahora, ultimoIntento: ahora, ultimaEjecucionId: fuente.ejecucionId };
        if (vigente && Math.abs(vigente.valorObtenido - valor) < 1e-9) {
            await prisma.kpi.update({ where: { id: kpiId }, data: listo });
            return { kpiId, codigoKpi: kpi.codigoKpi, periodo, resultado: 'sin_cambios', valor, registroId: vigente.id, ejecucionId: fuente.ejecucionId };
        }
        try {
            const r = await registrarValor(
                kpiId,
                { periodo: periodo.clave, valor, observaciones: `Actualización desde el dataset ${dataset.codigoDataset}` },
                usuario,
                { origen: 'automatico', ejecucionId: fuente.ejecucionId, ahora }
            );
            await prisma.kpi.update({ where: { id: kpiId }, data: listo });
            await logAudit({
                userId: usuario.userId ?? undefined,
                userName: usuario.nombre ?? undefined,
                action: r.anterior ? 'UPDATE' : 'CREATE',
                entity: 'KPI_MEDICION',
                entityId: r.registro.id,
                oldValue: r.anterior ?? undefined,
                newValue: r.registro,
                metadata: { kpiId, kpiCodigo: kpi.codigoKpi, periodo: periodo.clave, reemplaza: r.anterior?.id ?? null, datasetId: dataset.id, ejecucionId: fuente.ejecucionId, automatico: true },
            });
            return { kpiId, codigoKpi: kpi.codigoKpi, periodo, resultado: 'actualizado', valor, registroId: r.registro.id, ejecucionId: fuente.ejecucionId };
        } catch (e) {
            if (e instanceof ErrorBaja && e.estado === 409 && intento === 0) continue;
            if (e instanceof ErrorBaja) return fallar(e.message, fuente.ejecucionId);
            throw e;
        }
    }
    return fallar('Otra actualización guardó el mismo período a la vez. Se vuelve a intentar en la próxima ejecución.', fuente.ejecucionId);
}

// ── Después de una ejecución programada ────────────────────────────

export interface ResultadoKpisDelDataset {
    actualizados: number;
    sinCambios: number;
    errores: number;
    /** No entraron en el tiempo del cron: se actualizan en la próxima ejecución o con "Actualizar ahora". */
    pospuestos: number;
    detalles: { codigo: string; periodo: string; resultado: string; mensaje?: string }[];
}

/**
 * Actualiza los indicadores automáticos de un dataset con el resultado de su ejecución programada. Si la consulta usa
 * variables de período, se ejecuta una vez por cada período distinto que calculan sus indicadores (el del mes en
 * curso reutiliza la ejecución programada).
 */
export async function actualizarKpisDelDataset(
    datasetId: string,
    ejecucion: { datos: Record<string, unknown>[]; ejecucionId: string | null },
    contexto: { avisos: AvisoKpi[]; avisosDataset?: EventoAlerta[]; puedeEjecutar?: () => boolean; ahora?: Date }
): Promise<ResultadoKpisDelDataset> {
    const ahora = contexto.ahora ?? new Date();
    const resultado: ResultadoKpisDelDataset = { actualizados: 0, sinCambios: 0, errores: 0, pospuestos: 0, detalles: [] };
    const kpis = await prisma.kpi.findMany({
        where: { ...WHERE_KPI_VISIBLE, datasetId, tipoRegistro: 'Dataset', estado: 'Activo', AND: [{ OR: [{ okrId: null }, { okr: { estado: 'Activo' } }] }] },
        select: { id: true, codigoKpi: true, frecuenciaMedicion: true, periodoCalculo: true },
        orderBy: { codigoKpi: 'asc' },
    });
    if (kpis.length === 0) return resultado;
    const ds = await prisma.dataset.findUnique({ where: { id: datasetId }, select: { codigoDataset: true, zonaHoraria: true, modoConsulta: true, consultaSQL: true, definicionVisual: true } });
    if (!ds) return resultado;

    const conPeriodo = datasetUsaPeriodo(ds);
    // Con variables de período, la ejecución programada calculó el mes en curso (en la zona del dataset).
    const fechas = variablesDeFecha({ zonaHoraria: ds.zonaHoraria, ahora });
    const fuentes = new Map<string, Fuente | null>();
    const fuenteDe = async (p: Periodo): Promise<Fuente | null> => {
        if (!conPeriodo || (p.inicio === fechas.INICIO_PERIODO && p.fin === fechas.FIN_PERIODO)) return ejecucion;
        const clave = `${p.inicio}|${p.fin}`;
        if (fuentes.has(clave)) return fuentes.get(clave)!;
        if (contexto.puedeEjecutar && !contexto.puedeEjecutar()) {
            fuentes.set(clave, null);
            return null;
        }
        let f: Fuente;
        try {
            const r = await ejecutarDataset(datasetId, { origen: 'kpi', usuarioNombre: USUARIO_AUTOMATICO.nombre, periodo: { inicio: p.inicio, fin: p.fin }, avisos: contexto.avisosDataset });
            f = { datos: r.datos, ejecucionId: r.ejecucionId ?? null };
        } catch (e) {
            f = e instanceof ErrorEjecucionDataset
                ? { error: `El dataset ${ds.codigoDataset} falló: ${e.message}`, ejecucionId: e.ejecucionId }
                : { error: `No se pudo ejecutar el dataset ${ds.codigoDataset}: ${e instanceof Error ? e.message : String(e)}`, ejecucionId: null };
        }
        fuentes.set(clave, f);
        return f;
    };

    for (const k of kpis) {
        const periodo = periodoACalcular(k.frecuenciaMedicion, periodoCalculoValido(k.periodoCalculo), ahora, ZONA_KPI);
        try {
            const fuente = await fuenteDe(periodo);
            if (!fuente) {
                resultado.pospuestos++;
                resultado.detalles.push({ codigo: k.codigoKpi, periodo: periodo.clave, resultado: 'pospuesto' });
                continue;
            }
            const r = await actualizarKpi(k.id, { fuente, avisos: contexto.avisos, ahora });
            if (r.resultado === 'actualizado') resultado.actualizados++;
            else if (r.resultado === 'sin_cambios') resultado.sinCambios++;
            else resultado.errores++;
            resultado.detalles.push({ codigo: k.codigoKpi, periodo: periodo.clave, resultado: r.resultado, ...(r.resultado === 'error' ? { mensaje: r.mensaje } : {}) });
        } catch (e) {
            resultado.errores++;
            resultado.detalles.push({ codigo: k.codigoKpi, periodo: periodo.clave, resultado: 'error', mensaje: e instanceof Error ? e.message : String(e) });
            console.error('[KPI] no se pudo actualizar', k.codigoKpi, e);
        }
    }
    return resultado;
}

