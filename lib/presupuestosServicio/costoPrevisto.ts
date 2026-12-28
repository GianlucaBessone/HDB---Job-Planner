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
import { cargarTablasCostos } from '@/lib/manoObra/costoServer';
import { costoMaterialEn } from '@/lib/costos/calculo';
import { productosPorId, type ProductoCosto } from '@/lib/costos/materiales';
import { hoyArgentina } from './calculos';
import { costoAdicionales } from './adicionales';
import { conAdicionales } from './servicio';
import { esTablaFaltante } from './sesion';

interface LineaHoras { categoriaId: string | null; horas: number }
interface LineaMaterial { productoId: string | null; cantidad: number }

/** `activos`: personas de las que sale el promedio de una posición sin costo. */
function costoManoObra(lineas: LineaHoras[], tabla: TablaCostos | null, activos: string[], fecha: string) {
    const horas = new Map<string | null, number>();
    for (const l of lineas) if (l.horas > 0) horas.set(l.categoriaId, (horas.get(l.categoriaId) || 0) + l.horas);
    if (!tabla) return { costo: 0, horasSinCosto: r2(Array.from(horas.values()).reduce((a, h) => a + h, 0)), recargo: null };

    const promedio = (categoriaId: string): number | null => {
        const costos = activos.map((id) => costoBase(tabla, id, fecha)).filter((c) => c.categoriaId === categoriaId && c.costoHora !== null).map((c) => c.costoHora!);
        return costos.length ? costos.reduce((a, c) => a + c, 0) / costos.length : null;
    };
    const recargo = recargoEn(tabla, fecha);
    let costo = 0;
    let horasSinCosto = 0;
    horas.forEach((h, categoriaId) => {
        const base = categoriaId ? costoDePosicion(tabla, categoriaId, fecha) ?? promedio(categoriaId) : null;
        if (base === null) horasSinCosto += h;
        else costo += h * base * (1 + (recargo?.porcentaje ?? 0) / 100);
    });
    return { costo: r2(costo), horasSinCosto: r2(horasSinCosto), recargo };
}

function costoMateriales(lineas: LineaMaterial[], productos: Map<string, ProductoCosto>, momento: Date) {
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

interface PedidoPrevisto { clienteId: string | null; manoObra: LineaHoras[]; materiales: LineaMaterial[]; momento: Date }

/** Costo previsto de varios presupuestos, en el mismo orden. */
async function costosPrevistos(pedidos: PedidoPrevisto[]) {
    const activos = (await prisma.operator.findMany({ where: { activo: true }, select: { id: true } })).map((o) => o.id);
    const [tablas, productos] = await Promise.all([
        cargarTablasCostos(activos, pedidos.map((p) => ({ clientId: p.clienteId }))),
        productosPorId(pedidos.flatMap((p) => p.materiales.flatMap((l) => l.productoId ?? []))),
    ]);
    return pedidos.map((p) => ({
        manoObra: costoManoObra(p.manoObra, tablas?.({ clientId: p.clienteId }) ?? null, activos, hoyArgentina(p.momento)),
        materiales: costoMateriales(p.materiales, productos, p.momento),
    }));
}

export const costoPrevisto = async (d: PedidoPrevisto) => (await costosPrevistos([d]))[0];

/** Momento de los costos de un presupuesto: el envío de su revisión vigente; ahora, si todavía no se envió. */
export async function momentoDeCostos(presupuestoId: string): Promise<Date> {
    const v = await prisma.presupuestoServicioVersion.findFirst({ where: { presupuestoId }, orderBy: { version: 'desc' }, select: { enviadaEn: true } });
    return v?.enviadaEn ?? new Date();
}

export type Previsto = Awaited<ReturnType<typeof costosPrevistos>>[number] & { adicionales: ReturnType<typeof costoAdicionales> };

/** Costo previsto de la revisión aceptada de la que nació cada proyecto. Los que no vienen de un presupuesto no están. */
export async function previstosDeProyectos(projectIds: string[]): Promise<Map<string, Previsto>> {
    try {
        const filas = (await prisma.presupuestoServicio.findMany({
            where: { proyectoId: { in: projectIds } },
            select: {
                clienteId: true,
                proyectoId: true,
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
        })).filter((p) => p.snapshot);
        if (!filas.length) return new Map();
        const versiones = await conAdicionales(filas.map((p) => p.snapshot!.version));
        const costos = await costosPrevistos(versiones.map((v, i) => ({
            clienteId: filas[i].clienteId, manoObra: v.tareas.flatMap((t) => t.manoObra), materiales: v.materiales, momento: v.enviadaEn ?? v.createdAt,
        })));
        return new Map(filas.map((p, i): [string, Previsto] => [p.proyectoId!, { ...costos[i], adicionales: costoAdicionales(versiones[i].adicionales) }]));
    } catch (e) {
        if (esTablaFaltante(e)) return new Map();
        throw e;
    }
}
