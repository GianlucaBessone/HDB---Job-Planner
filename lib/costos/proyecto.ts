/**
 * La cuenta de cada proyecto: lo que se cobra contra lo que cuesta, rubro por rubro y sin IVA. Se calcula por lote, así
 * la ficha de un proyecto y el panel gerencial dan siempre los mismos números.
 *
 * Nada se carga dos veces: las horas salen del registro de tiempos, los viajes de Viajes y viáticos, los materiales
 * de la provisión y de las órdenes de trabajo (a costo de proveedor) y lo demás de los costos cargados en el proyecto. Las facturas asignadas solo
 * suman si nadie había cargado ese costo; si respaldan algo ya contado, se contrastan (lib/costos/facturas.ts).
 * Quien llama filtra el costo de mano de obra según los permisos.
 */
import { prisma } from '@/lib/prisma';
import { esTablaFaltante } from '@/lib/presupuestosServicio/sesion';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { kmTotales, montoAprobadoGasto, toISODate } from '@/lib/viajes';
import { r2 } from '@/lib/manoObra/costo';
import { manoObraDeProyectos } from '@/lib/manoObra/proyecto';
import { RUBROS_COSTO, RUBRO_LABEL, armarCuenta, costoMaterialEn, valorizarCarga, type FilaCuenta } from '@/lib/costos/calculo';
import { contrastarFacturas, contrastesDe, importeConSigno, posiblesRepetidas } from '@/lib/costos/facturas';
import { numeroFactura } from '@/lib/comprasTipos';
import { productosPorCodigo, type ProductoCosto } from '@/lib/costos/materiales';
import { previstosDeProyectos, type Previsto } from '@/lib/presupuestosServicio/costoPrevisto';

export interface ProyectoCuenta { id: string; clientId: string | null; estado: string }

const agrupar = <T>(filas: T[], clave: (f: T) => string) => {
    const m = new Map<string, T[]>();
    for (const f of filas) {
        const lista = m.get(clave(f));
        if (lista) lista.push(f);
        else m.set(clave(f), [f]);
    }
    return m;
};

// ── Materiales ─────────────────────────────────────────────────────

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

/** Proyectos cuya lista de precios trae el IVA incluido: la del proyecto, si no la del cliente, si no la predeterminada. */
async function proyectosConIva(projects: ProyectoCuenta[]): Promise<Set<string>> {
    const [propias, delCliente, predeterminada] = await Promise.all([
        prisma.project.findMany({ where: { id: { in: projects.map((p) => p.id) }, listaPrecioId: { not: null } }, select: { id: true, listaPrecio: { select: { ivaDiscriminado: true } } } }),
        prisma.hdbClient.findMany({
            where: { id: { in: Array.from(new Set(projects.flatMap((p) => p.clientId ?? []))) }, listaPrecio: { activo: true } },
            select: { id: true, listaPrecio: { select: { ivaDiscriminado: true } } },
        }),
        prisma.listaPrecio.findFirst({ where: { esPredeterminada: true, activo: true }, select: { ivaDiscriminado: true } }),
    ]);
    const proyecto = new Map(propias.map((p) => [p.id, p.listaPrecio]));
    const cliente = new Map(delCliente.map((c) => [c.id, c.listaPrecio]));
    return new Set(projects.filter((p) => {
        const lista = proyecto.get(p.id) ?? cliente.get(p.clientId ?? '') ?? predeterminada;
        return Boolean(lista && !lista.ivaDiscriminado);
    }).map((p) => p.id));
}

const leerMateriales = (projectIds: string[]) => prisma.materialProyecto.findMany({
    where: { proyectoId: { in: projectIds } },
    include: { usos: true, devoluciones: { select: { estado: true } } },
});

const leerMaterialesOt = async (projectIds: string[]) => (await prisma.otCicloMaterial.findMany({
    where: { ciclo: { ordenTrabajo: { proyectoId: { in: projectIds } } } },
    orderBy: { createdAt: 'asc' },
    select: {
        id: true, materialSource: true, materialCodigo: true, descripcion: true, cantidad: true, importeTotal: true, createdAt: true,
        ciclo: { select: { ordenTrabajo: { select: { numeroOT: true, proyectoId: true } } } },
    },
})).map(({ ciclo, ...m }) => ({ ...m, numeroOT: ciclo.ordenTrabajo.numeroOT, proyectoId: ciclo.ordenTrabajo.proyectoId, codigo: m.materialSource === 'MANUAL' ? null : m.materialCodigo }));

/** Material cargado en una orden de trabajo: se cobra en la orden y sale del depósito aparte de la provisión. */
export interface MaterialOtCuenta { id: string; orden: string; clave: string; codigo: string | null; name: string; cantidad: number; venta: number; costoUnitario: number | null; costoTotal: number | null; origenCosto: 'manual' | 'catalogo' | null; aproximado: boolean }

async function materialesDeProyectos(projects: ProyectoCuenta[]) {
    const ids = projects.map((p) => p.id);
    const [filas, deOt, conIva, manuales] = await Promise.all([
        leerMateriales(ids),
        leerMaterialesOt(ids),
        proyectosConIva(projects),
        prisma.proyectoMaterialCosto.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, clave: true, costoUnitario: true } }).catch((e) => {
            if (esTablaFaltante(e)) return [];
            throw e;
        }),
    ]);
    const productos = await productosPorCodigo(Array.from(new Set([...filas, ...deOt].flatMap((m) => m.codigo ?? []))));
    const porProyecto = agrupar(filas, (m) => m.proyectoId);
    const otPorProyecto = agrupar(deOt, (m) => m.proyectoId);
    const manualesPorProyecto = agrupar(manuales, (m) => m.projectId);
    return (id: string) => calcularMateriales(
        porProyecto.get(id) ?? [],
        otPorProyecto.get(id) ?? [],
        productos,
        new Map((manualesPorProyecto.get(id) ?? []).map((m): [string, number] => [m.clave, m.costoUnitario])),
        conIva.has(id)
    );
}

function calcularMateriales(filas: Awaited<ReturnType<typeof leerMateriales>>, deOt: Awaited<ReturnType<typeof leerMaterialesOt>>, productos: Map<string, ProductoCosto>, manual: Map<string, number>, preciosConIva: boolean) {
    type Acum = MaterialProyectoCuenta & { sinCosto: number };
    const grupos = new Map<string, Acum>();
    const costoDe = (codigo: string | null, clave: string, cargado: Date) => {
        const aMano = manual.get(clave);
        const producto = codigo ? productos.get(codigo) : undefined;
        const c = aMano !== undefined ? { costo: aMano, aproximado: false }
            : producto ? costoMaterialEn(producto.costo, producto.cambios, cargado.toISOString()) : { costo: null, aproximado: false };
        return { ...c, origen: aMano !== undefined ? 'manual' as const : 'catalogo' as const };
    };
    const sinIva = (importe: number, codigo: string | null) => r2(preciosConIva ? importe / (1 + ((codigo && productos.get(codigo)?.iva) || 21) / 100) : importe);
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
        const c = costoDe(m.codigo, clave, m.createdAt);
        if (c.costo === null) g.sinCosto += cantidad;
        else {
            g.costoTotal! += cantidad * c.costo;
            g.origenCosto = c.origen;
            if (c.aproximado) g.aproximado = true;
        }
    }
    const materiales = Array.from(grupos.values()).map(({ sinCosto, ...g }) => {
        const subtotal = g.cantidad * g.precioUnitario;
        const completo = sinCosto === 0;
        return {
            ...g,
            cantidad: r2(g.cantidad),
            subtotal: r2(subtotal),
            ventaNeta: sinIva(subtotal, g.codigo),
            costoTotal: completo ? r2(g.costoTotal!) : null,
            costoUnitario: completo ? r2(g.costoTotal! / g.cantidad) : null,
            origenCosto: completo ? g.origenCosto : null,
        };
    }).sort((a, b) => {
        if (a.codigo && b.codigo) return a.codigo.localeCompare(b.codigo, undefined, { numeric: true });
        if (a.codigo || b.codigo) return a.codigo ? -1 : 1;
        return a.name.localeCompare(b.name);
    });
    const materialesOt = deOt.map((m): MaterialOtCuenta => {
        const clave = m.codigo || m.descripcion;
        const c = costoDe(m.codigo, clave, m.createdAt);
        return {
            id: m.id, orden: m.numeroOT, clave, codigo: m.codigo, name: m.descripcion, cantidad: r2(m.cantidad), venta: sinIva(m.importeTotal, m.codigo),
            costoUnitario: c.costo, costoTotal: c.costo === null ? null : r2(c.costo * m.cantidad), origenCosto: c.costo === null ? null : c.origen, aproximado: c.aproximado,
        };
    });
    const todos = [...materiales, ...materialesOt];
    return {
        materiales,
        materialesOt,
        preciosConIva,
        venta: r2(materiales.reduce((a, m) => a + m.ventaNeta, 0) + materialesOt.reduce((a, m) => a + m.venta, 0)),
        costo: r2(todos.reduce((a, m) => a + (m.costoTotal ?? 0), 0)),
        sinCosto: todos.filter((m) => m.costoTotal === null).length,
        aproximados: todos.filter((m) => m.aproximado).length,
        devolucionesPendientes: filas.some((m) => m.devoluciones.some((d) => d.estado === 'pendiente' || d.estado === 'delegacion_pendiente')),
    };
}

// ── Viajes ─────────────────────────────────────────────────────────

/** Gastos de los viajes de los proyectos: lo aprobado en la rendición o, si falta rendir, lo cargado. */
async function viajesDeProyectos(projectIds: string[]) {
    const viajes = await prisma.viaje.findMany({
        where: { projectId: { in: projectIds } },
        orderBy: { fechaInicio: 'asc' },
        select: {
            projectId: true,
            id: true, codigo: true, motivo: true, estado: true, fechaInicio: true, fechaFin: true, kmIda: true, idaYVuelta: true,
            gastos: { select: { monto: true, medioPago: true, alcance: true, categoria: true, estadoVerificacion: true, montoAprobado: true, numeroComprobante: true } },
        },
    });
    const calculados = viajes.map((v) => {
        const suma = (gs: typeof v.gastos) => r2(gs.reduce((a, g) => a + montoAprobadoGasto(g), 0));
        return {
            projectId: v.projectId!, id: v.id, codigo: v.codigo, motivo: v.motivo, estado: v.estado,
            fechaInicio: toISODate(v.fechaInicio), fechaFin: toISODate(v.fechaFin),
            km: v.kmIda ? r2(kmTotales(v.kmIda, v.idaYVuelta)) : null,
            total: suma(v.gastos),
            combustible: suma(v.gastos.filter((g) => g.categoria === 'combustible')),
            comprobantes: v.gastos.flatMap((g) => g.numeroComprobante ?? []),
        };
    }).filter((v) => v.estado !== 'cancelado' || v.total > 0);
    return agrupar(calculados, (v) => v.projectId);
}

// ── Costos cargados ────────────────────────────────────────────────

/** null si la migración de la fase 2 todavía no se aplicó. */
async function cargasDeProyectos(projectIds: string[], hoy: string) {
    try {
        const filas = await prisma.proyectoCosto.findMany({
            where: { projectId: { in: projectIds } },
            orderBy: [{ fecha: 'desc' }, { createdAt: 'desc' }],
            include: { recurso: { select: { nombre: true, identificacion: true, propiedad: true, proveedorId: true } } },
        });
        return agrupar(filas.map((c) => ({
            projectId: c.projectId, id: c.id, rubro: c.rubro, recursoId: c.recursoId, recurso: c.recurso, descripcion: c.descripcion, fecha: c.fecha, fechaHasta: c.fechaHasta,
            enCurso: c.enCurso, unidad: c.unidad, costoUnitario: c.costoUnitario, comprobante: c.comprobante, observaciones: c.observaciones,
            creadoPorNombre: c.creadoPorNombre, ...valorizarCarga(c, hoy),
        })), (c) => c.projectId);
    } catch (e) {
        if (esTablaFaltante(e)) return null;
        throw e;
    }
}

// ── Facturas de proveedores ────────────────────────────────────────

/** null si la migración de la fase 5 todavía no se aplicó. */
async function facturasDeProyectos(projectIds: string[]) {
    try {
        const filas = await prisma.facturaAsignacion.findMany({
            where: { projectId: { in: projectIds } },
            orderBy: [{ factura: { fechaEmision: 'desc' } }, { orden: 'asc' }],
            include: {
                factura: {
                    select: {
                        fechaEmision: true, proveedorId: true, tipoComprobante: true, letraComprobante: true, puntoVenta: true, numeroComprobante: true,
                        proveedor: { select: { razonSocial: true } },
                    },
                },
            },
        });
        return agrupar(filas.map(({ factura: f, ...a }) => ({
            projectId: a.projectId!, id: a.id, facturaId: a.facturaId, numero: numeroFactura(f), numeroComprobante: f.numeroComprobante,
            proveedorId: f.proveedorId, proveedor: f.proveedor.razonSocial, fecha: toISODate(f.fechaEmision),
            modo: a.modo, rubro: a.rubro, proyectoCostoId: a.proyectoCostoId, viajeId: a.viajeId, importe: r2(importeConSigno(f, a.importe)),
        })), (a) => a.projectId);
    } catch (e) {
        if (esTablaFaltante(e)) return null;
        throw e;
    }
}

// ── Cuenta ─────────────────────────────────────────────────────────

export async function cuentasDeProyectos(projects: ProyectoCuenta[]): Promise<Map<string, CuentaProyecto>> {
    const hoy = hoyArgentina();
    const ids = projects.map((p) => p.id);
    const [mo, mat, viajes, cargas, previstos, facturas] = await Promise.all([
        manoObraDeProyectos(projects), materialesDeProyectos(projects), viajesDeProyectos(ids), cargasDeProyectos(ids, hoy), previstosDeProyectos(ids), facturasDeProyectos(ids),
    ]);
    return new Map(projects.map((p): [string, CuentaProyecto] => [
        p.id,
        calcularCuenta(p, hoy, mo.get(p.id)!, mat(p.id), viajes.get(p.id) ?? [], cargas && (cargas.get(p.id) ?? []), previstos.get(p.id) ?? null, facturas && (facturas.get(p.id) ?? [])),
    ]));
}

export const cuentaDeProyecto = async (project: ProyectoCuenta): Promise<CuentaProyecto> => (await cuentasDeProyectos([project])).get(project.id)!;

type Valor<T> = T extends Map<string, infer V> ? V : never;
type ManoObra = Valor<Awaited<ReturnType<typeof manoObraDeProyectos>>>;
type Viajes = Valor<Awaited<ReturnType<typeof viajesDeProyectos>>>;
type Cargas = Valor<NonNullable<Awaited<ReturnType<typeof cargasDeProyectos>>>>;
type Facturas = Valor<NonNullable<Awaited<ReturnType<typeof facturasDeProyectos>>>>;
export type CuentaProyecto = ReturnType<typeof calcularCuenta>;

/** `cargas` o `facturas` en null: la migración de la fase 2 o la 5 todavía no se aplicó. */
function calcularCuenta(project: ProyectoCuenta, hoy: string, mo: ManoObra, mat: ReturnType<typeof calcularMateriales>, viajes: Viajes, cargas: Cargas | null, previsto: Previsto | null, facturas: Facturas | null) {
    const totalViajes = r2(viajes.reduce((a, v) => a + v.total, 0));
    const porRubro = (rubro: string) => (cargas ?? []).filter((c) => c.rubro === rubro).reduce((a, c) => a + c.total, 0);
    const finalizado = project.estado === 'finalizado';

    const asignadas = facturas ?? [];
    const sumadas = asignadas.filter((f) => f.modo === 'suma');
    const facturado = (rubro: string) => sumadas.filter((f) => f.rubro === rubro).reduce((a, f) => a + f.importe, 0);
    const contraste = contrastarFacturas(asignadas, cargas ?? [], viajes, mat.costo);
    // El viaje o el costo que respaldaba se movió a otro proyecto o se canceló
    const sueltas = asignadas.filter((f) => (f.viajeId && !contraste.viajes[f.viajeId]) || (f.proyectoCostoId && !contraste.cargas[f.proyectoCostoId]));

    const rubros = RUBROS_COSTO.map((r) => ({ id: r, costo: r2(porRubro(r) + (r === 'viatico' ? totalViajes : 0) + facturado(r)) }));
    const filas = (veManoObra: boolean): FilaCuenta[] => [
        { id: 'mano_obra', label: 'Mano de obra', venta: mo.venta, costo: veManoObra ? mo.costo.total : null, previsto: previsto && (veManoObra ? previsto.manoObra.costo : null) },
        // Con presupuesto aceptado la venta es la cotizada, no lo que se usó
        { id: 'materiales', label: 'Materiales', venta: mo.presupuesto ? mo.presupuesto.materiales : mat.venta, costo: r2(mat.costo + facturado('materiales')), previsto: previsto && previsto.materiales.costo },
        ...rubros.map((r) => ({ ...r, label: RUBRO_LABEL[r.id], venta: mo.presupuesto?.rubros[r.id] || null, previsto: previsto && previsto.adicionales.porRubro[r.id] })),
    ];

    return {
        hoy, mo, mat, viajes, cargas, facturas, contraste, finalizado,
        cuenta: (veManoObra: boolean) => armarCuenta(filas(veManoObra), previsto !== null),
        /** Lo que le falta al costo previsto del presupuesto. null si el proyecto no viene de uno. */
        faltantesPrevisto: previsto && {
            horasSinCosto: previsto.manoObra.horasSinCosto,
            materialesSinCosto: previsto.materiales.sinCosto,
            adicionalesSinCosto: previsto.adicionales.sinCosto,
        },
        /** Datos que faltan o conviene revisar para que la cuenta sea confiable. */
        faltantes: {
            horasSinCosto: mo.costo.horasSinCosto,
            horasSinOrden: mo.ordenes?.horasSinElegir ?? 0,
            horasAMano: mo.ordenes?.horasAMano ?? 0,
            materialesSinCosto: mat.sinCosto,
            materialesAproximados: mat.aproximados,
            viajesSinRendir: viajes.filter((v) => v.estado !== 'cerrado' && v.estado !== 'cancelado').length,
            alquileresAbiertos: finalizado ? (cargas ?? []).filter((c) => c.enCurso).length : 0,
            /** Rubros cotizados o previstos que todavía no tienen ningún costo cargado. */
            rubrosSinCargar: previsto ? rubros.filter((r) => !r.costo && (previsto.adicionales.porRubro[r.id] > 0 || (mo.presupuesto?.rubros[r.id] ?? 0) > 0)).map((r) => RUBRO_LABEL[r.id]) : [],
            /** Combustible de los viajes, si además hay vehículos cargados: el costo por km puede incluirlo. */
            combustibleRepetido: porRubro('vehiculo') > 0 ? r2(viajes.reduce((a, v) => a + v.combustible, 0)) : 0,
            /** Lo cargado es menos que lo facturado: el costo real es mayor. */
            facturasDeMas: contrastesDe(contraste).filter((c) => c.estado === 'de_mas').length,
            /** Sumadas como costo nuevo, pero se parecen a algo ya contado. */
            facturasRepetidas: posiblesRepetidas(
                sumadas.filter((f) => f.importe > 0),
                (cargas ?? []).map((c) => ({ id: c.id, comprobante: c.comprobante, proveedorId: c.recurso?.proveedorId ?? null })),
                viajes.flatMap((v) => v.comprobantes),
                new Set(Object.keys(contraste.cargas)),
            ),
            facturasSueltas: sueltas.length,
        },
    };
}
