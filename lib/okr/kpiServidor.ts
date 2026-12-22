/**
 * Indicadores (KPI) en el servidor: filas livianas con último valor, tendencia y pendientes; detalle con todos los
 * registros; registro de un valor (con reemplazo protegido contra cargas simultáneas) y actualización desde el
 * dataset. Las reglas puras están en `indicadores.ts` y `periodos.ts`.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { INCLUIR_RESPONSABLE, asignarResponsable, comoPlanKpi } from '@/lib/acciones';
import { instanteLocal, ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import { recalcularKpi } from '@/lib/okrKpiEngine';
import { ESTADOS_PLAN_CERRADO } from './objetivos';
import {
    calcularCumplimiento,
    errorDeValor,
    esAutomatico,
    estadoCarga,
    redondearValor,
    sentidoValido,
    tipoValorValido,
    formatearValor,
} from './indicadores';
import { claveDeRegistro, esPeriodoFuturo, frecuenciaEfectiva, periodoActual, periodoDeClave, etiquetaCorta, type Frecuencia, type Periodo } from './periodos';
import { ErrorBaja } from './errores';
import { MINIMO_OBSERVACION } from './planilla';
import type { KpiFila, RegistroFila } from './tipos';
import { actualizacionDelDataset, datasetUsaPeriodo, periodoACalcular, periodoCalculoValido } from './automaticos';
import { estadoVigencia, faltantesIso, hoyEn } from './calidad';

export const ZONA_KPI = ZONA_HORARIA_PREDETERMINADA;

type Db = Prisma.TransactionClient | typeof prisma;

const persona = { select: { id: true, nombreCompleto: true } } as const;
const referencia = { select: { id: true, nombre: true } } as const;
const planAbierto = { estado: { notIn: ESTADOS_PLAN_CERRADO } } satisfies Prisma.TareaWhereInput;

/** Indicadores que se listan: no dados de baja, sin objetivo o con su objetivo sin dar de baja. */
export const WHERE_KPI_VISIBLE = { eliminadoEn: null, OR: [{ okrId: null }, { okr: { eliminadoEn: null } }] } satisfies Prisma.KpiWhereInput;

export const SELECCION_KPI = {
    id: true,
    codigoKpi: true,
    nombre: true,
    descripcion: true,
    estado: true,
    esSgi: true,
    sentido: true,
    tipoValor: true,
    unidadMedida: true,
    valorObjetivo: true,
    valorMinimoAceptable: true,
    valorMaximoEsperado: true,
    frecuenciaMedicion: true,
    tipoRegistro: true,
    permiteCargaManual: true,
    datasetId: true,
    campoValor: true,
    funcionAgregacion: true,
    periodoCalculo: true,
    ultimaActualizacion: true,
    ultimoIntento: true,
    estadoActualizacion: true,
    errorActualizacion: true,
    ultimaEjecucionId: true,
    formulaCalculo: true,
    fuenteDatos: true,
    responsableId: true,
    vigenciaDesde: true,
    vigenciaHasta: true,
    accionesPrevistas: true,
    recursos: true,
    fechaCreacion: true,
    eliminadoEn: true,
    okr: { select: { id: true, codigoOkr: true, nombre: true, estado: true, fechaInicio: true } },
    area: referencia,
    sector: referencia,
    categoria: referencia,
    responsableCarga: persona,
    responsable: persona,
    dataset: { select: { id: true, codigoDataset: true, nombre: true } },
    planesAccion: { where: planAbierto, select: { fechaVencimiento: true } },
    _count: { select: { historico: true } },
} satisfies Prisma.KpiSelect;

export type KpiSeleccionado = Prisma.KpiGetPayload<{ select: typeof SELECCION_KPI }>;

/** Lo que se guarda en la auditoría de un indicador (sin relaciones). */
export const CAMPOS_AUDITORIA_KPI = {
    id: true, codigoKpi: true, nombre: true, descripcion: true, okrId: true, areaId: true, sectorId: true, categoriaId: true,
    responsableCargaId: true, sentido: true, tipoValor: true, unidadMedida: true, valorObjetivo: true,
    valorMinimoAceptable: true, valorMaximoEsperado: true, frecuenciaMedicion: true, tipoRegistro: true,
    permiteCargaManual: true, datasetId: true, campoValor: true, funcionAgregacion: true, periodoCalculo: true, formulaCalculo: true,
    fuenteDatos: true, estado: true, esSgi: true, ultimoValor: true, estadoCumplimiento: true,
    responsableId: true, vigenciaDesde: true, vigenciaHasta: true, accionesPrevistas: true, recursos: true,
} satisfies Prisma.KpiSelect;

interface RegistroVigente {
    id: string;
    kpiId: string;
    periodo: string | null;
    fechaMedicion: Date;
    valorObtenido: number;
    createdAt: Date;
    usuarioRegistroNombre: string | null;
    origen: string;
}

/** Los registros vigentes más recientes de cada indicador (por período), en una sola consulta. */
async function registrosVigentes(kpiIds: string[], porKpi = 14, db: Db = prisma): Promise<Map<string, RegistroVigente[]>> {
    const mapa = new Map<string, RegistroVigente[]>();
    if (kpiIds.length === 0) return mapa;
    const filas = await db.$queryRaw<RegistroVigente[]>`
        SELECT "id", "kpiId", "periodo", "fechaMedicion", "valorObtenido", "createdAt", "usuarioRegistroNombre", "origen"
        FROM (
            SELECT h.*, row_number() OVER (
                PARTITION BY h."kpiId"
                ORDER BY coalesce(h."periodoInicio", h."fechaMedicion"::date) DESC, h."fechaMedicion" DESC, h."createdAt" DESC
            ) AS n
            FROM "KpiHistorico" h
            WHERE h."estado" = 'vigente' AND h."kpiId" IN (${Prisma.join(kpiIds)})
        ) x
        WHERE n <= ${porKpi}`;
    for (const f of filas) {
        const lista = mapa.get(f.kpiId) ?? [];
        lista.push(f);
        mapa.set(f.kpiId, lista);
    }
    return mapa;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const masTarde = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a > b ? a : b);

/** Del dataset de un automático: su programación (el indicador se actualiza después de cada ejecución) y su consulta. */
const SELECCION_DATASET_AUTOMATICO = {
    id: true,
    tipoEjecucion: true,
    programacionActiva: true,
    habilitado: true,
    estado: true,
    eliminadoEn: true,
    programacion: true,
    frecuencia: true,
    horaEjecucion: true,
    proximaEjecucion: true,
    modoConsulta: true,
    consultaSQL: true,
    definicionVisual: true,
} satisfies Prisma.DatasetSelect;

/** Arma las filas de indicadores (ver `KpiFila`). */
export async function filasDeKpis(kpis: KpiSeleccionado[], opciones: { hoy?: Date; db?: Db } = {}): Promise<KpiFila[]> {
    const hoy = opciones.hoy ?? new Date();
    const db = opciones.db ?? prisma;
    const datasetIds = Array.from(new Set(kpis.filter(k => esAutomatico(k) && k.datasetId).map(k => k.datasetId as string)));
    const [vigentes, datasets] = await Promise.all([
        registrosVigentes(kpis.map(k => k.id), 14, db),
        datasetIds.length === 0 ? Promise.resolve([]) : db.dataset.findMany({ where: { id: { in: datasetIds } }, select: SELECCION_DATASET_AUTOMATICO }),
    ]);
    // Programación y variables de período de cada dataset (una vez por dataset, no por indicador).
    const infoDataset = new Map(datasets.map(d => [d.id, { ...actualizacionDelDataset(d), usaPeriodo: datasetUsaPeriodo(d) }]));
    const hoyLocal = hoyEn(ZONA_KPI, hoy);
    return kpis.map(k => {
        const f = frecuenciaEfectiva(k.frecuenciaMedicion);
        // Del más reciente al más viejo, sin repetir período (un registro viejo sin período lo toma de su fecha).
        const vistos = new Set<string>();
        const registros = (vigentes.get(k.id) ?? [])
            .map(r => ({ ...r, clave: claveDeRegistro(f, r, ZONA_KPI) }))
            .filter(r => (vistos.has(r.clave) ? false : (vistos.add(r.clave), true)));
        const ultimo = registros[0] ?? null;
        const periodoUltimo = ultimo ? periodoDeClave(f, ultimo.clave) : null;
        const masReciente = registros.reduce<RegistroVigente | null>((m, r) => (!m || r.createdAt > m.createdAt ? r : m), null);
        const masViejo = registros[registros.length - 1];
        // Desde cuándo se mide: el alta, o antes si tiene registros anteriores (carga retroactiva); nunca antes del
        // inicio de la vigencia de su objetivo.
        const desdeKpi = masViejo && masViejo.fechaMedicion < k.fechaCreacion ? masViejo.fechaMedicion : k.fechaCreacion;
        const desde = k.okr?.fechaInicio && k.okr.fechaInicio > desdeKpi ? k.okr.fechaInicio : desdeKpi;
        const carga = estadoCarga({
            activo: k.estado === 'Activo' && (!k.okr || k.okr.estado === 'Activo'),
            tipoRegistro: k.tipoRegistro,
            frecuencia: f,
            registrados: registros.map(r => r.clave),
            ultimaActualizacion: masTarde(k.ultimaActualizacion, masReciente?.createdAt ?? null),
            desde,
            hoy,
            zona: ZONA_KPI,
        });
        const meta = k;
        const cumplimiento = ultimo ? calcularCumplimiento(ultimo.valorObtenido, meta) : null;
        return {
            id: k.id,
            codigoKpi: k.codigoKpi,
            nombre: k.nombre,
            descripcion: k.descripcion,
            estado: k.estado,
            esSgi: k.esSgi,
            okr: k.okr ? { id: k.okr.id, codigoOkr: k.okr.codigoOkr, nombre: k.okr.nombre, estado: k.okr.estado } : null,
            area: k.area,
            sector: k.sector,
            categoria: k.categoria,
            responsableCarga: k.responsableCarga,
            responsable: k.responsable,
            vigencia: estadoVigencia(dia(k.vigenciaDesde), dia(k.vigenciaHasta), hoyLocal),
            accionesPrevistas: k.accionesPrevistas,
            recursos: k.recursos,
            faltantesIso: faltantesIso({ esSgi: k.esSgi, accionesPrevistas: k.accionesPrevistas, recursos: k.recursos, responsableId: k.responsableId, vigenciaHasta: dia(k.vigenciaHasta) }),
            sentido: sentidoValido(k.sentido),
            tipoValor: tipoValorValido(k.tipoValor),
            unidadMedida: k.unidadMedida,
            valorObjetivo: k.valorObjetivo,
            valorMinimoAceptable: k.valorMinimoAceptable,
            valorMaximoEsperado: k.valorMaximoEsperado,
            frecuencia: f,
            tipoRegistro: k.tipoRegistro,
            automatico: esAutomatico(k),
            permiteCargaManual: k.permiteCargaManual,
            dataset: k.dataset,
            campoValor: k.campoValor,
            funcionAgregacion: k.funcionAgregacion,
            periodoCalculo: periodoCalculoValido(k.periodoCalculo),
            actualizacion: esAutomatico(k) ? {
                estado: k.estadoActualizacion === 'ok' || k.estadoActualizacion === 'error' ? k.estadoActualizacion : null,
                error: k.errorActualizacion,
                ultima: iso(k.ultimaActualizacion),
                intento: iso(k.ultimoIntento),
                ejecucionId: k.ultimaEjecucionId,
                periodo: periodoACalcular(f, k.periodoCalculo, hoy, ZONA_KPI),
                programado: infoDataset.get(k.datasetId ?? '')?.programado ?? false,
                programacion: infoDataset.get(k.datasetId ?? '')?.texto ?? 'Sin programación',
                proxima: infoDataset.get(k.datasetId ?? '')?.proxima ?? null,
                usaPeriodo: infoDataset.get(k.datasetId ?? '')?.usaPeriodo ?? false,
            } : null,
            formulaCalculo: k.formulaCalculo,
            fuenteDatos: k.fuenteDatos,
            ultimoValor: ultimo?.valorObtenido ?? null,
            estadoCumplimiento: cumplimiento?.estado ?? null,
            porcentaje: cumplimiento?.porcentaje ?? null,
            ultimoPeriodo: periodoUltimo,
            ultimoRegistro: masReciente ? { fecha: masReciente.createdAt.toISOString(), por: masReciente.usuarioRegistroNombre, origen: masReciente.origen } : null,
            tendencia: registros
                .slice(0, 12)
                .reverse()
                .map(r => {
                    const p = periodoDeClave(f, r.clave);
                    return { clave: r.clave, etiqueta: p ? etiquetaCorta(f, p) : r.clave, valor: r.valorObtenido };
                }),
            pendiente: carga.pendiente,
            faltantes: carga.faltantes,
            desactualizado: carga.desactualizado,
            registros: k._count.historico,
            planesAbiertos: k.planesAccion.length,
            planesVencidos: k.planesAccion.filter(p => p.fechaVencimiento && p.fechaVencimiento < hoy).length,
            fechaCreacion: k.fechaCreacion.toISOString(),
            eliminadoEn: iso(k.eliminadoEn),
        };
    });
}

/** Indicadores visibles (o los pedidos) como filas livianas. */
export async function listarKpis(opciones: { ids?: string[]; hoy?: Date } = {}): Promise<KpiFila[]> {
    const kpis = await prisma.kpi.findMany({
        where: opciones.ids ? { ...WHERE_KPI_VISIBLE, id: { in: opciones.ids } } : WHERE_KPI_VISIBLE,
        select: SELECCION_KPI,
        orderBy: { codigoKpi: 'asc' },
    });
    return filasDeKpis(kpis, { hoy: opciones.hoy });
}

/** Una fila, o null si no existe o está dado de baja. */
export async function filaKpi(id: string, hoy?: Date): Promise<KpiFila | null> {
    const [fila] = await listarKpis({ ids: [id], hoy });
    return fila ?? null;
}

const seleccionRegistro = {
    id: true,
    kpiId: true,
    periodo: true,
    fechaMedicion: true,
    valorObtenido: true,
    comentario: true,
    origen: true,
    estado: true,
    usuarioRegistroNombre: true,
    createdAt: true,
    ejecucionId: true,
    reemplazadoPor: { select: { id: true, valorObtenido: true, usuarioRegistroNombre: true, createdAt: true } },
} satisfies Prisma.KpiHistoricoSelect;

type RegistroSeleccionado = Prisma.KpiHistoricoGetPayload<{ select: typeof seleccionRegistro }>;

function filaRegistro(r: RegistroSeleccionado, kpi: { frecuenciaMedicion: string | null; sentido: string; valorObjetivo: number; valorMinimoAceptable: number | null; valorMaximoEsperado: number | null }): RegistroFila {
    const f = frecuenciaEfectiva(kpi.frecuenciaMedicion);
    const clave = claveDeRegistro(f, r, ZONA_KPI);
    const p = periodoDeClave(f, clave);
    return {
        id: r.id,
        kpiId: r.kpiId,
        periodo: clave,
        etiquetaPeriodo: p?.etiqueta ?? clave,
        valor: r.valorObtenido,
        estadoCumplimiento: calcularCumplimiento(r.valorObtenido, kpi).estado,
        comentario: r.comentario,
        origen: r.origen,
        estado: r.estado === 'reemplazado' ? 'reemplazado' : 'vigente',
        usuario: r.usuarioRegistroNombre,
        fecha: r.createdAt.toISOString(),
        reemplazadoPor: r.reemplazadoPor
            ? { id: r.reemplazadoPor.id, valor: r.reemplazadoPor.valorObtenido, usuario: r.reemplazadoPor.usuarioRegistroNombre, fecha: r.reemplazadoPor.createdAt.toISOString() }
            : null,
        ejecucionId: r.ejecucionId,
    };
}

/** Detalle de un indicador: su fila, todos sus registros (con los reemplazados) y sus planes de acción. */
export async function detalleKpi(id: string) {
    const fila = await filaKpi(id);
    if (!fila) return null;
    const [kpi, registros, planes] = await Promise.all([
        prisma.kpi.findUniqueOrThrow({ where: { id }, select: { frecuenciaMedicion: true, sentido: true, valorObjetivo: true, valorMinimoAceptable: true, valorMaximoEsperado: true } }),
        prisma.kpiHistorico.findMany({
            where: { kpiId: id },
            select: seleccionRegistro,
            orderBy: [{ periodoInicio: { sort: 'desc', nulls: 'last' } }, { fechaMedicion: 'desc' }, { createdAt: 'desc' }],
            take: 500,
        }),
        prisma.tarea.findMany({ where: { kpiId: id }, include: INCLUIR_RESPONSABLE, orderBy: { createdAt: 'desc' } }),
    ]);
    return { kpi: fila, registros: registros.map(r => filaRegistro(r, kpi)), planes: planes.map(comoPlanKpi) };
}

/** Registros de todos los indicadores visibles (o de uno), los más recientes primero. */
export async function listarRegistros(opciones: { kpiId?: string | null; incluirReemplazados?: boolean; limite?: number }) {
    const registros = await prisma.kpiHistorico.findMany({
        where: {
            kpi: WHERE_KPI_VISIBLE,
            ...(opciones.kpiId ? { kpiId: opciones.kpiId } : {}),
            ...(opciones.incluirReemplazados ? {} : { estado: 'vigente' }),
        },
        select: {
            ...seleccionRegistro,
            kpi: {
                select: {
                    id: true, codigoKpi: true, nombre: true, frecuenciaMedicion: true, sentido: true, valorObjetivo: true,
                    valorMinimoAceptable: true, valorMaximoEsperado: true, tipoValor: true, unidadMedida: true,
                    okr: { select: { codigoOkr: true } }, area: referencia,
                },
            },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Math.max(opciones.limite ?? 1000, 1), 2000),
    });
    return registros.map(r => ({
        ...filaRegistro(r, r.kpi),
        kpi: { id: r.kpi.id, codigoKpi: r.kpi.codigoKpi, nombre: r.kpi.nombre, tipoValor: r.kpi.tipoValor, unidadMedida: r.kpi.unidadMedida, okr: r.kpi.okr?.codigoOkr ?? null, area: r.kpi.area?.nombre ?? null },
    }));
}

// ── Registrar un valor ─────────────────────────────────────────────────

export interface DatosRegistro {
    periodo: string;
    valor: number;
    observaciones?: string | null;
    /** El registro vigente que se quiere reemplazar (el que vio quien carga). */
    reemplazaId?: string | null;
    /** Crear un plan de acción con el registro (cuando no cumple). */
    plan?: { descripcion: string; responsableId?: string | null; fechaCompromiso?: string | null } | null;
}

export interface UsuarioRegistro {
    /** null: una actualización automática (programada). */
    userId: string | null;
    nombre: string | null;
}

/** La fecha que se guarda en `fechaMedicion`: ahora si el período está en curso; si ya terminó, su último día. */
function fechaDelPeriodo(f: Frecuencia, p: Periodo, ahora: Date): Date {
    if (periodoActual(f, ahora, ZONA_KPI).clave === p.clave) return ahora;
    const [anio, mes, dia] = p.fin.split('-').map(Number);
    return instanteLocal({ anio, mes, dia }, '12:00', ZONA_KPI);
}

/** Lo que se lee del indicador para validar y guardar un registro. */
export const SELECCION_REGISTRO = {
    id: true, codigoKpi: true, nombre: true, estado: true, tipoRegistro: true, permiteCargaManual: true, tipoValor: true,
    unidadMedida: true, frecuenciaMedicion: true, okrId: true, dataset: { select: { codigoDataset: true } },
    sentido: true, valorObjetivo: true, valorMinimoAceptable: true, valorMaximoEsperado: true,
} satisfies Prisma.KpiSelect;

export type KpiParaRegistrar = Prisma.KpiGetPayload<{ select: typeof SELECCION_REGISTRO }>;

/**
 * Las reglas de un registro (las mismas para uno solo y para la carga en lote): indicador activo, carga manual
 * permitida, período válido y no futuro, valor válido para su tipo y observación si no cumple. Lanza `ErrorBaja`.
 */
export function validarRegistro(kpi: KpiParaRegistrar, datos: Pick<DatosRegistro, 'periodo' | 'valor' | 'observaciones'>, origen: 'manual' | 'automatico', ahora: Date) {
    if (kpi.estado !== 'Activo') throw new ErrorBaja(`${kpi.codigoKpi} está inactivo: activalo para registrar valores.`, 409);
    const observaciones = (datos.observaciones ?? '').trim() || null;
    if (origen === 'manual' && esAutomatico(kpi)) {
        if (!kpi.permiteCargaManual) {
            throw new ErrorBaja(
                `${kpi.codigoKpi} se actualiza desde ${kpi.dataset ? `el dataset ${kpi.dataset.codigoDataset}` : 'un dataset'}. Para cargarlo a mano, activá «Permitir carga manual» en el indicador.`,
                409
            );
        }
        if (!observaciones || observaciones.length < MINIMO_OBSERVACION) throw new ErrorBaja('Un indicador automático cargado a mano necesita una observación (por qué).', 400, { campo: 'observaciones' });
    }
    const frecuencia = frecuenciaEfectiva(kpi.frecuenciaMedicion);
    const periodo = periodoDeClave(frecuencia, datos.periodo);
    if (!periodo) throw new ErrorBaja('El período no es válido para la frecuencia del indicador.', 400, { campo: 'periodo' });
    if (esPeriodoFuturo(frecuencia, periodo, ahora, ZONA_KPI)) throw new ErrorBaja(`${periodo.etiqueta} todavía no empezó.`, 400, { campo: 'periodo' });
    const errorValor = errorDeValor(datos.valor, kpi.tipoValor);
    if (errorValor) throw new ErrorBaja(errorValor, 400, { campo: 'valor' });
    const valor = redondearValor(datos.valor);
    const cumplimiento = calcularCumplimiento(valor, kpi);
    if (origen === 'manual' && cumplimiento.estado === 'No Cumple' && (!observaciones || observaciones.length < MINIMO_OBSERVACION)) {
        throw new ErrorBaja('El valor no cumple el objetivo: contá brevemente por qué en Observaciones.', 400, { campo: 'observaciones' });
    }
    return { frecuencia, periodo, valor, observaciones, cumplimiento };
}

/** Los datos del registro nuevo (`fechaMedicion` según el período). */
export function datosDeRegistroNuevo(
    kpiId: string,
    v: ReturnType<typeof validarRegistro>,
    usuario: UsuarioRegistro,
    opciones: { origen: 'manual' | 'automatico'; ejecucionId?: string | null; ahora: Date }
) {
    return {
        kpiId,
        periodo: v.periodo.clave,
        periodoInicio: new Date(`${v.periodo.inicio}T00:00:00Z`),
        periodoFin: new Date(`${v.periodo.fin}T00:00:00Z`),
        fechaMedicion: fechaDelPeriodo(v.frecuencia, v.periodo, opciones.ahora),
        valorObtenido: v.valor,
        comentario: v.observaciones,
        origen: opciones.origen,
        estado: 'vigente',
        ejecucionId: opciones.ejecucionId ?? null,
        usuarioRegistroId: usuario.userId,
        usuarioRegistroNombre: usuario.nombre,
    } satisfies Prisma.KpiHistoricoUncheckedCreateInput;
}

/**
 * Guarda el valor de un período como registro vigente. Si el período ya tenía uno, se reemplaza solo si quien
 * carga lo vio (`reemplazaId`): el anterior queda "reemplazado" por el nuevo. El índice único parcial frena dos
 * cargas simultáneas del mismo período (la segunda recibe un 409 con el valor que quedó).
 */
export async function registrarValor(kpiId: string, datos: DatosRegistro, usuario: UsuarioRegistro, opciones: { origen?: 'manual' | 'automatico'; ejecucionId?: string | null; ahora?: Date } = {}) {
    const ahora = opciones.ahora ?? new Date();
    const origen = opciones.origen ?? 'manual';
    try {
        return await prisma.$transaction(async tx => {
            const kpi = await tx.kpi.findFirst({ where: { id: kpiId, ...WHERE_KPI_VISIBLE }, select: SELECCION_REGISTRO });
            if (!kpi) throw new ErrorBaja('Indicador no encontrado', 404);
            const v = validarRegistro(kpi, datos, origen, ahora);
            const { periodo, observaciones, cumplimiento } = v;

            const anterior = await tx.kpiHistorico.findFirst({
                where: { kpiId, periodo: periodo.clave, estado: 'vigente' },
                select: { id: true, valorObtenido: true, usuarioRegistroNombre: true, createdAt: true },
            });
            if (anterior && origen === 'manual' && datos.reemplazaId !== anterior.id) {
                throw new ErrorBaja(
                    `${periodo.etiqueta} ya tiene un valor: ${formatearValor(anterior.valorObtenido, kpi)}${anterior.usuarioRegistroNombre ? `, registrado por ${anterior.usuarioRegistroNombre}` : ''}. Revisalo y confirmá si querés reemplazarlo.`,
                    409,
                    { conflicto: { id: anterior.id, valor: anterior.valorObtenido, usuario: anterior.usuarioRegistroNombre, fecha: anterior.createdAt.toISOString() } }
                );
            }
            if (anterior) {
                // Condicional: si otra carga lo reemplazó recién, no se pisa.
                const r = await tx.kpiHistorico.updateMany({ where: { id: anterior.id, estado: 'vigente' }, data: { estado: 'reemplazado' } });
                if (r.count !== 1) throw new ErrorBaja(`Otra persona registró ${periodo.etiqueta} recién. Volvé a abrir el indicador para ver el valor.`, 409);
            }
            const registro = await tx.kpiHistorico.create({
                data: datosDeRegistroNuevo(kpiId, v, usuario, { origen, ejecucionId: opciones.ejecucionId, ahora }),
            });
            if (anterior) await tx.kpiHistorico.update({ where: { id: anterior.id }, data: { reemplazadoPorId: registro.id } });

            let plan: ReturnType<typeof comoPlanKpi> | null = null;
            if (datos.plan?.descripcion?.trim()) {
                const descripcion = datos.plan.descripcion.trim();
                const t = await tx.tarea.create({
                    data: {
                        titulo: descripcion.split('\n')[0].slice(0, 140),
                        descripcion,
                        origenTipo: 'kpi',
                        kpiId,
                        causa: observaciones,
                        fechaVencimiento: datos.plan.fechaCompromiso ? new Date(datos.plan.fechaCompromiso) : null,
                        estado: 'pendiente',
                        creadorId: usuario.userId,
                        creadorNombre: usuario.nombre,
                    },
                });
                await asignarResponsable(tx, t.id, datos.plan.responsableId || null);
                plan = comoPlanKpi(await tx.tarea.findUniqueOrThrow({ where: { id: t.id }, include: INCLUIR_RESPONSABLE }));
            }

            await recalcularKpi(kpiId, tx);
            return { registro, anterior, periodo, plan, cumplimiento, kpi: { codigoKpi: kpi.codigoKpi, okrId: kpi.okrId } };
        });
    } catch (e: any) {
        // Dos cargas simultáneas del mismo período: el índice único parcial rechaza la segunda.
        if (e?.code === 'P2002') throw new ErrorBaja('Otra persona registró este período recién. Volvé a abrir el indicador para ver el valor.', 409);
        throw e;
    }
}
