import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { z } from 'zod';
import { exigirAcceso } from '@/lib/permisosServer';
import { puedeGestionarOt, SIN_PERMISO_OT } from '@/lib/ot/permisos';

export const dynamic = 'force-dynamic';

const cambioSchema = z.object({
  nuevoEstado: z.enum(['ABIERTA', 'PAUSADA', 'PENDIENTE_FIRMA', 'CERRADA']),
  motivo: z.string().trim().max(1000).optional().nullable(),
});

export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  try {
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;

    const { id } = params;
    const parsed = cambioSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Estado inválido. Debe ser uno de: ABIERTA, PAUSADA, PENDIENTE_FIRMA, CERRADA' }, { status: 400 });
    }
    const { nuevoEstado, motivo } = parsed.data;
    // Una OT se cierra con la firma del cliente (portal), nunca desde acá
    if (nuevoEstado === 'CERRADA') {
      return NextResponse.json({ error: 'Una orden de trabajo se cierra con la firma del cliente en el portal' }, { status: 400 });
    }

    const ot = await prisma.ordenTrabajo.findUnique({ where: { id } });
    if (!ot) return NextResponse.json({ error: 'Orden de trabajo no encontrada' }, { status: 404 });
    if (!puedeGestionarOt(acceso, ot)) return NextResponse.json({ error: SIN_PERMISO_OT }, { status: 403 });
    if (ot.estado === 'CERRADA' && !acceso.puede('ot.gestionar')) {
      return NextResponse.json({ error: 'Reabrir una orden cerrada requiere gestionar órdenes de trabajo' }, { status: 403 });
    }

    if (ot.estado === nuevoEstado) {
      return NextResponse.json({ message: 'El estado ya es el solicitado', ot });
    }

    const estadoAnterior = ot.estado;
    // Quien cambia el estado es el usuario de la sesión (se ignoran usuarioId / usuarioNombre del cuerpo).
    const effectiveUserId = acceso.userId;
    const effectiveUserName = acceso.nombre;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.ordenTrabajo.update({
        where: { id },
        data: {
          estado: nuevoEstado,
          fechaCierre: estadoAnterior === 'CERRADA' ? null : ot.fechaCierre, // reabrir borra la fecha de cierre
        },
      });

      await tx.otHistorialEstado.create({
        data: {
          ordenTrabajoId: id,
          estadoAnterior,
          estadoNuevo: nuevoEstado,
          usuarioId: effectiveUserId,
          usuarioNombre: effectiveUserName,
          motivo: motivo || null,
        },
      });

      return updated;
    });

    await logAudit({
      userId: effectiveUserId,
      userName: effectiveUserName,
      action: 'UPDATE',
      entity: 'ORDEN_TRABAJO',
      entityId: id,
      oldValue: { estado: estadoAnterior },
      newValue: { estado: nuevoEstado, motivo },
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error in POST /api/ordenes-trabajo/[id]/estado:', error);
    return NextResponse.json({ error: error.message || 'Error al cambiar estado' }, { status: 500 });
  }
}
