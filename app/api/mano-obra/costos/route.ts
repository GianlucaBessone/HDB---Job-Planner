import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { sesion, leerBody, errorJson, esTablaFaltante, responderError } from '@/lib/presupuestosServicio/sesion';
import { esFecha, hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { DESDE_SIEMPRE, aplicarAumento, borrarVigencia, cargarTablaCostos, guardarCondicion, guardarCostoPosicion, guardarFactorExtra, guardarRecargo } from '@/lib/manoObra/costoServer';
import { FACTOR_EXTRA_POR_DEFECTO, costoBase, vigenteEn, type ConVigencia } from '@/lib/manoObra/costo';

export const dynamic = 'force-dynamic';

const NO_INSTALADO = 'Los costos de mano de obra todavía no están instalados en la base de datos.';
const falla = (e: unknown, contexto: string) => (esTablaFaltante(e) ? errorJson(503, NO_INSTALADO) : responderError(e, contexto));
const recientes = <T extends ConVigencia>(filas: T[]) => [...filas].sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde));

/**
 * GET: costos por posición y por persona con su historial, recargos por cliente y factor de horas extra.
 * Con ?persona=<id>, solo esa persona.
 */
export async function GET(req: NextRequest) {
    const s = await sesion(req, ['mano_obra.costos_ver', 'mano_obra.costos_gestionar']);
    if (s instanceof NextResponse) return s;
    const persona = req.nextUrl.searchParams.get('persona');
    const hoy = hoyArgentina();
    try {
        const [operadores, posiciones, condiciones, costos] = await Promise.all([
            prisma.operator.findMany({
                where: persona ? { id: persona } : undefined,
                select: { id: true, nombreCompleto: true, activo: true, manoObraCategoriaId: true },
                orderBy: { nombreCompleto: 'asc' },
            }),
            prisma.manoObraCategoria.findMany({ orderBy: [{ orden: 'asc' }, { nombre: 'asc' }], select: { id: true, nombre: true, valorHora: true, activo: true } }),
            prisma.operadorCondicion.findMany({ where: persona ? { operatorId: persona } : undefined, select: { id: true, operatorId: true, vigenteDesde: true, categoriaId: true, costoHora: true, creadoPorNombre: true } }),
            prisma.costoHoraCategoria.findMany({ select: { id: true, categoriaId: true, vigenteDesde: true, costoHora: true, creadoPorNombre: true } }),
        ]);
        const tabla = (await cargarTablaCostos(operadores.map((o) => o.id)))!;
        const personas = operadores.map((o) => {
            const historial = recientes(condiciones.filter((c) => c.operatorId === o.id));
            const base = costoBase(tabla, o.id, hoy);
            return {
                id: o.id, nombre: o.nombreCompleto, activo: o.activo, posicionId: o.manoObraCategoriaId,
                costoPropio: vigenteEn(historial, hoy)?.costoHora ?? null,
                costoHora: base.costoHora, origen: base.origen, historial,
            };
        });
        const filasPosicion = posiciones.map((c) => {
            const historial = recientes(costos.filter((x) => x.categoriaId === c.id));
            return { ...c, costoHora: vigenteEn(historial, hoy)?.costoHora ?? null, historial };
        });
        const headers = { 'Cache-Control': 'private, no-store' };
        if (persona) return NextResponse.json({ hoy, posiciones: filasPosicion, persona: personas[0] ?? null }, { headers });

        const [recargos, factores] = await Promise.all([
            prisma.recargoCostoHora.findMany({ where: { clientId: { not: null } }, select: { id: true, vigenteDesde: true, porcentaje: true, creadoPorNombre: true, client: { select: { id: true, nombre: true } } } }),
            prisma.factorCostoExtra.findMany({ select: { id: true, vigenteDesde: true, factor: true, creadoPorNombre: true } }),
        ]);
        return NextResponse.json({
            hoy,
            posiciones: filasPosicion,
            personas,
            recargos: recientes(recargos).sort((a, b) => a.client!.nombre.localeCompare(b.client!.nombre)),
            factorExtra: { actual: vigenteEn(factores, hoy)?.factor ?? FACTOR_EXTRA_POR_DEFECTO, historial: recientes(factores) },
        }, { headers });
    } catch (e) {
        return falla(e, 'mano-obra/costos GET');
    }
}

const id = z.string().trim().min(1).max(64);
const vigenteDesde = z.string().refine(esFecha, 'Fecha inválida').refine((f) => f >= DESDE_SIEMPRE, 'La fecha es demasiado antigua');
const costoHora = z.number().positive('El costo hora tiene que ser mayor a 0').max(10_000_000, 'El costo hora es demasiado alto');
const porcentajeRecargo = z.number().min(-50, 'El recargo no puede ser menor a -50 %').max(300, 'El recargo no puede superar el 300 %');

const schema = z.discriminatedUnion('tipo', [
    z.object({ tipo: z.literal('posicion'), categoriaId: id, costoHora, vigenteDesde }),
    z.object({ tipo: z.literal('persona'), operatorId: id, categoriaId: id.nullable(), costoHora: costoHora.nullable(), vigenteDesde }),
    z.object({ tipo: z.literal('recargo_cliente'), clientId: id, porcentaje: porcentajeRecargo, vigenteDesde }),
    z.object({ tipo: z.literal('recargo_proyecto'), projectId: id, porcentaje: porcentajeRecargo, vigenteDesde }),
    z.object({ tipo: z.literal('factor_extra'), factor: z.number().min(1, 'La hora extra no puede costar menos que la normal').max(5, 'El factor no puede superar 5'), vigenteDesde }),
    z.object({
        tipo: z.literal('aumento'),
        porcentaje: z.number().gt(0, 'El aumento tiene que ser mayor a 0').max(500, 'El aumento no puede superar el 500 %'),
        alcance: z.enum(['todo', 'posiciones', 'personas']),
        vigenteDesde,
    }),
]);

/** POST: carga un valor con vigencia. Si ya había uno ese mismo día, lo reemplaza. */
export async function POST(req: NextRequest) {
    const s = await sesion(req, ['mano_obra.costos_gestionar']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, schema);
    if (body instanceof NextResponse) return body;
    const { tipo, ...datos } = body.data;
    try {
        switch (body.data.tipo) {
            case 'posicion':
                await guardarCostoPosicion(datos as Parameters<typeof guardarCostoPosicion>[0], s.usuario);
                return NextResponse.json({ message: 'Costo de la posición guardado' });
            case 'persona':
                await guardarCondicion(datos as Parameters<typeof guardarCondicion>[0], s.usuario);
                return NextResponse.json({ message: 'Posición y costo guardados' });
            case 'recargo_cliente':
            case 'recargo_proyecto':
                await guardarRecargo(datos as Parameters<typeof guardarRecargo>[0], s.usuario);
                return NextResponse.json({ message: 'Recargo guardado' });
            case 'factor_extra':
                await guardarFactorExtra(datos as Parameters<typeof guardarFactorExtra>[0], s.usuario);
                return NextResponse.json({ message: 'Costo de la hora extra guardado' });
            case 'aumento': {
                const r = await aplicarAumento(datos as Parameters<typeof aplicarAumento>[0], s.usuario);
                return NextResponse.json({ ...r, message: `Aumento aplicado: ${r.posiciones} posiciones y ${r.personas} personas con costo propio` });
            }
        }
    } catch (e) {
        return falla(e, `mano-obra/costos POST ${tipo}`);
    }
}

const TIPOS = ['posicion', 'persona', 'recargo', 'factor_extra'] as const;

/** DELETE ?tipo=&id=: quita una vigencia cargada por error. Vuelve a regir la anterior. */
export async function DELETE(req: NextRequest) {
    const s = await sesion(req, ['mano_obra.costos_gestionar']);
    if (s instanceof NextResponse) return s;
    const tipo = TIPOS.find((t) => t === req.nextUrl.searchParams.get('tipo'));
    const fila = req.nextUrl.searchParams.get('id');
    if (!tipo || !fila) return errorJson(400, 'Datos inválidos');
    try {
        await borrarVigencia(tipo, fila, s.usuario);
        return NextResponse.json({ message: 'Registro eliminado' });
    } catch (e) {
        return falla(e, 'mano-obra/costos DELETE');
    }
}
