import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { calcularInforme } from '@/lib/informesOperativos/calculo';
import { periodoDe, resumenDe, type TipoInforme } from '@/lib/informesOperativos/tipos';
import { ErrorInforme, SIN_CACHE, accionSchema, edicionSchema, hashInforme, respuestaError } from '@/lib/informesOperativos/servicio';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

async function leer(id: string) {
    const informe = await prisma.informeOperativo.findUnique({ where: { id } });
    if (!informe) throw new ErrorInforme('Informe no encontrado', 404);
    return informe;
}

/** GET /api/informes-operativos/[id] — informe completo. Si está validado, verifica el sello. */
export async function GET(req: Request, { params }: Params) {
    const { id } = await params;
    const acceso = await exigirAcceso(req, ['informes_operativos.ver', 'informes_operativos.gestionar'], 'No tenés permiso para ver los informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    try {
        const informe = await leer(id);
        const integro = informe.estado === 'validado' ? hashInforme(informe) === informe.hashIntegridad : null;
        return NextResponse.json(
            {
                informe,
                integro,
                permisos: { gestionar: acceso.puede('informes_operativos.gestionar'), validar: acceso.puede('informes_operativos.validar') },
            },
            { headers: SIN_CACHE }
        );
    } catch (e) {
        return respuestaError(e, 'leer');
    }
}

/**
 * PATCH /api/informes-operativos/[id]
 *  - { observaciones?, resumenEjecutivo?, conclusiones?, puntosAtencion?, analisisIa?, conclusionesConIa? }: edición (borrador o generado).
 *  - { accion: 'recalcular' }: vuelve a calcular los datos (solo borrador).
 *  - { accion: 'generar' }: congela los datos (borrador → generado).
 *  - { accion: 'volver_a_borrador' }: generado → borrador.
 *  - { accion: 'validar' }: generado → validado, con sello SHA-256. Requiere informes_operativos.validar.
 */
export async function PATCH(req: Request, { params }: Params) {
    const { id } = await params;
    const acceso = await exigirAcceso(req, ['informes_operativos.gestionar', 'informes_operativos.validar'], 'No tenés permiso para modificar informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    const body = await req.json().catch(() => null);
    try {
        const informe = await leer(id);
        if (informe.estado === 'validado') throw new ErrorInforme('El informe está validado y no se puede modificar.', 409);

        const accion = accionSchema.safeParse(body);
        if (accion.success) {
            const a = accion.data.accion;
            if (a === 'validar') {
                if (!acceso.puede('informes_operativos.validar')) throw new ErrorInforme('No tenés permiso para validar informes operativos', 403);
                if (informe.estado !== 'generado') throw new ErrorInforme('Primero generá el informe: solo se valida un informe generado.', 409);
                if (!informe.resumenEjecutivo && !informe.conclusiones) throw new ErrorInforme('Cargá el resumen ejecutivo o las conclusiones antes de validar.', 400);
                const hash = hashInforme(informe);
                await prisma.informeOperativo.update({
                    where: { id },
                    data: { estado: 'validado', validadoPorId: acceso.userId, validadoPorNombre: acceso.nombre, validadoAt: new Date(), hashIntegridad: hash, actualizadoPorNombre: acceso.nombre },
                });
                await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'APPROVE', entity: 'INFORME_OPERATIVO', entityId: id, newValue: { estado: 'validado', hashIntegridad: hash }, metadata: { periodo: informe.etiqueta } });
                return NextResponse.json({ ok: true }, { headers: SIN_CACHE });
            }
            if (!acceso.puede('informes_operativos.gestionar')) throw new ErrorInforme('No tenés permiso para gestionar informes operativos', 403);
            if (a === 'recalcular') {
                if (informe.estado !== 'borrador') throw new ErrorInforme('Solo se recalcula un informe en borrador. Volvelo a borrador primero.', 409);
                const datos = await calcularInforme(periodoDe(informe.tipo as TipoInforme, informe.periodoDesde));
                await prisma.informeOperativo.update({
                    where: { id },
                    data: { datos: datos as object, resumen: resumenDe(datos) as object, esquemaVersion: datos.esquema, datosCalculadosAt: new Date(), actualizadoPorNombre: acceso.nombre },
                });
            } else if (a === 'generar') {
                if (informe.estado !== 'borrador') throw new ErrorInforme('El informe ya está generado.', 409);
                await prisma.informeOperativo.update({ where: { id }, data: { estado: 'generado', generadoPorId: acceso.userId, generadoPorNombre: acceso.nombre, generadoAt: new Date(), actualizadoPorNombre: acceso.nombre } });
            } else if (a === 'volver_a_borrador') {
                if (informe.estado !== 'generado') throw new ErrorInforme('El informe ya está en borrador.', 409);
                await prisma.informeOperativo.update({ where: { id }, data: { estado: 'borrador', generadoPorId: null, generadoPorNombre: null, generadoAt: null, actualizadoPorNombre: acceso.nombre } });
            }
            await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'UPDATE', entity: 'INFORME_OPERATIVO', entityId: id, oldValue: { estado: informe.estado }, metadata: { accion: a, periodo: informe.etiqueta } });
            return NextResponse.json({ ok: true }, { headers: SIN_CACHE });
        }

        if (!acceso.puede('informes_operativos.gestionar')) throw new ErrorInforme('No tenés permiso para gestionar informes operativos', 403);
        const edicion = edicionSchema.safeParse(body);
        if (!edicion.success) return NextResponse.json({ error: edicion.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
        const { analisisIa, ...resto } = edicion.data;
        await prisma.informeOperativo.update({
            where: { id },
            data: { ...resto, ...(analisisIa !== undefined && { analisisIa: analisisIa === null ? undefined : (analisisIa as object) }), actualizadoPorNombre: acceso.nombre },
        });
        return NextResponse.json({ ok: true }, { headers: SIN_CACHE });
    } catch (e) {
        return respuestaError(e, 'actualizar');
    }
}

/** DELETE /api/informes-operativos/[id] — borra un informe que no esté validado. */
export async function DELETE(req: Request, { params }: Params) {
    const { id } = await params;
    const acceso = await exigirAcceso(req, ['informes_operativos.gestionar'], 'No tenés permiso para borrar informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    try {
        const informe = await leer(id);
        if (informe.estado === 'validado') throw new ErrorInforme('Un informe validado no se puede borrar.', 409);
        await prisma.informeOperativo.delete({ where: { id } });
        await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'DELETE', entity: 'INFORME_OPERATIVO', entityId: id, oldValue: { tipo: informe.tipo, periodo: informe.etiqueta, estado: informe.estado } });
        return NextResponse.json({ ok: true }, { headers: SIN_CACHE });
    } catch (e) {
        return respuestaError(e, 'borrar');
    }
}
