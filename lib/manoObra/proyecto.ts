/**
 * Mano de obra de un proyecto: quién trabajó, cuánto se cobra y cuánto costó.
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
import { cargarTablaCostos } from '@/lib/manoObra/costoServer';
import { factorExtraEn, margen, recargoEn, resumirManoObra, type TablaCostos } from '@/lib/manoObra/costo';
import { tarifasHora, tarifasProyecto } from '@/lib/manoObra/tarifa';

const SIN_COSTOS: TablaCostos = {
    condiciones: new Map(), posicionActual: new Map(), posiciones: new Map(), recargosCliente: [], recargosProyecto: [], factoresExtra: [],
};

/** Presupuesto aceptado del que nació el proyecto, o null. */
export async function presupuestoDeOrigen(projectId: string): Promise<{ numero: string; manoObra: number; materiales: number; rubros: Record<string, number>; horas: number } | null> {
    try {
        const p = await prisma.presupuestoServicio.findUnique({ where: { proyectoId: projectId }, select: { numero: true, snapshot: { select: { datos: true } } } });
        if (!p?.snapshot) return null;
        const { totales } = p.snapshot.datos as unknown as DatosSnapshot;
        return { numero: p.numero, manoObra: totales.netoManoObra, materiales: totales.netoMateriales || 0, rubros: totales.netoRubros ?? {}, horas: totales.horasTotales };
    } catch (e) {
        if (esTablaFaltante(e)) return null;
        throw e;
    }
}

export async function manoObraDeProyecto(project: { id: string; clientId: string | null }) {
    const [registros, presupuesto, ot] = await Promise.all([
        prisma.timeEntry.findMany({
            where: { projectId: project.id },
            select: { operatorId: true, fecha: true, horasTrabajadas: true, isExtra: true, isDevolucion: true, operator: { select: { nombreCompleto: true } } },
        }),
        presupuestoDeOrigen(project.id),
        prisma.otCicloOperador.aggregate({ where: { ciclo: { ordenTrabajo: { proyectoId: project.id } } }, _sum: { horas: true } }),
    ]);
    const nombres = new Map(registros.map((r) => [r.operatorId, r.operator?.nombreCompleto || 'Desconocido']));
    const ids = Array.from(nombres.keys());
    const [tarifas, tabla] = await Promise.all([
        tarifasHora(ids, project.clientId, prisma, presupuesto ? null : project.id),
        cargarTablaCostos(ids, { clientId: project.clientId, projectId: project.id }),
    ]);
    const resumen = resumirManoObra(
        registros.map((r) => ({ operatorId: r.operatorId, fecha: r.fecha, horas: r.horasTrabajadas || 0, extra: r.isExtra, devolucion: r.isDevolucion })),
        tabla ?? SIN_COSTOS,
        (id) => tarifas.get(id)?.valorHora ?? 0
    );
    const venta = presupuesto ? presupuesto.manoObra : resumen.venta;
    const hoy = hoyArgentina();
    return {
        personas: resumen.personas.map((p) => ({ ...p, nombre: nombres.get(p.operatorId)!, tarifa: tarifas.get(p.operatorId)! })),
        horas: resumen.horas,
        horasExtra: resumen.horasExtra,
        horasDevolucion: resumen.horasDevolucion,
        /** Horas cargadas en las órdenes de trabajo del proyecto: van aparte y no se suman a nada. */
        horasOT: Math.round((ot._sum.horas || 0) * 100) / 100,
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
