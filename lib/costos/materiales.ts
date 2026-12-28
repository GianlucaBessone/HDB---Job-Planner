/** Costo de proveedor de los productos y su historial, para costear materiales de proyectos y de presupuestos. */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { CambioCosto } from '@/lib/costos/calculo';

/** Formas de escribir un mismo código: exacto, en mayúsculas, sin ceros a la izquierda y con 5 dígitos. */
function variantes(codigo: string): string[] {
    const limpio = codigo.trim();
    const sinCeros = limpio.replace(/^0+/, '') || '0';
    return Array.from(new Set([limpio, limpio.toUpperCase(), sinCeros, sinCeros.padStart(5, '0')]));
}

export interface ProductoCosto { costo: number; iva: number; cambios: CambioCosto[] }

const SELECT = {
    id: true,
    sku: true,
    iva: { select: { porcentaje: true } },
    proveedores: { orderBy: [{ esPrincipal: 'desc' }, { orden: 'asc' }], take: 1, select: { costo: true } },
    historial: { where: { campo: 'costo' }, select: { createdAt: true, valorAnterior: true } },
} satisfies Prisma.ProductoSelect;

const aCosto = (p: Prisma.ProductoGetPayload<{ select: typeof SELECT }>): ProductoCosto => ({
    costo: Number(p.proveedores[0]?.costo) || 0,
    iva: p.iva?.porcentaje ?? 21,
    cambios: p.historial.map((h) => ({ en: h.createdAt.toISOString(), anterior: Number(h.valorAnterior) || 0 })),
});

/** Costo de proveedor y su historial para varios códigos de material. */
export async function productosPorCodigo(codigos: string[]): Promise<Map<string, ProductoCosto>> {
    const res = new Map<string, ProductoCosto>();
    if (!codigos.length) return res;
    const productos = await prisma.producto.findMany({
        where: { sku: { in: Array.from(new Set(codigos.flatMap(variantes))) } },
        select: SELECT,
    });
    const porSku = new Map(productos.map((p) => [p.sku, p]));
    for (const c of codigos) {
        const p = variantes(c).map((v) => porSku.get(v)).find(Boolean);
        if (!p) continue;
        res.set(c, aCosto(p));
    }
    return res;
}

export async function productosPorId(ids: string[]): Promise<Map<string, ProductoCosto>> {
    if (!ids.length) return new Map();
    const productos = await prisma.producto.findMany({ where: { id: { in: Array.from(new Set(ids)) } }, select: SELECT });
    return new Map(productos.map((p): [string, ProductoCosto] => [p.id, aCosto(p)]));
}
