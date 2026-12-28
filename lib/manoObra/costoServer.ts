/**
 * Costos de mano de obra en la base: lectura para calcular (lib/manoObra/costo.ts) y altas con vigencia.
 *
 * Los importes son información de sueldos: las rutas que los devuelven exigen `mano_obra.costos_ver` y la auditoría
 * registra quién cambió qué y desde cuándo, sin el importe (la ve más gente). El historial de importes son las filas
 * con vigencia de cada tabla.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { ErrorNegocio, esTablaFaltante, type UsuarioSesion } from '@/lib/presupuestosServicio/sesion';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { r2, vigenteEn, type TablaCostos } from '@/lib/manoObra/costo';

type Db = Prisma.TransactionClient | typeof prisma;

/** Vigencia de la posición que ya tenía la persona al registrar su primer cambio. */
export const DESDE_SIEMPRE = '2000-01-01';

const agrupar = <T, K extends string>(filas: T[], clave: (f: T) => K) => {
    const m = new Map<K, T[]>();
    for (const f of filas) m.set(clave(f), [...(m.get(clave(f)) || []), f]);
    return m;
};

export interface DestinoCosto { clientId?: string | null; projectId?: string | null }

/**
 * Todo lo que hace falta para costear a varias personas en varios proyectos o clientes, en una sola pasada. Devuelve la
 * tabla de cada destino (con sus recargos), o null si la migración todavía no se aplicó.
 */
export async function cargarTablasCostos(operatorIds: string[], destinos: DestinoCosto[]): Promise<((d: DestinoCosto) => TablaCostos) | null> {
    const ids = Array.from(new Set(operatorIds));
    const clientIds = Array.from(new Set(destinos.flatMap((d) => d.clientId || [])));
    const projectIds = Array.from(new Set(destinos.flatMap((d) => d.projectId || [])));
    try {
        const [personas, condiciones, costos, recargos, factoresExtra] = await Promise.all([
            prisma.operator.findMany({ where: { id: { in: ids } }, select: { id: true, manoObraCategoriaId: true } }),
            prisma.operadorCondicion.findMany({ where: { operatorId: { in: ids } }, select: { operatorId: true, vigenteDesde: true, categoriaId: true, costoHora: true } }),
            prisma.costoHoraCategoria.findMany({ select: { categoriaId: true, vigenteDesde: true, costoHora: true } }),
            clientIds.length || projectIds.length
                ? prisma.recargoCostoHora.findMany({
                    where: { OR: [{ clientId: { in: clientIds } }, { projectId: { in: projectIds } }] },
                    select: { clientId: true, projectId: true, vigenteDesde: true, porcentaje: true },
                })
                : Promise.resolve([]),
            prisma.factorCostoExtra.findMany({ select: { vigenteDesde: true, factor: true } }),
        ]);
        const comun = {
            posicionActual: new Map(personas.map((p) => [p.id, p.manoObraCategoriaId])),
            condiciones: agrupar(condiciones, (c) => c.operatorId),
            posiciones: agrupar(costos, (c) => c.categoriaId),
            factoresExtra,
        };
        return (d) => ({
            ...comun,
            recargosProyecto: d.projectId ? recargos.filter((r) => r.projectId === d.projectId) : [],
            recargosCliente: d.clientId ? recargos.filter((r) => !r.projectId && r.clientId === d.clientId) : [],
        });
    } catch (e) {
        if (esTablaFaltante(e)) return null;
        throw e;
    }
}

/** Tabla de costos de un solo proyecto o cliente. null si la migración todavía no se aplicó. */
export async function cargarTablaCostos(operatorIds: string[], destino: DestinoCosto = {}): Promise<TablaCostos | null> {
    return (await cargarTablasCostos(operatorIds, [destino]))?.(destino) ?? null;
}

// ── Posición y costo propio de una persona ─────────────────────────

/** Deja en la ficha de la persona la posición que rige hoy. */
async function sincronizarPosicion(db: Db, operatorId: string) {
    const filas = await db.operadorCondicion.findMany({ where: { operatorId }, select: { vigenteDesde: true, categoriaId: true } });
    const hoy = vigenteEn(filas, hoyArgentina());
    if (hoy) await db.operator.update({ where: { id: operatorId }, data: { manoObraCategoriaId: hoy.categoriaId } });
}

export interface CondicionInput {
    operatorId: string;
    categoriaId: string | null;
    costoHora: number | null;
    vigenteDesde: string;
}

export async function guardarCondicion(d: CondicionInput, usuario: UsuarioSesion) {
    const persona = await prisma.operator.findUnique({ where: { id: d.operatorId }, select: { nombreCompleto: true, manoObraCategoriaId: true } });
    if (!persona) throw new ErrorNegocio('Persona no encontrada', 404);
    if (d.categoriaId && !(await prisma.manoObraCategoria.count({ where: { id: d.categoriaId } }))) throw new ErrorNegocio('Posición no encontrada', 404);

    await prisma.$transaction(async (tx) => {
        const previas = await tx.operadorCondicion.findMany({ where: { operatorId: d.operatorId } });
        const posicionPrevia = previas.length ? vigenteEn(previas, d.vigenteDesde)?.categoriaId ?? null : persona.manoObraCategoriaId;
        const cambiaPosicion = posicionPrevia !== d.categoriaId;
        if (cambiaPosicion && d.vigenteDesde > hoyArgentina()) {
            throw new ErrorNegocio('El cambio de posición no puede ser a futuro: cargalo el día que empieza a regir');
        }
        // Primer cambio: se guarda lo que regía antes, para no modificar las horas ya trabajadas.
        if (!previas.length && persona.manoObraCategoriaId && d.vigenteDesde > DESDE_SIEMPRE) {
            const yaCosteada = await tx.costoHoraCategoria.count({ where: { categoriaId: persona.manoObraCategoriaId, vigenteDesde: { lt: d.vigenteDesde } } });
            if (cambiaPosicion || yaCosteada) {
                await tx.operadorCondicion.create({
                    data: { operatorId: d.operatorId, vigenteDesde: DESDE_SIEMPRE, categoriaId: persona.manoObraCategoriaId, creadoPorNombre: usuario.nombre },
                });
            }
        }
        await tx.operadorCondicion.upsert({
            where: { operatorId_vigenteDesde: { operatorId: d.operatorId, vigenteDesde: d.vigenteDesde } },
            create: { ...d, creadoPorNombre: usuario.nombre },
            update: { categoriaId: d.categoriaId, costoHora: d.costoHora, creadoPorNombre: usuario.nombre },
        });
        await sincronizarPosicion(tx, d.operatorId);
    });
    await auditar(usuario, 'UPDATE', 'persona', d.operatorId, {
        persona: persona.nombreCompleto, posicionId: d.categoriaId, costoPropio: d.costoHora === null ? 'no' : 'sí', vigenteDesde: d.vigenteDesde,
    });
}

/**
 * Cambio de posición hecho desde Usuarios por alguien que quizás no ve los costos: rige desde hoy y conserva el costo
 * propio. No frena la edición del usuario si las tablas todavía no existen.
 */
export async function registrarCambioPosicion(operatorId: string, anterior: string | null, nueva: string | null, nombre?: string) {
    const hoy = hoyArgentina();
    try {
        await prisma.$transaction(async (tx) => {
            const previas = await tx.operadorCondicion.findMany({ where: { operatorId } });
            if (!previas.length && anterior) {
                await tx.operadorCondicion.create({ data: { operatorId, vigenteDesde: DESDE_SIEMPRE, categoriaId: anterior, creadoPorNombre: nombre } });
            }
            const costoHora = vigenteEn(previas, hoy)?.costoHora ?? null;
            await tx.operadorCondicion.upsert({
                where: { operatorId_vigenteDesde: { operatorId, vigenteDesde: hoy } },
                create: { operatorId, vigenteDesde: hoy, categoriaId: nueva, costoHora, creadoPorNombre: nombre },
                update: { categoriaId: nueva, creadoPorNombre: nombre },
            });
        });
    } catch (e) {
        if (!esTablaFaltante(e)) throw e;
    }
}

// ── Costo por posición, recargos y extras ──────────────────────────

export async function guardarCostoPosicion(d: { categoriaId: string; costoHora: number; vigenteDesde: string }, usuario: UsuarioSesion) {
    const cat = await prisma.manoObraCategoria.findUnique({ where: { id: d.categoriaId }, select: { nombre: true } });
    if (!cat) throw new ErrorNegocio('Posición no encontrada', 404);
    await prisma.costoHoraCategoria.upsert({
        where: { categoriaId_vigenteDesde: { categoriaId: d.categoriaId, vigenteDesde: d.vigenteDesde } },
        create: { ...d, creadoPorNombre: usuario.nombre },
        update: { costoHora: d.costoHora, creadoPorNombre: usuario.nombre },
    });
    await auditar(usuario, 'UPDATE', 'posicion', d.categoriaId, { posicion: cat.nombre, vigenteDesde: d.vigenteDesde });
}

export async function guardarRecargo(d: { clientId?: string; projectId?: string; porcentaje: number; vigenteDesde: string }, usuario: UsuarioSesion) {
    const destino = d.projectId
        ? await prisma.project.findUnique({ where: { id: d.projectId }, select: { nombre: true } })
        : await prisma.hdbClient.findUnique({ where: { id: d.clientId || '' }, select: { nombre: true } });
    if (!destino) throw new ErrorNegocio(d.projectId ? 'Proyecto no encontrado' : 'Cliente no encontrado', 404);
    await prisma.recargoCostoHora.upsert({
        where: d.projectId
            ? { projectId_vigenteDesde: { projectId: d.projectId, vigenteDesde: d.vigenteDesde } }
            : { clientId_vigenteDesde: { clientId: d.clientId!, vigenteDesde: d.vigenteDesde } },
        create: { clientId: d.projectId ? null : d.clientId, projectId: d.projectId ?? null, porcentaje: d.porcentaje, vigenteDesde: d.vigenteDesde, creadoPorNombre: usuario.nombre },
        update: { porcentaje: d.porcentaje, creadoPorNombre: usuario.nombre },
    });
    await auditar(usuario, 'UPDATE', 'recargo', d.projectId || d.clientId!, {
        [d.projectId ? 'proyecto' : 'cliente']: destino.nombre, porcentaje: d.porcentaje, vigenteDesde: d.vigenteDesde,
    });
}

export async function guardarFactorExtra(d: { factor: number; vigenteDesde: string }, usuario: UsuarioSesion) {
    await prisma.factorCostoExtra.upsert({
        where: { vigenteDesde: d.vigenteDesde },
        create: { ...d, creadoPorNombre: usuario.nombre },
        update: { factor: d.factor, creadoPorNombre: usuario.nombre },
    });
    await auditar(usuario, 'UPDATE', 'factor_extra', d.vigenteDesde, d);
}

/** Aumento general: suma una vigencia nueva a cada costo que rige ese día. Lo anterior no cambia. */
export async function aplicarAumento(d: { porcentaje: number; vigenteDesde: string; alcance: 'todo' | 'posiciones' | 'personas' }, usuario: UsuarioSesion) {
    const factor = 1 + d.porcentaje / 100;
    const cantidad = await prisma.$transaction(async (tx) => {
        const [costos, condiciones] = await Promise.all([
            d.alcance === 'personas' ? [] : tx.costoHoraCategoria.findMany(),
            d.alcance === 'posiciones' ? [] : tx.operadorCondicion.findMany(),
        ]);
        // Si ya hay costos ese día o después, aplicarlo otra vez los duplicaría o dejaría alguno sin aumentar.
        if ([...costos, ...condiciones.filter((c) => c.costoHora !== null)].some((f) => f.vigenteDesde >= d.vigenteDesde)) {
            throw new ErrorNegocio('Ya hay costos con vigencia en esa fecha o después. Elegí una fecha posterior o cambialos uno por uno.', 409);
        }
        const nuevosCostos = Array.from(agrupar(costos, (c) => c.categoriaId).values())
            .map((filas) => vigenteEn(filas, d.vigenteDesde)!)
            .map((c) => ({ categoriaId: c.categoriaId, costoHora: r2(c.costoHora * factor), vigenteDesde: d.vigenteDesde, creadoPorNombre: usuario.nombre }));
        const nuevasCondiciones = Array.from(agrupar(condiciones, (c) => c.operatorId).values())
            .map((filas) => vigenteEn(filas, d.vigenteDesde))
            .filter((c) => c && c.costoHora !== null && c.vigenteDesde < d.vigenteDesde)
            .map((c) => ({ operatorId: c!.operatorId, categoriaId: c!.categoriaId, costoHora: r2(c!.costoHora! * factor), vigenteDesde: d.vigenteDesde, creadoPorNombre: usuario.nombre }));
        if (!nuevosCostos.length && !nuevasCondiciones.length) throw new ErrorNegocio('No hay costos cargados para aumentar', 409);
        await tx.costoHoraCategoria.createMany({ data: nuevosCostos });
        await tx.operadorCondicion.createMany({ data: nuevasCondiciones });
        return { posiciones: nuevosCostos.length, personas: nuevasCondiciones.length };
    });
    await auditar(usuario, 'UPDATE', 'aumento', d.vigenteDesde, { ...d, ...cantidad });
    return cantidad;
}

// ── Baja de una vigencia cargada por error ─────────────────────────

export type TipoVigencia = 'posicion' | 'persona' | 'recargo' | 'factor_extra';

export async function borrarVigencia(tipo: TipoVigencia, id: string, usuario: UsuarioSesion) {
    try {
        if (tipo === 'posicion') await prisma.costoHoraCategoria.delete({ where: { id } });
        else if (tipo === 'recargo') await prisma.recargoCostoHora.delete({ where: { id } });
        else if (tipo === 'factor_extra') await prisma.factorCostoExtra.delete({ where: { id } });
        else {
            await prisma.$transaction(async (tx) => {
                const f = await tx.operadorCondicion.delete({ where: { id } });
                await sincronizarPosicion(tx, f.operatorId);
            });
        }
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw new ErrorNegocio('Ese registro ya no existe', 404);
        throw e;
    }
    await auditar(usuario, 'DELETE', tipo, id);
}

function auditar(usuario: UsuarioSesion, action: 'UPDATE' | 'DELETE', tipo: string, id: string, newValue?: Record<string, unknown>) {
    return logAudit({ userId: usuario.id, userName: usuario.nombre, action, entity: 'COSTO_MANO_OBRA', entityId: id, newValue, metadata: { tipo } });
}

