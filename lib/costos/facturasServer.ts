/** Reparto de las facturas de proveedores (Gastos y facturas) entre proyectos. Las reglas están en lib/costos/facturas.ts. */
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { ErrorNegocio, esTablaFaltante, type UsuarioSesion } from '@/lib/presupuestosServicio/sesion';
import { numeroFactura } from '@/lib/comprasTipos';
import { toISODate } from '@/lib/viajes';
import { r2 } from '@/lib/manoObra/costo';
import { cuentaDeProyecto } from '@/lib/costos/proyecto';
import type { asignacionFacturaSchema } from '@/lib/costos/schemas';
import { esNotaDeCredito, estadoAsignacion, importeConSigno, netoFactura, sugerirDestino } from '@/lib/costos/facturas';

const FACTURA = {
    id: true, fechaEmision: true, proveedorId: true, descripcion: true, tipoComprobante: true, letraComprobante: true, puntoVenta: true, numeroComprobante: true,
    iva21: true, iva10_5: true, iva27: true, percepcionesIva: true, percepcionesIibb: true, total: true, moneda: true,
    proveedor: { select: { razonSocial: true } },
    codigoGasto: { select: { codigo: true, descripcion: true } },
    ordenesCompra: { select: { numero: true } },
    asignaciones: {
        orderBy: { orden: 'asc' },
        select: { modo: true, projectId: true, rubro: true, proyectoCostoId: true, viajeId: true, importe: true, project: { select: { nombre: true, codigoProyecto: true } } },
    },
} satisfies Prisma.FacturaConsumoSelect;

type Fila = Prisma.FacturaConsumoGetPayload<{ select: typeof FACTURA }>;

const resumir = (f: Fila) => {
    const neto = netoFactura(f);
    return {
        id: f.id,
        numero: numeroFactura(f),
        fecha: toISODate(f.fechaEmision),
        proveedor: f.proveedor.razonSocial,
        descripcion: f.descripcion,
        codigoGasto: f.codigoGasto?.descripcion ?? null,
        moneda: f.moneda,
        total: Math.abs(f.total),
        neto,
        notaDeCredito: esNotaDeCredito(f),
        ordenesCompra: f.ordenesCompra.map((o) => o.numero),
        asignado: r2(f.asignaciones.reduce((a, l) => a + l.importe, 0)),
        estado: estadoAsignacion(neto, f.asignaciones),
        lineas: f.asignaciones.map(({ project, ...l }) => ({ ...l, proyecto: project && [project.codigoProyecto, project.nombre].filter(Boolean).join(' · ') })),
    };
};
export type FacturaResumen = ReturnType<typeof resumir>;

export async function listarFacturas(): Promise<FacturaResumen[]> {
    const filas = await prisma.facturaConsumo.findMany({ where: { esFactura: true }, orderBy: { fechaEmision: 'desc' }, select: FACTURA });
    return filas.map(resumir);
}

/** Cuántas facturas faltan asignar y por cuánto. null si la migración todavía no se aplicó. */
export async function facturasPendientes(): Promise<{ cantidad: number; importe: number } | null> {
    try {
        const filas = await prisma.facturaConsumo.findMany({
            where: { esFactura: true, asignaciones: { none: {} } },
            select: { tipoComprobante: true, letraComprobante: true, iva21: true, iva10_5: true, iva27: true, percepcionesIva: true, percepcionesIibb: true, total: true },
        });
        return { cantidad: filas.length, importe: r2(filas.reduce((a, f) => a + importeConSigno(f, netoFactura(f)), 0)) };
    } catch (e) {
        if (esTablaFaltante(e)) return null;
        throw e;
    }
}

async function buscarFactura(id: string) {
    const f = await prisma.facturaConsumo.findUnique({ where: { id }, select: FACTURA });
    if (!f) throw new ErrorNegocio('Factura no encontrada', 404);
    return f;
}

/** La factura con su reparto y los proyectos a los que se puede asignar. */
export async function detalleFactura(id: string) {
    const [f, proyectos] = await Promise.all([
        buscarFactura(id),
        prisma.project.findMany({ where: { estado: { not: 'archivado' } }, orderBy: { nombre: 'asc' }, select: { id: true, codigoProyecto: true, nombre: true, cliente: true, client: { select: { nombre: true } } } }),
    ]);
    return {
        factura: resumir(f),
        proyectos: proyectos.map((p) => ({ id: p.id, nombre: [p.codigoProyecto, p.nombre].filter(Boolean).join(' · '), extra: p.client?.nombre ?? p.cliente ?? null })),
    };
}
export type DetalleFactura = Awaited<ReturnType<typeof detalleFactura>>;

/** Lo que ya está contado en un proyecto y la factura podría respaldar, con lo que facturaron las demás. */
export async function destinosDeFactura(facturaId: string, projectId: string) {
    const [f, project] = await Promise.all([
        buscarFactura(facturaId),
        prisma.project.findUnique({ where: { id: projectId }, select: { id: true, clientId: true, estado: true } }),
    ]);
    if (!project) throw new ErrorNegocio('Proyecto no encontrado', 404);
    const c = await cuentaDeProyecto(project);
    const otras = (c.facturas ?? []).filter((a) => a.modo === 'respalda' && a.facturaId !== facturaId);
    const facturado = (filas: typeof otras) => r2(filas.reduce((a, x) => a + x.importe, 0));
    const cargas = (c.cargas ?? []).map((x) => {
        const deOtras = otras.filter((a) => a.proyectoCostoId === x.id);
        return { id: x.id, rubro: x.rubro, descripcion: x.descripcion, fecha: x.fecha, enCurso: x.enCurso, total: x.total, facturado: facturado(deOtras), conFactura: deOtras.length > 0, comprobante: x.comprobante, proveedorId: x.recurso?.proveedorId ?? null };
    });
    return {
        cargas,
        viajes: c.viajes.map((v) => ({ id: v.id, codigo: v.codigo, motivo: v.motivo, total: v.total, facturado: facturado(otras.filter((a) => a.viajeId === v.id)) })),
        materiales: { total: c.mat.costo, facturado: facturado(otras.filter((a) => a.rubro === 'materiales')) },
        sugerido: sugerirDestino(
            { proveedorId: f.proveedorId, numeroComprobante: f.numeroComprobante, neto: netoFactura(f), conOrdenDeCompra: f.ordenesCompra.length > 0 },
            cargas, c.viajes,
        ),
    };
}
export type DestinosFactura = Awaited<ReturnType<typeof destinosDeFactura>>;

type Lineas = z.infer<typeof asignacionFacturaSchema>['lineas'];

/** Reemplaza el reparto de la factura. La suma no puede pasar lo que cuesta. */
export async function asignarFactura(facturaId: string, lineas: Lineas, usuario: UsuarioSesion) {
    const { antes, despues, numero } = await prisma.$transaction(async (tx) => {
        // Dos personas repartiendo la misma factura a la vez la asignarían dos veces
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`factura:${facturaId}`}))`;
        const f = await tx.facturaConsumo.findUnique({ where: { id: facturaId }, select: FACTURA });
        if (!f) throw new ErrorNegocio('Factura no encontrada', 404);
        if (lineas.length && f.moneda !== 'ARS') throw new ErrorNegocio(`La factura está en ${f.moneda} y los costos van en pesos. Cargala como costo del proyecto con su importe en pesos.`, 409);
        const neto = netoFactura(f);
        const asignado = r2(lineas.reduce((a, l) => a + l.importe, 0));
        if (asignado > neto + 0.01) throw new ErrorNegocio('Lo asignado supera el importe de la factura sin IVA');

        const ids = (xs: (string | null)[]) => Array.from(new Set(xs.filter((x): x is string => Boolean(x))));
        const filas = lineas.map((l, orden) => ({
            facturaId, orden, modo: l.modo, importe: r2(l.importe),
            projectId: l.modo === 'general' ? null : l.projectId,
            rubro: l.modo === 'suma' ? l.rubro : l.modo === 'respalda' && l.respalda.tipo === 'materiales' ? 'materiales' : null,
            proyectoCostoId: l.modo === 'respalda' && l.respalda.tipo === 'carga' ? l.respalda.id : null,
            viajeId: l.modo === 'respalda' && l.respalda.tipo === 'viaje' ? l.respalda.id : null,
            creadoPorId: usuario.id, creadoPorNombre: usuario.nombre,
        }));
        const [proyectos, costos, viajes] = await Promise.all([
            tx.project.findMany({ where: { id: { in: ids(filas.map((x) => x.projectId)) } }, select: { id: true } }),
            tx.proyectoCosto.findMany({ where: { id: { in: ids(filas.map((x) => x.proyectoCostoId)) } }, select: { id: true, projectId: true } }),
            tx.viaje.findMany({ where: { id: { in: ids(filas.map((x) => x.viajeId)) } }, select: { id: true, projectId: true } }),
        ]);
        for (const x of filas) {
            if (x.projectId && !proyectos.some((p) => p.id === x.projectId)) throw new ErrorNegocio('Proyecto no encontrado', 404);
            if (x.proyectoCostoId && !costos.some((c) => c.id === x.proyectoCostoId && c.projectId === x.projectId)) throw new ErrorNegocio('Ese costo ya no está en el proyecto', 409);
            if (x.viajeId && !viajes.some((v) => v.id === x.viajeId && v.projectId === x.projectId)) throw new ErrorNegocio('Ese viaje ya no está en el proyecto', 409);
        }
        await tx.facturaAsignacion.deleteMany({ where: { facturaId } });
        if (filas.length) await tx.facturaAsignacion.createMany({ data: filas });
        return { antes: f.asignaciones, despues: filas, numero: numeroFactura(f) };
    });
    await logAudit({
        userId: usuario.id, userName: usuario.nombre, action: 'UPDATE', entity: 'FACTURA_ASIGNACION', entityId: facturaId,
        oldValue: antes, newValue: despues, metadata: { factura: numero },
    } as Parameters<typeof logAudit>[0]);
}

/** Corrige un costo cargado para que valga lo que se facturó. La cantidad no cambia. */
export async function usarLoFacturado(projectId: string, costoId: string, usuario: UsuarioSesion) {
    const costo = await prisma.proyectoCosto.findFirst({ where: { id: costoId, projectId } });
    if (!costo) throw new ErrorNegocio('Ese costo ya no existe', 404);
    if (costo.enCurso) throw new ErrorNegocio('Sigue en uso: cargale primero la fecha de fin', 409);
    const filas = await prisma.facturaAsignacion.findMany({ where: { proyectoCostoId: costoId }, select: { importe: true, factura: { select: { tipoComprobante: true } } } });
    const facturado = r2(filas.reduce((a, f) => a + importeConSigno(f.factura, f.importe), 0));
    if (!(facturado > 0) || !(costo.cantidad > 0)) throw new ErrorNegocio('Este costo no tiene un importe facturado', 409);
    const costoUnitario = facturado / costo.cantidad;
    await prisma.proyectoCosto.update({ where: { id: costoId }, data: { costoUnitario } });
    await logAudit({
        userId: usuario.id, userName: usuario.nombre, action: 'UPDATE', entity: 'PROYECTO_COSTO', entityId: costoId,
        oldValue: { costoUnitario: costo.costoUnitario }, newValue: { costoUnitario }, metadata: { projectId, facturado },
    } as Parameters<typeof logAudit>[0]);
}
