import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { esDiaHabil } from '@/lib/feriados';
import { cargarFeriados } from '@/lib/feriadosServidor';
import { borrarObjeto, storageConfigurado } from '@/lib/objectStorage';
import { ErrorLegajo, subirArchivo } from '@/lib/legajo';
import {
    type AnalisisDesempeno,
    type Gravedad,
    type MetricasDesempeno,
    type ParametrosInforme,
    type RegistroDesempeno,
    type TipoRegistro,
    type Visibilidad,
    visibleParaLaPersona,
} from '@/lib/desempenoTipos';

/**
 * Desempeño del personal (solo servidor): historial de informes, llamados de atención y notas de RRHH, y los datos
 * del período que alimentan el informe asistido por IA. Documentación: docs/rrhh/DESEMPENO.md.
 */

export { ErrorLegajo as ErrorDesempeno };

/** La tabla todavía no existe en la base (falta prisma/sql/20261214_desempeno). */
export function esTablaDesempenoFaltante(e: unknown): boolean {
    return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2021';
}

// ── Historial ───────────────────────────────────────────────────────────────────────────────────────

type Fila = Prisma.RegistroDesempenoGetPayload<object>;

function comoRegistro(r: Fila): RegistroDesempeno {
    return {
        id: r.id,
        tipo: r.tipo as TipoRegistro,
        titulo: r.titulo,
        fecha: r.fecha,
        visibilidad: (r.tipo === 'llamado_atencion' ? 'compartido' : r.visibilidad) as Visibilidad,
        contenido: r.contenido,
        gravedad: (r.gravedad as Gravedad | null) ?? null,
        periodoDesde: r.periodoDesde,
        periodoHasta: r.periodoHasta,
        calificacion: r.calificacion,
        criterios: Array.isArray(r.criterios) ? (r.criterios as { id: string; puntaje: number }[]) : [],
        metricas: (r.metricas as unknown as MetricasDesempeno | null) ?? null,
        analisis: (r.analisis as unknown as AnalisisDesempeno | null) ?? null,
        analizadoConIa: r.analizadoConIa,
        informeAnteriorId: r.informeAnteriorId,
        archivoNombre: r.archivoNombre,
        archivoTipo: r.archivoTipo,
        tieneArchivo: !!r.archivoKey,
        conocidoAt: r.conocidoAt?.toISOString() ?? null,
        creadoPorNombre: r.creadoPorNombre,
        actualizadoPorNombre: r.actualizadoPorNombre,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
    };
}

/** Historial de la persona. `propia`: solo lo que la persona puede ver (llamados de atención y lo compartido). */
export async function listarRegistros(operatorId: string, propia: boolean): Promise<RegistroDesempeno[]> {
    const filas = await prisma.registroDesempeno.findMany({
        where: { operatorId, ...(propia ? { OR: [{ tipo: 'llamado_atencion' }, { visibilidad: 'compartido' }] } : {}) },
        orderBy: [{ fecha: 'desc' }, { createdAt: 'desc' }],
        take: 500,
    });
    return filas.map(comoRegistro);
}

export async function obtenerRegistro(id: string) {
    return prisma.registroDesempeno.findUnique({ where: { id } });
}

export interface DatosRegistro {
    tipo: TipoRegistro;
    titulo: string;
    fecha: string;
    visibilidad?: Visibilidad;
    contenido?: string | null;
    gravedad?: Gravedad | null;
    // Informe
    periodoDesde?: string | null;
    periodoHasta?: string | null;
    calificacion?: number | null;
    criterios?: { id: string; puntaje: number }[] | null;
    metricas?: MetricasDesempeno | null;
    analisis?: AnalisisDesempeno | null;
    analizadoConIa?: boolean;
    informeAnteriorId?: string | null;
}

const json = (v: unknown) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

function datosFila(d: Partial<DatosRegistro>, tipo: TipoRegistro): Prisma.RegistroDesempenoUncheckedUpdateInput {
    const out: Prisma.RegistroDesempenoUncheckedUpdateInput = {};
    if (d.titulo !== undefined) out.titulo = d.titulo.trim();
    if (d.fecha !== undefined) out.fecha = d.fecha;
    // Los llamados de atención siempre los ve la persona
    if (tipo === 'llamado_atencion') out.visibilidad = 'compartido';
    else if (d.visibilidad !== undefined) out.visibilidad = d.visibilidad;
    if (d.contenido !== undefined) out.contenido = d.contenido?.trim() || null;
    if (d.gravedad !== undefined) out.gravedad = tipo === 'llamado_atencion' ? d.gravedad : null;
    if (tipo === 'informe') {
        if (d.periodoDesde !== undefined) out.periodoDesde = d.periodoDesde;
        if (d.periodoHasta !== undefined) out.periodoHasta = d.periodoHasta;
        if (d.calificacion !== undefined) out.calificacion = d.calificacion;
        if (d.criterios !== undefined) out.criterios = json(d.criterios);
        if (d.metricas !== undefined) out.metricas = json(d.metricas);
        if (d.analisis !== undefined) out.analisis = json(d.analisis);
        if (d.analizadoConIa !== undefined) out.analizadoConIa = d.analizadoConIa;
        if (d.informeAnteriorId !== undefined) out.informeAnteriorId = d.informeAnteriorId;
    }
    return out;
}

export async function crearRegistro(operatorId: string, d: DatosRegistro, archivo: File | null, usuario: { id: string; nombre: string }) {
    const persona = await prisma.operator.findUnique({ where: { id: operatorId }, select: { id: true } });
    if (!persona) throw new ErrorLegajo('La persona no existe', 404);
    if (archivo && !storageConfigurado()) throw new ErrorLegajo('El almacenamiento de archivos no está configurado; guardá el registro sin el escaneo');
    const adjunto: { archivoKey?: string; archivoNombre?: string; archivoTipo?: string } = archivo ? await subirArchivo(archivo, 'rrhh/desempeno') : {};
    try {
        const fila = await prisma.registroDesempeno.create({
            data: {
                ...(datosFila(d, d.tipo) as Prisma.RegistroDesempenoUncheckedCreateInput),
                operatorId,
                tipo: d.tipo,
                titulo: d.titulo.trim(),
                fecha: d.fecha,
                ...adjunto,
                creadoPorId: usuario.id,
                creadoPorNombre: usuario.nombre,
            },
        });
        return comoRegistro(fila);
    } catch (e) {
        if (adjunto.archivoKey) await borrarObjeto(adjunto.archivoKey).catch(() => {});
        throw e;
    }
}

/** Edita un registro. El tipo no cambia. Con archivo nuevo reemplaza el anterior; con `quitarArchivo` lo borra. */
export async function editarRegistro(id: string, d: Partial<DatosRegistro>, archivo: File | null, quitarArchivo: boolean, usuario: string) {
    const actual = await prisma.registroDesempeno.findUnique({ where: { id }, select: { archivoKey: true, tipo: true, operatorId: true } });
    if (!actual) throw new ErrorLegajo('El registro no existe', 404);
    const adjunto = archivo ? await subirArchivo(archivo, 'rrhh/desempeno') : quitarArchivo ? { archivoKey: null, archivoNombre: null, archivoTipo: null } : {};
    const fila = await prisma.registroDesempeno.update({
        where: { id },
        data: { ...datosFila(d, actual.tipo as TipoRegistro), ...adjunto, actualizadoPorNombre: usuario },
    });
    if ((archivo || quitarArchivo) && actual.archivoKey) await borrarObjeto(actual.archivoKey).catch(() => {});
    return { registro: comoRegistro(fila), operatorId: actual.operatorId };
}

export async function borrarRegistro(id: string) {
    const actual = await prisma.registroDesempeno.findUnique({ where: { id }, select: { archivoKey: true, operatorId: true, tipo: true, titulo: true } });
    if (!actual) throw new ErrorLegajo('El registro no existe', 404);
    await prisma.registroDesempeno.delete({ where: { id } });
    if (actual.archivoKey) await borrarObjeto(actual.archivoKey).catch(() => {});
    return actual;
}

/** La persona deja constancia de que leyó un registro que puede ver (por ejemplo, un llamado de atención). */
export async function tomarConocimiento(id: string, operatorId: string) {
    const r = await prisma.registroDesempeno.findUnique({ where: { id }, select: { operatorId: true, tipo: true, visibilidad: true, conocidoAt: true } });
    if (!r || r.operatorId !== operatorId || !visibleParaLaPersona(r)) throw new ErrorLegajo('El registro no existe', 404);
    if (r.conocidoAt) return r.conocidoAt;
    const fila = await prisma.registroDesempeno.update({ where: { id }, data: { conocidoAt: new Date() }, select: { conocidoAt: true } });
    return fila.conocidoAt;
}

/** Avisa a la persona que tiene algo nuevo en su ficha (llamado de atención o registro compartido). */
export async function avisarALaPersona(operatorId: string, r: RegistroDesempeno) {
    if (!visibleParaLaPersona(r)) return;
    const titulo = r.tipo === 'llamado_atencion' ? 'Tenés un llamado de atención' : r.tipo === 'informe' ? 'Tenés un informe de desempeño nuevo' : 'RRHH compartió una nota con vos';
    await prisma.activity
        .create({
            data: {
                type: 'DESEMPENO_REGISTRO',
                priority: r.tipo === 'llamado_atencion' ? 'HIGH' : 'NORMAL',
                category: 'Recursos Humanos',
                title: titulo,
                message: `${r.titulo}. Lo encontrás en Mi ficha → Desempeño.`,
                entityType: 'desempeno',
                entityId: r.id,
                metadata: { url: '/personas/yo?tab=desempeno' },
                recipients: { create: [{ operatorId }] },
            },
        })
        .catch((e) => console.error('[DESEMPENO] no se pudo avisar a la persona', e));
}

// ── Datos del período ───────────────────────────────────────────────────────────────────────────────

const r1 = (n: number) => Math.round(n * 10) / 10;
const minutos = (hhmm: string | null | undefined) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const inicioDia = (iso: string) => new Date(`${iso}T00:00:00-03:00`);
const finDia = (iso: string) => new Date(`${iso}T23:59:59.999-03:00`);
const dia = (d: Date) => d.toISOString().slice(0, 10);
const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function diasEntre(desde: string, hasta: string) {
    const out: { iso: string; semana: number }[] = [];
    const d = new Date(`${desde}T12:00:00Z`);
    const fin = new Date(`${hasta}T12:00:00Z`);
    while (d <= fin) {
        out.push({ iso: d.toISOString().slice(0, 10), semana: d.getUTCDay() });
        d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
}

const seguro = async <T,>(p: Promise<T>, defecto: T): Promise<T> => {
    try {
        return await p;
    } catch (e) {
        console.error('[DESEMPENO] no se pudo leer una fuente de datos', e);
        return defecto;
    }
};

/**
 * Junta los datos de la persona en el período: horas, faltas, carpetas médicas y otras causas, llegadas tarde
 * (las marcadas en el control horario y, para el resto de los días, una estimación contra la hora de entrada de
 * referencia con el ingreso validado del control horario, si no la fichada GPS, si no el registro de horas), proyectos, tareas,
 * formación, vacaciones, viajes, sugerencias y llamados de atención. Cada fuente que falla queda en cero.
 */
export async function recopilarMetricas(operatorId: string, p: ParametrosInforme): Promise<MetricasDesempeno> {
    await cargarFeriados();
    const { desde, hasta } = p;
    const rango = { gte: inicioDia(desde), lte: finDia(hasta) };

    const [entradas, fichadas, ajustes, marcadas, vacaciones, tareas, capacitaciones, competencias, viajes, sugerencias, llamados] = await Promise.all([
        seguro(
            prisma.timeEntry.findMany({
                where: { operatorId, fecha: { gte: desde, lte: hasta } },
                select: { fecha: true, horaIngreso: true, horasTrabajadas: true, isExtra: true, causaRegistro: true, project: { select: { nombre: true, codigoProyecto: true } } },
                take: 10_000,
            }),
            []
        ),
        seguro(prisma.fichada.findMany({ where: { operatorId, fecha: { gte: desde, lte: hasta } }, select: { fecha: true, horaIngreso: true, isSuspicious: true }, take: 10_000 }), []),
        seguro(prisma.controlHorarioAjuste.findMany({ where: { operatorId, fecha: { gte: desde, lte: hasta } }, select: { fecha: true, horaIngreso: true } }), []),
        seguro(prisma.llegadaTarde.findMany({ where: { operatorId, fecha: { gte: desde, lte: hasta } }, select: { fecha: true, horaLlegada: true, minutos: true } }), []),
        seguro(prisma.vacacionPeriodo.findMany({ where: { operatorId, desde: { lte: hasta }, hasta: { gte: desde } }, select: { desde: true, hasta: true } }), []),
        seguro(
            prisma.tarea.findMany({
                where: {
                    involucrados: { some: { operatorId, rol: { in: ['responsable', 'colaborador'] } } },
                    estado: { not: 'cancelada' },
                    OR: [{ fechaVencimiento: rango }, { fechaCompletada: rango }],
                },
                select: { estado: true, fechaVencimiento: true, fechaCompletada: true },
                take: 2000,
            }),
            []
        ),
        seguro(prisma.technicianTraining.findMany({ where: { operatorId, OR: [{ fechaFin: rango }, { estado: { in: ['pendiente', 'en_progreso'] } }] }, select: { estado: true, puntaje: true, fechaFin: true }, take: 500 }), []),
        seguro(prisma.technicianCompetency.findMany({ where: { operatorId, estado: { not: 'inactiva' } }, select: { estado: true, vencimiento: true }, take: 500 }), []),
        seguro(
            prisma.viaje.count({
                where: {
                    estado: { not: 'cancelado' },
                    fechaInicio: { lte: finDia(hasta) },
                    fechaFin: { gte: inicioDia(desde) },
                    OR: [{ responsableId: operatorId }, { participantes: { some: { operatorId } } }],
                },
            }),
            0
        ),
        seguro(prisma.sugerencia.count({ where: { usuario_id: operatorId, fecha_creacion: rango } }), 0),
        seguro(prisma.registroDesempeno.findMany({ where: { operatorId, tipo: 'llamado_atencion', fecha: { gte: desde, lte: hasta } }, select: { titulo: true, gravedad: true }, orderBy: { fecha: 'asc' } }), []),
    ]);

    // Vacaciones y días hábiles
    const enVacaciones = new Set<string>();
    for (const v of vacaciones) for (const d of diasEntre(v.desde < desde ? desde : v.desde, v.hasta > hasta ? hasta : v.hasta)) enVacaciones.add(d.iso);
    let diasHabiles = 0;
    for (const d of diasEntre(desde, hasta)) if (esDiaHabil(d.iso) && !enVacaciones.has(d.iso)) diasHabiles++;

    // Horas, proyectos y ausencias
    let total = 0;
    let extra = 0;
    const diasTrabajados = new Set<string>();
    const porMes = new Map<string, number>();
    const proyectos = new Map<string, { nombre: string; codigo: string | null; horas: number; dias: Set<string> }>();
    const faltas = new Set<string>();
    const carpetas = new Set<string>();
    const otras = new Map<string, Set<string>>();
    const ingresoRegistro = new Map<string, number>();
    for (const e of entradas) {
        if (e.causaRegistro) {
            const c = normalizar(e.causaRegistro);
            if (c.includes('medic') || c.includes('carpeta')) carpetas.add(e.fecha);
            else if (c.includes('falta') || c.includes('ausen')) faltas.add(e.fecha);
            else {
                if (!otras.has(e.causaRegistro)) otras.set(e.causaRegistro, new Set());
                otras.get(e.causaRegistro)!.add(e.fecha);
            }
            continue;
        }
        const h = e.horasTrabajadas || 0;
        total += h;
        if (e.isExtra) extra += h;
        if (h > 0) diasTrabajados.add(e.fecha);
        porMes.set(e.fecha.slice(0, 7), (porMes.get(e.fecha.slice(0, 7)) || 0) + h);
        const nombre = e.project?.nombre ?? 'Sin proyecto (base / empresa)';
        const pr = proyectos.get(nombre) ?? { nombre, codigo: e.project?.codigoProyecto ?? null, horas: 0, dias: new Set<string>() };
        pr.horas += h;
        pr.dias.add(e.fecha);
        proyectos.set(nombre, pr);
        const m = minutos(e.horaIngreso);
        if (m !== null && (!ingresoRegistro.has(e.fecha) || m < ingresoRegistro.get(e.fecha)!)) ingresoRegistro.set(e.fecha, m);
    }

    // Puntualidad: ajuste validado > primera fichada GPS > primer registro de horas
    const ingresoGps = new Map<string, number>();
    for (const f of fichadas) {
        const m = minutos(f.horaIngreso);
        if (m !== null && (!ingresoGps.has(f.fecha) || m < ingresoGps.get(f.fecha)!)) ingresoGps.set(f.fecha, m);
    }
    const ingresoAjuste = new Map(ajustes.map((a) => [a.fecha, minutos(a.horaIngreso)] as const).filter((x): x is [string, number] => x[1] !== null));
    const fechasIngreso = new Set([
        ...Array.from(ingresoAjuste.keys()),
        ...Array.from(ingresoGps.keys()),
        ...Array.from(ingresoRegistro.keys()),
        ...marcadas.map((l) => l.fecha),
    ]);
    const limite = (minutos(p.horaEntrada) ?? 8 * 60) + p.toleranciaMin;
    const entrada = minutos(p.horaEntrada) ?? 8 * 60;
    // Las marcadas por quien revisó el control horario valen tal cual; el resto de los días se estima
    const tarde: MetricasDesempeno['puntualidad']['fechas'] = marcadas.map((l) => ({ fecha: l.fecha, ingreso: l.horaLlegada, minutos: l.minutos, origen: 'marcada' as const }));
    const fechasMarcadas = new Set(marcadas.map((l) => l.fecha));
    for (const f of Array.from(fechasIngreso)) {
        if (fechasMarcadas.has(f)) continue;
        const m = ingresoAjuste.get(f) ?? ingresoGps.get(f) ?? ingresoRegistro.get(f);
        if (m !== undefined && m > limite) tarde.push({ fecha: f, ingreso: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, minutos: m - entrada, origen: 'estimada' });
    }
    tarde.sort((a, b) => a.fecha.localeCompare(b.fecha));

    // Tareas
    const hoy = dia(new Date());
    const enRango = (d: Date | null) => !!d && d >= rango.gte && d <= rango.lte;
    const completadas = tareas.filter((t) => t.estado === 'completada' && enRango(t.fechaCompletada));
    const tareasM = {
        asignadas: tareas.filter((t) => enRango(t.fechaVencimiento)).length,
        completadas: completadas.length,
        aTiempo: completadas.filter((t) => !t.fechaVencimiento || (t.fechaCompletada && dia(t.fechaCompletada) <= dia(t.fechaVencimiento))).length,
        vencidasSinCompletar: tareas.filter((t) => t.estado !== 'completada' && enRango(t.fechaVencimiento) && dia(t.fechaVencimiento!) < hoy).length,
    };

    // Formación
    const capsPeriodo = capacitaciones.filter((c) => enRango(c.fechaFin));
    const puntajes = capsPeriodo.map((c) => c.puntaje).filter((n): n is number => typeof n === 'number');
    const formacion = {
        capacitacionesAprobadas: capsPeriodo.filter((c) => c.estado === 'aprobado').length,
        capacitacionesReprobadas: capsPeriodo.filter((c) => c.estado === 'reprobado').length,
        capacitacionesPendientes: capacitaciones.filter((c) => c.estado === 'pendiente' || c.estado === 'en_progreso').length,
        puntajePromedio: puntajes.length ? r1(puntajes.reduce((a, b) => a + b, 0) / puntajes.length) : null,
        competenciasVigentes: competencias.filter((c) => c.estado === 'vigente' && (!c.vencimiento || dia(c.vencimiento) >= hasta)).length,
        competenciasVencidas: competencias.filter((c) => c.estado === 'vencida' || (c.vencimiento && dia(c.vencimiento) < hasta)).length,
    };

    return {
        parametros: p,
        diasHabiles,
        horas: {
            total: r1(total),
            extra: r1(extra),
            diasTrabajados: diasTrabajados.size,
            promedioPorDia: diasTrabajados.size ? r1(total / diasTrabajados.size) : 0,
            porMes: Array.from(porMes, ([mes, horas]) => ({ mes, horas: r1(horas) })).sort((a, b) => a.mes.localeCompare(b.mes)),
        },
        ausencias: {
            faltas: faltas.size,
            carpetasMedicas: carpetas.size,
            otras: Array.from(otras, ([causa, dias]) => ({ causa, dias: dias.size })).sort((a, b) => b.dias - a.dias),
            fechasFaltas: Array.from(faltas).sort(),
            fechasCarpetas: Array.from(carpetas).sort(),
        },
        puntualidad: {
            diasConIngreso: fechasIngreso.size,
            llegadasTarde: tarde.length,
            marcadas: marcadas.length,
            minutosPromedioTarde: tarde.length ? Math.round(tarde.reduce((a, t) => a + t.minutos, 0) / tarde.length) : 0,
            fechas: tarde.slice(-40),
        },
        proyectos: Array.from(proyectos.values())
            .map((x) => ({ nombre: x.nombre, codigo: x.codigo, horas: r1(x.horas), dias: x.dias.size }))
            .sort((a, b) => b.horas - a.horas),
        tareas: tareasM,
        formacion,
        vacaciones: { dias: enVacaciones.size },
        viajes,
        sugerencias,
        llamadosAtencion: { total: llamados.length, graves: llamados.filter((l) => l.gravedad === 'grave').length, titulos: llamados.map((l) => l.titulo).slice(0, 10) },
        fichadasObservadas: fichadas.filter((f) => f.isSuspicious).length,
    };
}

/** Último informe anterior al período (para comparar), sin contar el que se está editando. */
export async function informeAnterior(operatorId: string, hasta: string, excluirId?: string | null) {
    const fila = await prisma.registroDesempeno.findFirst({
        where: { operatorId, tipo: 'informe', periodoHasta: { lt: hasta }, ...(excluirId ? { id: { not: excluirId } } : {}) },
        orderBy: [{ periodoHasta: 'desc' }, { createdAt: 'desc' }],
    });
    return fila ? comoRegistro(fila) : null;
}

/** Puesto y antigüedad de la persona, para darle contexto a la IA (sin datos personales). */
export async function contextoPersona(operatorId: string) {
    const p = await prisma.operator.findUnique({
        where: { id: operatorId },
        select: { nombreCompleto: true, posicion: true, role: true, legajo: { select: { fechaIngreso: true } }, manoObraCategoria: { select: { nombre: true } } },
    });
    if (!p) throw new ErrorLegajo('La persona no existe', 404);
    return { nombre: p.nombreCompleto, puesto: p.posicion, categoria: p.manoObraCategoria?.nombre ?? null, fechaIngreso: p.legajo?.fechaIngreso ? dia(p.legajo.fechaIngreso) : null };
}
