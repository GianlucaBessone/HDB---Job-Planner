/**
 * La cuenta de un proyecto: lo que se cobra contra lo que cuesta, rubro por rubro y sin IVA.
 *
 * Nada se carga dos veces: las horas salen del registro de tiempos, los viajes de Viajes y viáticos, los materiales
 * de la provisión (a costo de proveedor) y lo demás de los costos cargados en el proyecto.
 * Quien llama filtra el costo de mano de obra según los permisos.
 */
import { prisma } from '@/lib/prisma';
import { esTablaFaltante } from '@/lib/presupuestosServicio/sesion';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { listaParaContexto } from '@/lib/ventas/precioMaterial';
import { kmTotales, montoAprobadoGasto, toISODate } from '@/lib/viajes';
import { r2 } from '@/lib/manoObra/costo';
import { manoObraDeProyecto } from '@/lib/manoObra/proyecto';
import { RUBROS_COSTO, RUBRO_LABEL, armarCuenta, costoMaterialEn, valorizarCarga, type CambioCosto, type FilaCuenta } from '@/lib/costos/calculo';

interface ProyectoCuenta { id: string; clientId: string | null; estado: string }

// ── Materiales ─────────────────────────────────────────────────────

/** Formas de escribir un mismo código: exacto, en mayúsculas, sin ceros a la izquierda y con 5 dígitos. */
function variantes(codigo: string): string[] {
    const limpio = codigo.trim();
    const sinCeros = limpio.replace(/^0+/, '') || '0';
    return Array.from(new Set([limpio, limpio.toUpperCase(), sinCeros, sinCeros.padStart(5, '0')]));
}

interface ProductoCosto { costo: number; iva: number; cambios: CambioCosto[] }

/** Costo de proveedor y su historial para varios códigos de material. */
async function productosPorCodigo(codigos: string[]): Promise<Map<string, ProductoCosto>> {
    const res = new Map<string, ProductoCosto>();
    if (!codigos.length) return res;
    const productos = await prisma.producto.findMany({
        where: { sku: { in: Array.from(new Set(codigos.flatMap(variantes))) } },
        select: {
            sku: true,
            iva: { select: { porcentaje: true } },
            proveedores: { orderBy: [{ esPrincipal: 'desc' }, { orden: 'asc' }], take: 1, select: { costo: true } },
            historial: { where: { campo: 'costo' }, select: { createdAt: true, valorAnterior: true } },
        },
    });
    const porSku = new Map(productos.map((p) => [p.sku, p]));
    for (const c of codigos) {
        const p = variantes(c).map((v) => porSku.get(v)).find(Boolean);
        if (!p) continue;
        res.set(c, {
            costo: Number(p.proveedores[0]?.costo) || 0,
            iva: p.iva?.porcentaje ?? 21,
            cambios: p.historial.map((h) => ({ en: h.createdAt.toISOString(), anterior: Number(h.valorAnterior) || 0 })),
        });
    }
    return res;
}

export interface MaterialProyectoCuenta {
    id: string;
    name: string;
    codigo: string | null;
    unidad: string;
    cantidad: number;
    /** Tal como está guardado: con o sin IVA según la lista (`preciosConIva`). */
    precioUnitario: number;
    subtotal: number;
    ventaNeta: number;
    costoUnitario: number | null;
    costoTotal: number | null;
    origenCosto: 'manual' | 'catalogo' | null;
    aproximado: boolean;
}

async function materialesDeProyecto(project: ProyectoCuenta) {
    const [filas, lista, manuales] = await Promise.all([
        prisma.materialProyecto.findMany({ where: { proyectoId: project.id }, include: { usos: true, devoluciones: { select: { estado: true } } } }),
        listaParaContexto(prisma, { proyectoId: project.id }),
        prisma.proyectoMaterialCosto.findMany({ where: { projectId: project.id }, select: { clave: true, costoUnitario: true } }).catch((e) => {
            if (esTablaFaltante(e)) return [];
            throw e;
        }),
    ]);
    const productos = await productosPorCodigo(Array.from(new Set(filas.flatMap((m) => m.codigo ?? []))));
    const manual = new Map<string, number>(manuales.map((m): [string, number] => [m.clave, m.costoUnitario]));
    const preciosConIva = Boolean(lista && !lista.ivaDiscriminado);

    type Acum = MaterialProyectoCuenta & { sinCosto: number };
    const grupos = new Map<string, Acum>();
    for (const m of filas) {
        const cantidad = m.usos.length > 0 ? m.usos.reduce((a, u) => a + u.cantidadUtilizada, 0) : m.cantidadEntregada;
        if (!(cantidad > 0)) continue;
        const clave = m.codigo || m.nombre;
        const g: Acum = grupos.get(clave) || {
            id: m.codigo || m.id, name: m.nombre, codigo: m.codigo, unidad: m.unidad, cantidad: 0, precioUnitario: m.precioVenta || 0,
            subtotal: 0, ventaNeta: 0, costoUnitario: null, costoTotal: 0, origenCosto: null, aproximado: false, sinCosto: 0,
        };
        grupos.set(clave, g);
        g.cantidad += cantidad;
        const producto = m.codigo ? productos.get(m.codigo) : undefined;
        const aMano = manual.get(clave);
        const c = aMano !== undefined ? { costo: aMano, aproximado: false }
            : producto ? costoMaterialEn(producto.costo, producto.cambios, m.createdAt.toISOString()) : { costo: null, aproximado: false };
        if (c.costo === null) g.sinCosto += cantidad;
        else {
            g.costoTotal! += cantidad * c.costo;
            g.origenCosto = aMano !== undefined ? 'manual' : 'catalogo';
            if (c.aproximado) g.aproximado = true;
        }
    }
    const materiales = Array.from(grupos.values()).map(({ sinCosto, ...g }) => {
        const iva = (g.codigo && productos.get(g.codigo)?.iva) || 21;
        const subtotal = g.cantidad * g.precioUnitario;
        const completo = sinCosto === 0;
        return {
            ...g,
            cantidad: r2(g.cantidad),
            subtotal: r2(subtotal),
            ventaNeta: r2(preciosConIva ? subtotal / (1 + iva / 100) : subtotal),
            costoTotal: completo ? r2(g.costoTotal!) : null,
            costoUnitario: completo ? r2(g.costoTotal! / g.cantidad) : null,
            origenCosto: completo ? g.origenCosto : null,
        };
    }).sort((a, b) => {
        if (a.codigo && b.codigo) return a.codigo.localeCompare(b.codigo, undefined, { numeric: true });
        if (a.codigo || b.codigo) return a.codigo ? -1 : 1;
        return a.name.localeCompare(b.name);
    });
    return {
        materiales,
        preciosConIva,
        venta: r2(materiales.reduce((a, m) => a + m.ventaNeta, 0)),
        costo: r2(materiales.reduce((a, m) => a + (m.costoTotal ?? 0), 0)),
        sinCosto: materiales.filter((m) => m.costoTotal === null).length,
        aproximados: materiales.filter((m) => m.aproximado).length,
        devolucionesPendientes: filas.some((m) => m.devoluciones.some((d) => d.estado === 'pendiente' || d.estado === 'delegacion_pendiente')),
    };
}

// ── Viajes ─────────────────────────────────────────────────────────

/** Gastos de los viajes del proyecto: lo aprobado en la rendición o, si falta rendir, lo cargado. */
async function viajesDeProyecto(projectId: string) {
    const viajes = await prisma.viaje.findMany({
        where: { projectId },
        orderBy: { fechaInicio: 'asc' },
        select: {
            id: true, codigo: true, motivo: true, estado: true, fechaInicio: true, fechaFin: true, kmIda: true, idaYVuelta: true,
            gastos: { select: { monto: true, medioPago: true, alcance: true, categoria: true, estadoVerificacion: true, montoAprobado: true } },
        },
    });
    return viajes.map((v) => {
        const suma = (gs: typeof v.gastos) => r2(gs.reduce((a, g) => a + montoAprobadoGasto(g), 0));
        return {
            id: v.id, codigo: v.codigo, motivo: v.motivo, estado: v.estado,
            fechaInicio: toISODate(v.fechaInicio), fechaFin: toISODate(v.fechaFin),
            km: v.kmIda ? r2(kmTotales(v.kmIda, v.idaYVuelta)) : null,
            total: suma(v.gastos),
            combustible: suma(v.gastos.filter((g) => g.categoria === 'combustible')),
        };
    }).filter((v) => v.estado !== 'cancelado' || v.total > 0);
}

// ── Costos cargados ────────────────────────────────────────────────

/** null si la migración de la fase 2 todavía no se aplicó. */
async function cargasDeProyecto(projectId: string, hoy: string) {
    try {
        const filas = await prisma.proyectoCosto.findMany({
            where: { projectId },
            orderBy: [{ fecha: 'desc' }, { createdAt: 'desc' }],
            include: { recurso: { select: { nombre: true, identificacion: true, propiedad: true } } },
        });
        return filas.map((c) => ({
            id: c.id, rubro: c.rubro, recursoId: c.recursoId, recurso: c.recurso, descripcion: c.descripcion, fecha: c.fecha, fechaHasta: c.fechaHasta,
            enCurso: c.enCurso, unidad: c.unidad, costoUnitario: c.costoUnitario, comprobante: c.comprobante, observaciones: c.observaciones,
            creadoPorNombre: c.creadoPorNombre, ...valorizarCarga(c, hoy),
        }));
    } catch (e) {
        if (esTablaFaltante(e)) return null;
        throw e;
    }
}

// ── Cuenta ─────────────────────────────────────────────────────────

export async function cuentaDeProyecto(project: ProyectoCuenta) {
    const hoy = hoyArgentina();
    const [mo, mat, viajes, cargas] = await Promise.all([
        manoObraDeProyecto(project), materialesDeProyecto(project), viajesDeProyecto(project.id), cargasDeProyecto(project.id, hoy),
    ]);
    const totalViajes = r2(viajes.reduce((a, v) => a + v.total, 0));
    const porRubro = (rubro: string) => (cargas ?? []).filter((c) => c.rubro === rubro).reduce((a, c) => a + c.total, 0);
    const finalizado = project.estado === 'finalizado';

    const filas = (veManoObra: boolean): FilaCuenta[] => [
        { id: 'mano_obra', label: 'Mano de obra', venta: mo.venta, costo: veManoObra ? mo.costo.total : null },
        // Con presupuesto aceptado la venta es la cotizada, no lo que se usó
        { id: 'materiales', label: 'Materiales', venta: mo.presupuesto ? mo.presupuesto.materiales : mat.venta, costo: mat.costo },
        ...RUBROS_COSTO.map((r) => ({ id: r, label: RUBRO_LABEL[r], venta: null, costo: r2(porRubro(r) + (r === 'viatico' ? totalViajes : 0)) })),
    ];

    return {
        hoy, mo, mat, viajes, cargas, finalizado,
        cuenta: (veManoObra: boolean) => armarCuenta(filas(veManoObra)),
        /** Datos que faltan o conviene revisar para que la cuenta sea confiable. */
        faltantes: {
            horasSinCosto: mo.costo.horasSinCosto,
            materialesSinCosto: mat.sinCosto,
            materialesAproximados: mat.aproximados,
            viajesSinRendir: viajes.filter((v) => v.estado !== 'cerrado' && v.estado !== 'cancelado').length,
            alquileresAbiertos: finalizado ? (cargas ?? []).filter((c) => c.enCurso).length : 0,
            /** Combustible de los viajes, si además hay vehículos cargados: el costo por km puede incluirlo. */
            combustibleRepetido: porRubro('vehiculo') > 0 ? r2(viajes.reduce((a, v) => a + v.combustible, 0)) : 0,
        },
    };
}
