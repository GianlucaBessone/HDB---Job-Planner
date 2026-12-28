import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedResponsible, checkResponsibleProjectAccess } from '@/lib/portalAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  try {
    const session = await getAuthenticatedResponsible(req);
    if (!session) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { id } = params;

    const ot = await prisma.ordenTrabajo.findUnique({
      where: { id },
      include: {
        cliente: { select: { id: true, nombre: true } },
        proyecto: { select: { id: true, nombre: true, codigoProyecto: true } },
        responsable: { select: { id: true, nombreCompleto: true } },
        otPrevia: { select: { id: true, numeroOT: true, refCliente: true } },
        ciclos: {
          orderBy: { numeroCiclo: 'asc' },
          include: {
            operadores: {
              include: {
                operador: { select: { id: true, nombreCompleto: true } },
              },
            },
            materiales: {
              orderBy: { createdAt: 'asc' },
            },
            responsableCliente: {
              select: { id: true, nombre: true, cargo: true },
            },
          },
        },
        comentarios: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!ot) {
      return NextResponse.json({ error: 'Orden de trabajo no encontrada' }, { status: 404 });
    }

    // Strict multi-tenant and project permission verification
    if (ot.clienteId !== session.clientId) {
      return NextResponse.json({ error: 'No autorizado para acceder a esta orden' }, { status: 403 });
    }

    const hasAccess = await checkResponsibleProjectAccess(session.responsibleId, ot.proyectoId);
    if (!hasAccess) {
      return NextResponse.json({ error: 'No tiene permiso para ver órdenes de este proyecto' }, { status: 403 });
    }

    // El cliente ve lo que se le cobra: ni las horas del registro interno ni el motivo de un ajuste
    return NextResponse.json({
      ...ot,
      ciclos: ot.ciclos.map((c) => ({
        ...c,
        operadores: c.operadores.filter((o) => o.horas > 0).map(({ horasRegistradas: _r, motivoAjuste: _m, ...o }) => o),
      })),
    });
  } catch (error: any) {
    console.error('Error in portal GET /api/portal-clientes/ordenes-trabajo/[id]:', error);
    return NextResponse.json({ error: error.message || 'Error al obtener orden de trabajo' }, { status: 500 });
  }
}
