/**
 * Mano de obra de uno o varios proyectos: quién trabajó, cuánto se cobra y cuánto costó.
 *
 * Venta: si el proyecto nació de un presupuesto aceptado, lo cotizado (copia congelada, neto). Si no, lo que cobran sus
 * órdenes de trabajo más las horas que no están en ninguna × valor hora, con la regla de lib/manoObra/tarifa.ts,
 * empezando por los valores propios del proyecto.
 * Costo: lib/manoObra/costo.ts, con lo que regía cada día. Quien llama decide si lo puede mostrar.
 */
import { prisma } from '@/lib/prisma';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { ErrorNegocio, esTablaFaltante, type UsuarioSesion } from '@/lib/presupuestosServicio/sesion';
import type { DatosSnapshot } from '@/lib/presupuestosServicio/servicio';
import { logAudit } from '@/lib/audit';
import { cargarTablasCostos } from '@/lib/manoObra/costoServer';
import { FACTOR_EXTRA_VENTA, factorExtraEn, margen, r2, recargoEn, resumirManoObra, type TablaCostos } from '@/lib/manoObra/costo';
import { ordenDeRegistro, ventaConOrdenes } from '@/lib/ot/horas';
import { primerasOrdenes } from '@/lib/ot/horasServer';
import { cargarTarifas, tarifasHora, tarifasProyecto } from '@/lib/manoObra/tarifa';

const SIN_COSTOS: TablaCostos = {
    condiciones: new Map(), posicionActual: new Map(), posiciones: new Map(), recargosCliente: [], recargosProyecto: [], factoresExtra: [],
};

export interface PresupuestoOrigen { numero: string; manoObra: number; materiales: number; rubros: Record<string, number>; horas: number }

/** Presupuesto aceptado del que nació cada proyecto. Los que no vienen de uno no están en el resultado. */
export async function presupuestosDeOrigen(projectIds: string[]): Promise<Map<string, PresupuestoOrigen>> {
    try {
        const filas = await prisma.presupuestoServicio.findMany({ where: { proyectoId: { in: projectIds } }, select: { proyectoId: true, numero: true, snapshot: { select: { datos: true } } } });
        return new Map(filas.filter((p) => p.snapshot).map((p): [string, PresupuestoOrigen] => {
            const { totales } = p.snapshot!.datos as unknown as DatosSnapshot;
            return [p.proyectoId!, { numero: p.numero, manoObra: totales.netoManoObra, materiales: totales.netoMateriales || 0, rubros: totales.netoRubros ?? {}, horas: totales.horasTotales }];
        }));
    } catch (e) {
        if (esTablaFaltante(e)) return new Map();
        throw e;
    }
}

export const presupuestoDeOrigen = async (projectId: string): Promise<PresupuestoOrigen | null> => (await presupuestosDeOrigen([projectId])).get(projectId) ?? null;

interface ProyectoManoObra { id: string; clientId: string | null }

const REGISTRO = { projectId: true, operatorId: true, fecha: true, horasTrabajadas: true, isExtra: true, isDevolucion: true, ordenTrabajoId: true, sinOrdenTrabajo: true, operator: { select: { nombreCompleto: true } } } as const;

const ORDEN = {
    id: true, numeroOT: true, estado: true, proyectoId: true,
    ciclos: { select: { estado: true, totalManoObra: true, totalMateriales: true, operadores: { select: { operadorId: true, horas: true, horasRegistradas: true, costoManoObra: true, operador: { select: { nombreCompleto: true } } } } } },
} as const;

export async function manoObraDeProyectos(projects: ProyectoManoObra[]) {
    const projectIds = projects.map((p) => p.id);
    const [registros, presupuestos, ordenes, primeras] = await Promise.all([
        prisma.timeEntry.findMany({ where: { projectId: { in: projectIds } }, select: REGISTRO }),
        presupuestosDeOrigen(projectIds),
        prisma.ordenTrabajo.findMany({ where: { proyectoId: { in: projectIds } }, orderBy: { createdAt: 'asc' }, select: ORDEN }),
        primerasOrdenes(projectIds),
    ]);
    const destino = (p: ProyectoManoObra) => ({ clienteId: p.clientId, projectId: presupuestos.has(p.id) ? null : p.id });
    const ids = registros.map((r) => r.operatorId);
    const [tarifa, tablas] = await Promise.all([
        cargarTarifas(ids, projects.map(destino)),
        cargarTablasCostos(ids, projects.map((p) => ({ clientId: p.clientId, projectId: p.id }))),
    ]);
    const porProyecto = new Map<string, typeof registros>();
    for (const r of registros) {
        const lista = porProyecto.get(r.projectId!);
        if (lista) lista.push(r);
        else porProyecto.set(r.projectId!, [r]);
    }
    const ordenesDe = new Map<string, typeof ordenes>();
    for (const o of ordenes) ordenesDe.set(o.proyectoId, [...(ordenesDe.get(o.proyectoId) ?? []), o]);
    const hoy = hoyArgentina();

    const calcular = (project: ProyectoManoObra) => {
        const propios = porProyecto.get(project.id) ?? [];
        const nombres = new Map(propios.map((r) => [r.operatorId, r.operator?.nombreCompleto || 'Desconocido']));
        const presupuesto = presupuestos.get(project.id) ?? null;
        const tabla = tablas?.({ clientId: project.clientId, projectId: project.id }) ?? null;
        const d = destino(project);
        const resumen = resumirManoObra(
            propios.map((r) => ({ operatorId: r.operatorId, fecha: r.fecha, horas: r.horasTrabajadas || 0, extra: r.isExtra, devolucion: r.isDevolucion })),
            tabla ?? SIN_COSTOS,
            (id) => tarifa(id, d).valorHora
        );
        const propiasOt = ordenesDe.get(project.id) ?? [];
        const enOt = propiasOt.flatMap((o) => o.ciclos.flatMap((c) => c.operadores));
        const cobro = ventaConOrdenes(
            propios.map((r) => ({ operatorId: r.operatorId, horas: r.horasTrabajadas || 0, extra: r.isExtra, devolucion: r.isDevolucion, orden: ordenDeRegistro(r) })),
            enOt.map((o) => ({ operatorId: o.operadorId, horas: o.horas, horasRegistradas: o.horasRegistradas, importe: o.costoManoObra })),
            (id) => tarifa(id, d).valorHora,
            FACTOR_EXTRA_VENTA
        );
        const venta = presupuesto ? presupuesto.manoObra : cobro.venta;
        const desdeOt = primeras.get(project.id);
        const pendientes = propios.filter((r) => desdeOt && r.fecha >= desdeOt && !r.isDevolucion && ordenDeRegistro(r) === 'sin_elegir');
        const enRegistro = new Set(resumen.personas.map((p) => p.operatorId));
        return {
            personas: resumen.personas.map((p) => {
                const c = cobro.personas.get(p.operatorId);
                return { ...p, venta: r2((c?.enOt ?? 0) + (c?.fueraDeOt ?? 0)), horasEnOt: c?.horasEnOt ?? 0, nombre: nombres.get(p.operatorId)!, tarifa: tarifa(p.operatorId, d) };
            }),
            horas: resumen.horas,
            horasExtra: resumen.horasExtra,
            horasDevolucion: resumen.horasDevolucion,
            /** Órdenes de trabajo del proyecto. null si no tiene. */
            ordenes: propiasOt.length ? {
                lista: propiasOt.map((o) => {
                    const ops = o.ciclos.flatMap((c) => c.operadores);
                    const suma = (f: (x: (typeof ops)[number]) => number) => r2(ops.reduce((a, x) => a + f(x), 0));
                    return {
                        id: o.id, numero: o.numeroOT, estado: o.estado, registradas: suma((x) => x.horasRegistradas), cobradas: suma((x) => x.horas),
                        manoObra: r2(o.ciclos.reduce((a, c) => a + c.totalManoObra, 0)), materiales: r2(o.ciclos.reduce((a, c) => a + c.totalMateriales, 0)),
                        firmado: r2(o.ciclos.filter((c) => c.estado === 'FIRMADO').reduce((a, c) => a + c.totalManoObra + c.totalMateriales, 0)),
                    };
                }),
                manoObra: cobro.enOt,
                /** Horas fuera de toda orden y lo que se estima cobrar por ellas. */
                horasFuera: cobro.horasFuera,
                ventaFuera: cobro.fueraDeOt,
                /** Registradas desde la primera orden, sin elegir en cuál. */
                horasSinElegir: r2(pendientes.reduce((a, r) => a + (r.horasTrabajadas || 0), 0)),
                /** Cargadas a mano en una orden y también en el registro, sin vincular: no se cuentan dos veces. */
                horasAMano: cobro.horasAMano,
                /** Personas que se cobran en una orden y no tienen ninguna hora registrada en el proyecto. */
                sinRegistro: Array.from(new Map(enOt.filter((o) => o.horas > 0 && !enRegistro.has(o.operadorId)).map((o) => [o.operadorId, o.operador.nombreCompleto])).entries())
                    .map(([id, nombre]) => ({ id, nombre, horas: cobro.personas.get(id)!.horasEnOt, venta: cobro.personas.get(id)!.enOt })),
            } : null,
            presupuesto,
            venta,
            costo: {
                disponible: tabla !== null,
                total: resumen.costo,
                margen: margen(venta, resumen.costo),
                horasSinCosto: resumen.horasSinCosto,
                aproximado: resumen.aproximado,
                recargo: tabla ? recargoEn(tabla, hoy) : null,
                factorExtra: factorExtraEn(tabla?.factoresExtra ?? [], hoy),
            },
        };
    };
    return new Map(projects.map((p): [string, ReturnType<typeof calcular>] => [p.id, calcular(p)]));
}

// ── Valor hora propio del proyecto (lo que se cobra) ───────────────

export async function valoresHoraProyecto(projectId: string) {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, clientId: true } });
    if (!project) throw new ErrorNegocio('Proyecto no encontrado', 404);
    const [presupuesto, posiciones, propias, conHoras, asignadas] = await Promise.all([
        presupuestoDeOrigen(projectId),
        prisma.manoObraCategoria.findMany({ where: { activo: true }, orderBy: [{ orden: 'asc' }, { nombre: 'asc' }], select: { id: true, nombre: true, valorHora: true } }),
        tarifasProyecto(projectId),
        prisma.timeEntry.findMany({ where: { projectId }, distinct: ['operatorId'], select: { operatorId: true } }),
        prisma.proyectoAsignacion.findMany({ where: { projectId }, select: { operatorId: true } }),
    ]);
    const ids = Array.from(new Set([...conHoras, ...asignadas].map((x) => x.operatorId).concat(propias.flatMap((t) => t.operatorId ?? []))));
    const [personas, heredadas, delCliente] = await Promise.all([
        prisma.operator.findMany({ where: { id: { in: ids } }, orderBy: { nombreCompleto: 'asc' }, select: { id: true, nombreCompleto: true, manoObraCategoriaId: true, manoObraCategoria: { select: { nombre: true } } } }),
        tarifasHora(ids, project.clientId),
        project.clientId ? prisma.clienteTarifaCategoria.findMany({ where: { clientId: project.clientId }, select: { categoriaId: true, valorHora: true } }) : Promise.resolve([]),
    ]);
    const cliente = new Map(delCliente.map((t) => [t.categoriaId, t.valorHora]));
    return {
        presupuesto: presupuesto?.numero ?? null,
        posiciones: posiciones.map((c) => ({
            id: c.id, nombre: c.nombre,
            valorProyecto: propias.find((t) => t.categoriaId === c.id)?.valorHora ?? null,
            valorHeredado: cliente.get(c.id) ?? c.valorHora,
        })),
        personas: personas.map((p) => ({
            id: p.id, nombre: p.nombreCompleto, posicionId: p.manoObraCategoriaId, posicion: p.manoObraCategoria?.nombre ?? null,
            valorProyecto: propias.find((t) => t.operatorId === p.id)?.valorHora ?? null,
            valorHeredado: heredadas.get(p.id)?.valorHora ?? 0,
        })),
    };
}

export interface CambioValorHora { id: string; valorHora: number | null }

export async function guardarValoresHora(projectId: string, d: { posiciones: CambioValorHora[]; personas: CambioValorHora[] }, usuario: UsuarioSesion) {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { nombre: true } });
    if (!project) throw new ErrorNegocio('Proyecto no encontrado', 404);
    const presupuesto = await presupuestoDeOrigen(projectId);
    if (presupuesto) throw new ErrorNegocio(`Este proyecto viene del presupuesto ${presupuesto.numero}: el valor de la mano de obra es el cotizado`, 409);

    const antes = await tarifasProyecto(projectId);
    const [posiciones, personas] = await Promise.all([
        prisma.manoObraCategoria.count({ where: { id: { in: d.posiciones.map((c) => c.id) } } }),
        prisma.operator.count({ where: { id: { in: d.personas.map((c) => c.id) } } }),
    ]);
    if (posiciones !== new Set(d.posiciones.map((c) => c.id)).size || personas !== new Set(d.personas.map((c) => c.id)).size) {
        throw new ErrorNegocio('Alguna posición o persona ya no existe. Volvé a abrir los valores del proyecto.', 409);
    }
    await prisma.$transaction(async (tx) => {
        for (const c of d.posiciones) {
            await tx.proyectoTarifa.deleteMany({ where: { projectId, categoriaId: c.id } });
            if (c.valorHora !== null) await tx.proyectoTarifa.create({ data: { projectId, categoriaId: c.id, valorHora: c.valorHora } });
        }
        for (const c of d.personas) {
            await tx.proyectoTarifa.deleteMany({ where: { projectId, operatorId: c.id } });
            if (c.valorHora !== null) await tx.proyectoTarifa.create({ data: { projectId, operatorId: c.id, valorHora: c.valorHora } });
        }
    });
    await logAudit({
        userId: usuario.id, userName: usuario.nombre, action: 'UPDATE', entity: 'PROYECTO_TARIFA', entityId: projectId,
        oldValue: antes, newValue: await tarifasProyecto(projectId), metadata: { proyecto: project.nombre },
    });
}
