/**
 * Costo previsto de un presupuesto: lo que le va a costar a la empresa, sin IVA.
 *
 * Usa los costos que regían el día del envío (hoy, si es un borrador): así un aumento posterior no cambia el margen con
 * el que se cotizó.
 *   Mano de obra: horas × costo hora de la posición × (1 + recargo del cliente). Si la posición no tiene costo, el
 *                 promedio de las personas activas de esa posición que tengan costo propio.
 *   Materiales:   costo de proveedor del catálogo.
 *   Adicionales:  el costo cargado en cada línea.
 * Lo que no tiene costo se informa aparte, nunca se suma como $ 0. Quien llama decide si muestra la mano de obra.
 */
import { prisma } from '@/lib/prisma';
import { costoBase, costoDePosicion, r2, recargoEn, type TablaCostos } from '@/lib/manoObra/costo';
import { cargarTablaCostos } from '@/lib/manoObra/costoServer';
import { costoMaterialEn } from '@/lib/costos/calculo';
import { productosPorId } from '@/lib/costos/materiales';
import { hoyArgentina } from './calculos';
import { costoAdicionales } from './adicionales';
import { conAdicionales } from './servicio';
import { esTablaFaltante } from './sesion';

interface LineaHoras { categoriaId: string | null; horas: number }
interface LineaMaterial { productoId: string | null; cantidad: number }

async function costoManoObra(lineas: LineaHoras[], clienteId: string | null, fecha: string) {
    const horas = new Map<string | null, number>();
    for (const l of lineas) if (l.horas > 0) horas.set(l.categoriaId, (horas.get(l.categoriaId) || 0) + l.horas);
    const total = Array.from(horas.values()).reduce((a, h) => a + h, 0);
    let tabla: TablaCostos | null = await cargarTablaCostos([], { clientId: clienteId });
    if (!tabla) return { costo: 0, horasSinCosto: r2(total), recargo: null };

    const sinPosicion = Array.from(horas.keys()).some((c) => c && costoDePosicion(tabla!, c, fecha) === null);
    let activos: string[] = [];
    if (sinPosicion) {
        activos = (await prisma.operator.findMany({ where: { activo: true }, select: { id: true } })).map((o) => o.id);
        tabla = (await cargarTablaCostos(activos, { clientId: clienteId })) ?? tabla;
    }
    const promedio = (categoriaId: string): number | null => {
        const costos = activos.map((id) => costoBase(tabla!, id, fecha)).filter((c) => c.categoriaId === categoriaId && c.costoHora !== null).map((c) => c.costoHora!);
        return costos.length ? costos.reduce((a, c) => a + c, 0) / costos.length : null;
    };

    const recargo = recargoEn(tabla, fecha);
    let costo = 0;
    let horasSinCosto = 0;
    horas.forEach((h, categoriaId) => {
        const base = categoriaId ? costoDePosicion(tabla!, categoriaId, fecha) ?? promedio(categoriaId) : null;
        if (base === null) horasSinCosto += h;
        else costo += h * base * (1 + (recargo?.porcentaje ?? 0) / 100);
    });
    return { costo: r2(costo), horasSinCosto: r2(horasSinCosto), recargo };
}

async function costoMateriales(lineas: LineaMaterial[], momento: Date) {
    const productos = await productosPorId(lineas.flatMap((l) => l.productoId ?? []));
    let costo = 0;
    let sinCosto = 0;
    let aproximados = 0;
    for (const l of lineas) {
        const p = l.productoId ? productos.get(l.productoId) : undefined;
        const c = p ? costoMaterialEn(p.costo, p.cambios, momento.toISOString()) : { costo: null, aproximado: false };
        if (c.costo === null) sinCosto++;
        else {
            costo += l.cantidad * c.costo;
            if (c.aproximado) aproximados++;
        }
    }
    return { costo: r2(costo), sinCosto, aproximados };
}

export async function costoPrevisto(d: { clienteId: string | null; manoObra: LineaHoras[]; materiales: LineaMaterial[]; momento: Date }) {
    const [manoObra, materiales] = await Promise.all([costoManoObra(d.manoObra, d.clienteId, hoyArgentina(d.momento)), costoMateriales(d.materiales, d.momento)]);
    return { manoObra, materiales };
}

/** Momento de los costos de un presupuesto: el envío de su revisión vigente; ahora, si todavía no se envió. */
export async function momentoDeCostos(presupuestoId: string): Promise<Date> {
    const v = await prisma.presupuestoServicioVersion.findFirst({ where: { presupuestoId }, orderBy: { version: 'desc' }, select: { enviadaEn: true } });
    return v?.enviadaEn ?? new Date();
}

/** Costo previsto de la revisión aceptada de la que nació el proyecto, o null. */
export async function previstoDeProyecto(projectId: string) {
    try {
        const p = await prisma.presupuestoServicio.findUnique({
            where: { proyectoId: projectId },
            select: {
                clienteId: true,
                snapshot: {
                    select: {
                        version: {
                            select: {
                                id: true, enviadaEn: true, createdAt: true,
                                tareas: { select: { manoObra: { select: { categoriaId: true, horas: true } } } },
                                materiales: { select: { productoId: true, cantidad: true } },
                            },
                        },
                    },
                },
            },
        });
        if (!p?.snapshot) return null;
        const [v] = await conAdicionales([p.snapshot.version]);
        const c = await costoPrevisto({ clienteId: p.clienteId, manoObra: v.tareas.flatMap((t) => t.manoObra), materiales: v.materiales, momento: v.enviadaEn ?? v.createdAt });
        return { ...c, adicionales: costoAdicionales(v.adicionales) };
    } catch (e) {
        if (esTablaFaltante(e)) return null;
        throw e;
    }
}
