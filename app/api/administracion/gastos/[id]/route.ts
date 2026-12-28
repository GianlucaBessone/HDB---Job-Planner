import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { esTablaFaltante } from '@/lib/presupuestosServicio/sesion';

export async function DELETE(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  try {
    const acceso = await exigirAcceso(req, ['gastos.gestionar'], 'No tenés permiso para gestionar gastos');
    if (acceso instanceof NextResponse) return acceso;

    const id = params.id;

    const existing = await prisma.facturaConsumo.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
    }

    const asignada = await prisma.facturaAsignacion.count({ where: { facturaId: id } }).catch((e) => { if (esTablaFaltante(e)) return 0; throw e; });
    if (asignada) {
      return NextResponse.json({ error: 'La factura está asignada a proyectos. Quitá primero la asignación, en Asignar a proyectos.' }, { status: 409 });
    }

    // Hard delete
    await prisma.facturaConsumo.delete({
      where: { id }
    });

    // Auditoria
    await prisma.auditLog.create({
      data: {
        userId: acceso.userId,
        userName: acceso.nombre,
        action: 'DELETE',
        entity: 'FACTURA_CONSUMO',
        entityId: id,
        oldValue: JSON.parse(JSON.stringify(existing)),
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting factura:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
