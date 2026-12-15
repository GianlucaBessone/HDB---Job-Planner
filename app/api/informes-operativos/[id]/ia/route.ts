import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { conclusionesDesdePropuesta, proponerConclusiones } from '@/lib/informesOperativos/ia';
import { ErrorInforme, SIN_CACHE, respuestaError } from '@/lib/informesOperativos/servicio';
import type { DatosInforme } from '@/lib/informesOperativos/tipos';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const bodySchema = z.object({ observaciones: z.string().max(10_000).nullable().optional() }).nullable();

/**
 * POST /api/informes-operativos/[id]/ia — pide a la IA un borrador del resumen ejecutivo, las conclusiones y los
 * puntos de atención, sobre los datos guardados del informe. No guarda nada: la pantalla lo muestra para editar.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const acceso = await exigirAcceso(req, ['informes_operativos.gestionar'], 'No tenés permiso para gestionar informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    try {
        const informe = await prisma.informeOperativo.findUnique({ where: { id }, select: { estado: true, datos: true, observaciones: true } });
        if (!informe) throw new ErrorInforme('Informe no encontrado', 404);
        if (informe.estado === 'validado') throw new ErrorInforme('El informe está validado: sus conclusiones ya no se modifican.', 409);
        const observaciones = parsed.data?.observaciones ?? informe.observaciones;
        const propuesta = await proponerConclusiones(informe.datos as unknown as DatosInforme, observaciones, {
            userId: acceso.userId,
            userName: acceso.nombre,
            userRole: acceso.role,
            entityId: id,
        });
        return NextResponse.json({ propuesta, textos: { resumenEjecutivo: propuesta.resumenEjecutivo, ...conclusionesDesdePropuesta(propuesta) } }, { headers: SIN_CACHE });
    } catch (e) {
        return respuestaError(e, 'ia');
    }
}
