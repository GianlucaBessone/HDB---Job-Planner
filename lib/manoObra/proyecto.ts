/**
 * Mano de obra de uno o varios proyectos: quién trabajó, cuánto se cobra y cuánto costó.
 *
 * Venta: si el proyecto nació de un presupuesto aceptado, lo cotizado (copia congelada, neto). Si no, horas × valor
 * hora con la regla de lib/manoObra/tarifa.ts, empezando por los valores propios del proyecto.
 * Costo: lib/manoObra/costo.ts, con lo que regía cada día. Quien llama decide si lo puede mostrar.
 */
import { prisma } from '@/lib/prisma';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { ErrorNegocio, esTablaFaltante, type UsuarioSesion } from '@/lib/presupuestosServicio/sesion';
import type { DatosSnapshot } from '@/lib/presupuestosServicio/servicio';
import { logAudit } from '@/lib/audit';
import { cargarTablasCostos } from '@/lib/manoObra/costoServer';
import { factorExtraEn, margen, recargoEn, resumirManoObra, type TablaCostos } from '@/lib/manoObra/costo';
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

const REGISTRO = { projectId: true, operatorId: true, fecha: true, horasTrabajadas: true, isExtra: true, isDevolucion: true, operator: { select: { nombreCompleto: true } } } as const;

export async function manoObraDeProyectos(projects: ProyectoManoObra[]) {
    const projectIds = projects.map((p) => p.id);
    const [registros, presupuestos, ot] = await Promise.all([
        prisma.timeEntry.findMany({ where: { projectId: { in: projectIds } }, select: REGISTRO }),
        presupuestosDeOrigen(projectIds),
        prisma.otCicloOperador.findMany({ where: { ciclo: { ordenTrabajo: { proyectoId: { in: projectIds } } } }, select: { horas: true, ciclo: { select: { ordenTrabajo: { select: { proyectoId: true } } } } } }),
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
    const horasOT = new Map<string, number>();
    for (const o of ot) {
        const id = o.ciclo.ordenTrabajo.proyectoId!;
        horasOT.set(id, (horasOT.get(id) || 0) + (o.horas || 0));
    }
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
        const venta = presupuesto ? presupuesto.manoObra : resumen.venta;
        return {
            personas: resumen.personas.map((p) => ({ ...p, nombre: nombres.get(p.operatorId)!, tarifa: tarifa(p.operatorId, d) })),
            horas: resumen.horas,
            horasExtra: resumen.horasExtra,
            horasDevolucion: resumen.horasDevolucion,
            /** Horas cargadas en las órdenes de trabajo del proyecto: van aparte y no se suman a nada. */
            horasOT: Math.round((horasOT.get(project.id) || 0) * 100) / 100,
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
