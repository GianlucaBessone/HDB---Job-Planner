/** Vehículos y equipos con su costo por fecha, y las cargas de costos a un proyecto. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { ErrorNegocio, esTablaFaltante, type UsuarioSesion } from '@/lib/presupuestosServicio/sesion';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { vigenteEn } from '@/lib/manoObra/costo';
import { admiteEnCurso } from '@/lib/costos/calculo';

const noExiste = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025';

function auditar(usuario: UsuarioSesion, action: 'CREATE' | 'UPDATE' | 'DELETE', entity: string, entityId: string, d: { oldValue?: unknown; newValue?: unknown; metadata?: Record<string, unknown> }) {
    return logAudit({ userId: usuario.id, userName: usuario.nombre, action, entity, entityId, ...d } as Parameters<typeof logAudit>[0]);
}

// ── Vehículos y equipos ────────────────────────────────────────────

export async function listarRecursos() {
    const hoy = hoyArgentina();
    const filas = await prisma.recursoCosto.findMany({
        orderBy: [{ clase: 'desc' }, { nombre: 'asc' }],
        include: {
            proveedor: { select: { id: true, razonSocial: true } },
            costos: { orderBy: { vigenteDesde: 'desc' }, select: { id: true, vigenteDesde: true, costo: true, creadoPorNombre: true } },
        },
    });
    return {
        hoy,
        recursos: filas.map((r) => ({
            id: r.id, nombre: r.nombre, clase: r.clase, propiedad: r.propiedad, identificacion: r.identificacion, unidad: r.unidad,
            proveedor: r.proveedor, activo: r.activo, observaciones: r.observaciones,
            costo: vigenteEn(r.costos, hoy)?.costo ?? null,
            historial: r.costos,
        })),
    };
}

export interface RecursoInput {
    nombre: string;
    clase: string;
    propiedad: string;
    identificacion: string | null;
    unidad: string;
    proveedorId: string | null;
    observaciones: string | null;
}

async function validarProveedor(id: string | null) {
    if (id && !(await prisma.proveedorVentas.findUnique({ where: { id }, select: { id: true } }))) throw new ErrorNegocio('Proveedor no encontrado', 404);
}

export async function crearRecurso(d: RecursoInput & { costo: number | null; vigenteDesde: string }, usuario: UsuarioSesion) {
    await validarProveedor(d.proveedorId);
    const { costo, vigenteDesde, ...datos } = d;
    const r = await prisma.recursoCosto.create({
        data: { ...datos, creadoPorNombre: usuario.nombre, ...(costo !== null ? { costos: { create: { vigenteDesde, costo, creadoPorNombre: usuario.nombre } } } : {}) },
        select: { id: true },
    });
    await auditar(usuario, 'CREATE', 'RECURSO_COSTO', r.id, { newValue: d });
    return r;
}

export async function editarRecurso(id: string, d: Partial<RecursoInput> & { activo?: boolean }, usuario: UsuarioSesion) {
    const antes = await prisma.recursoCosto.findUnique({ where: { id }, include: { _count: { select: { costos: true } } } });
    if (!antes) throw new ErrorNegocio('Vehículo o equipo no encontrado', 404);
    // El costo cargado es "por km" o "por día": cambiar la unidad lo volvería otro número
    if (d.unidad && d.unidad !== antes.unidad && antes._count.costos > 0) {
        throw new ErrorNegocio('Ya tiene costos cargados con esa unidad. Desactivalo y creá uno nuevo con la otra.', 409);
    }
    if (d.proveedorId !== undefined) await validarProveedor(d.proveedorId);
    await prisma.recursoCosto.update({ where: { id }, data: d });
    const { _count, ...oldValue } = antes;
    await auditar(usuario, 'UPDATE', 'RECURSO_COSTO', id, { oldValue, newValue: d });
}

export async function guardarCostoRecurso(recursoId: string, d: { costo: number; vigenteDesde: string }, usuario: UsuarioSesion) {
    const r = await prisma.recursoCosto.findUnique({ where: { id: recursoId }, select: { nombre: true } });
    if (!r) throw new ErrorNegocio('Vehículo o equipo no encontrado', 404);
    await prisma.recursoCostoVigencia.upsert({
        where: { recursoId_vigenteDesde: { recursoId, vigenteDesde: d.vigenteDesde } },
        create: { recursoId, ...d, creadoPorNombre: usuario.nombre },
        update: { costo: d.costo, creadoPorNombre: usuario.nombre },
    });
    await auditar(usuario, 'UPDATE', 'RECURSO_COSTO', recursoId, { newValue: d, metadata: { recurso: r.nombre } });
}

export async function borrarCostoRecurso(recursoId: string, id: string, usuario: UsuarioSesion) {
    const { count } = await prisma.recursoCostoVigencia.deleteMany({ where: { id, recursoId } });
    if (!count) throw new ErrorNegocio('Ese registro ya no existe', 404);
    await auditar(usuario, 'DELETE', 'RECURSO_COSTO', recursoId, { metadata: { vigencia: id } });
}

// ── Costos cargados a un proyecto ──────────────────────────────────

export interface CostoProyectoInput {
    rubro: string;
    recursoId: string | null;
    descripcion: string;
    fecha: string;
    fechaHasta: string | null;
    enCurso: boolean;
    cantidad: number;
    unidad: string;
    costoUnitario: number;
    comprobante: string | null;
    observaciones: string | null;
}

async function normalizar(d: CostoProyectoInput): Promise<CostoProyectoInput> {
    if (d.enCurso && !admiteEnCurso(d.unidad)) throw new ErrorNegocio('Solo puede quedar en curso lo que se paga por día, semana o mes');
    if (!d.enCurso && !(d.cantidad > 0)) throw new ErrorNegocio('La cantidad tiene que ser mayor a 0');
    if (d.fechaHasta && d.fechaHasta < d.fecha) throw new ErrorNegocio('La fecha de fin es anterior a la de inicio');
    if (d.recursoId) {
        const r = await prisma.recursoCosto.findUnique({ where: { id: d.recursoId }, select: { clase: true, unidad: true } });
        if (!r) throw new ErrorNegocio('Vehículo o equipo no encontrado', 404);
        if (r.clase !== d.rubro) throw new ErrorNegocio('El rubro no corresponde a ese vehículo o equipo');
    }
    return { ...d, fechaHasta: d.enCurso ? null : d.fechaHasta, cantidad: d.unidad === 'total' ? 1 : d.enCurso ? 0 : d.cantidad };
}

export async function crearCostoProyecto(projectId: string, d: CostoProyectoInput, usuario: UsuarioSesion) {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { nombre: true } });
    if (!project) throw new ErrorNegocio('Proyecto no encontrado', 404);
    const data = await normalizar(d);
    const c = await prisma.proyectoCosto.create({ data: { ...data, projectId, creadoPorId: usuario.id, creadoPorNombre: usuario.nombre }, select: { id: true } });
    await auditar(usuario, 'CREATE', 'PROYECTO_COSTO', c.id, { newValue: data, metadata: { proyecto: project.nombre, projectId } });
    return c;
}

export async function editarCostoProyecto(projectId: string, id: string, d: CostoProyectoInput, usuario: UsuarioSesion) {
    const antes = await prisma.proyectoCosto.findFirst({ where: { id, projectId } });
    if (!antes) throw new ErrorNegocio('Ese costo ya no existe', 404);
    const data = await normalizar(d);
    await prisma.proyectoCosto.update({ where: { id }, data });
    await auditar(usuario, 'UPDATE', 'PROYECTO_COSTO', id, { oldValue: antes, newValue: data, metadata: { projectId } });
}

export async function borrarCostoProyecto(projectId: string, id: string, usuario: UsuarioSesion) {
    const antes = await prisma.proyectoCosto.findFirst({ where: { id, projectId } });
    if (!antes) throw new ErrorNegocio('Ese costo ya no existe', 404);
    const conFactura = await prisma.facturaAsignacion.count({ where: { proyectoCostoId: id } }).catch((e) => { if (esTablaFaltante(e)) return 0; throw e; });
    if (conFactura) throw new ErrorNegocio('Este costo tiene una factura asignada. Cambiá primero la asignación de la factura.', 409);
    try {
        await prisma.proyectoCosto.delete({ where: { id } });
    } catch (e) {
        if (!noExiste(e)) throw e;
    }
    await auditar(usuario, 'DELETE', 'PROYECTO_COSTO', id, { oldValue: antes, metadata: { projectId } });
}

/** Costo unitario de un material en este proyecto. null: vuelve al del catálogo. */
export async function guardarCostoMaterial(projectId: string, clave: string, costoUnitario: number | null, usuario: UsuarioSesion) {
    const material = await prisma.materialProyecto.findFirst({ where: { proyectoId: projectId, OR: [{ codigo: clave }, { nombre: clave }] }, select: { nombre: true } });
    if (!material) throw new ErrorNegocio('Ese material no está en el proyecto', 404);
    const donde = { projectId_clave: { projectId, clave } };
    const antes = await prisma.proyectoMaterialCosto.findUnique({ where: donde });
    if (costoUnitario === null) await prisma.proyectoMaterialCosto.deleteMany({ where: { projectId, clave } });
    else {
        await prisma.proyectoMaterialCosto.upsert({
            where: donde,
            create: { projectId, clave, costoUnitario, creadoPorNombre: usuario.nombre },
            update: { costoUnitario, creadoPorNombre: usuario.nombre },
        });
    }
    await auditar(usuario, 'UPDATE', 'PROYECTO_COSTO', projectId, { oldValue: antes?.costoUnitario ?? null, newValue: costoUnitario, metadata: { material: material.nombre, clave } });
}
