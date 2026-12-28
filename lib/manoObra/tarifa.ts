import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { esTablaFaltante } from '@/lib/presupuestosServicio/sesion';

/**
 * Tarifas de mano de obra con una sola regla (auditoría, P20 / FU8).
 *
 * Antes había tres valores hora sin relación: el global de Configuración (cobro de OS y costo del
 * proyecto), las categorías de presupuestos (Oficial, Ayudante…) y la tarifa por cliente y persona
 * de las OT, que si no estaba cargada dejaba la hora en $0.
 *
 * Ahora, para una persona y (opcionalmente) un cliente, el valor hora es el primero que exista de:
 *   0. Valor del proyecto para la persona, o para su posición   (ProyectoTarifa; solo si se pide con `projectId`)
 *   1. Excepción del cliente para esa persona   (ClientOperatorRate activa)
 *   2. Valor del cliente para la categoría de la persona   (ClienteTarifaCategoria)
 *   3. Valor de la categoría de la persona   (ManoObraCategoria.valorHora > 0)
 *   4. Valor por defecto   (Proyectos → Ajustes → Mano de obra)
 *
 * Es lo que se le cobra al cliente. Lo que le cuesta a la empresa va aparte: lib/manoObra/costo.ts.
 */

type Db = Prisma.TransactionClient | typeof prisma;

import type { OrigenTarifa } from '@/lib/manoObra/etiquetas';
export type { OrigenTarifa } from '@/lib/manoObra/etiquetas';
export { ETIQUETA_ORIGEN_TARIFA } from '@/lib/manoObra/etiquetas';

export interface Tarifa {
    valorHora: number;
    origen: OrigenTarifa;
    categoria: string | null;
}


export async function valorPorDefecto(db: Db = prisma): Promise<number> {
    const s = await db.systemSetting.findUnique({ where: { id: 'default' }, select: { valorManoObra: true } });
    return Number(s?.valorManoObra) || 0;
}

export interface TarifaProyecto { categoriaId: string | null; operatorId: string | null; valorHora: number }

/** Valores hora cargados en varios proyectos. Sin la tabla (migración no aplicada) no hay ninguno. */
async function tarifasDeProyectos(projectIds: string[], db: Db) {
    if (!projectIds.length) return [];
    try {
        return await db.proyectoTarifa.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, categoriaId: true, operatorId: true, valorHora: true } });
    } catch (e) {
        if (esTablaFaltante(e)) return [];
        throw e;
    }
}

export async function tarifasProyecto(projectId: string, db: Db = prisma): Promise<TarifaProyecto[]> {
    return (await tarifasDeProyectos([projectId], db)).map(({ projectId: _, ...t }) => t);
}

/** `projectId` suma los valores propios del proyecto (los proyectos con presupuesto no tienen). */
export interface DestinoTarifa { clienteId?: string | null; projectId?: string | null }

/** Valor hora de varias personas para varios clientes o proyectos, en una sola pasada. */
export async function cargarTarifas(operatorIds: string[], destinos: DestinoTarifa[], db: Db = prisma): Promise<(operatorId: string, d: DestinoTarifa) => Tarifa> {
    const ids = Array.from(new Set(operatorIds.filter(Boolean)));
    const clientes = Array.from(new Set(destinos.flatMap((d) => d.clienteId || [])));
    const [personas, excepciones, defecto, delProyecto, delCliente] = await Promise.all([
        db.operator.findMany({
            where: { id: { in: ids } },
            select: { id: true, manoObraCategoria: { select: { id: true, nombre: true, valorHora: true, activo: true } } },
        }),
        clientes.length
            ? db.clientOperatorRate.findMany({ where: { clientId: { in: clientes }, operatorId: { in: ids }, activo: true }, select: { clientId: true, operatorId: true, valorHora: true } })
            : Promise.resolve([]),
        valorPorDefecto(db),
        tarifasDeProyectos(Array.from(new Set(destinos.flatMap((d) => d.projectId || []))), db),
        clientes.length
            ? db.clienteTarifaCategoria.findMany({ where: { clientId: { in: clientes } }, select: { clientId: true, categoriaId: true, valorHora: true } })
            : Promise.resolve([]),
    ]);
    const categorias = new Map(personas.map((p) => [p.id, p.manoObraCategoria]));
    const excepcion = new Map(excepciones.map((e) => [`${e.clientId}|${e.operatorId}`, e.valorHora]));
    const porCategoria = new Map(delCliente.map((t) => [`${t.clientId}|${t.categoriaId}`, t.valorHora]));
    const propia = new Map(delProyecto.map((t) => [`${t.projectId}|${t.operatorId ? `p:${t.operatorId}` : `c:${t.categoriaId}`}`, t.valorHora]));

    return (id, { clienteId, projectId }) => {
        const cat = categorias.get(id) || null;
        const categoria = cat?.nombre ?? null;
        const candidatos: [number | undefined, OrigenTarifa][] = [
            [propia.get(`${projectId}|p:${id}`), 'proyecto_persona'],
            [cat ? propia.get(`${projectId}|c:${cat.id}`) : undefined, 'proyecto_categoria'],
            [excepcion.get(`${clienteId}|${id}`), 'excepcion_persona'],
            [cat ? porCategoria.get(`${clienteId}|${cat.id}`) : undefined, 'cliente_categoria'],
            [cat && cat.activo && cat.valorHora > 0 ? cat.valorHora : undefined, 'categoria'],
        ];
        const [valorHora, origen] = candidatos.find(([v]) => v !== undefined) ?? [defecto, 'por_defecto' as const];
        return { valorHora: valorHora!, origen, categoria };
    };
}

/** Valor hora de varias personas para un cliente (o sin cliente), en una sola pasada. */
export async function tarifasHora(
    operatorIds: string[],
    clienteId: string | null | undefined,
    db: Db = prisma,
    /** Suma los valores propios del proyecto (los proyectos con presupuesto no tienen). */
    projectId?: string | null
): Promise<Map<string, Tarifa>> {
    const ids = Array.from(new Set(operatorIds.filter(Boolean)));
    if (!ids.length) return new Map();
    const destino = { clienteId, projectId };
    const tarifa = await cargarTarifas(ids, [destino], db);
    return new Map(ids.map((id): [string, Tarifa] => [id, tarifa(id, destino)]));
}

/** Valor hora de una persona para un cliente. */
export async function tarifaHora(operatorId: string, clienteId: string | null | undefined, db: Db = prisma): Promise<Tarifa> {
    return (await tarifasHora([operatorId], clienteId, db)).get(operatorId)!;
}
