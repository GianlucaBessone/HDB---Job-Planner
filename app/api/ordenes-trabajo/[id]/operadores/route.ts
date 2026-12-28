import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { exigirAcceso, type AccesoSesion } from '@/lib/permisosServer';
import { tarifaHora } from '@/lib/manoObra/tarifa';
import { r2 } from '@/lib/manoObra/costo';
import { puedeEditarHorasOt, SIN_PERMISO_HORAS_OT } from '@/lib/ot/permisos';
import { bloquearOts, ErrorHorasOt, recalcularTotalesCiclo } from '@/lib/ot/horasServer';

export const dynamic = 'force-dynamic';

/**
 * Ajustes de las horas que se cobran en una OT. Las horas entran solas desde el registro de tiempos
 * (lib/ot/horasServer.ts); acá se cobra una cantidad distinta, siempre con un motivo.
 */

type Ctx = { params: Promise<{ id: string }> };

/** Sin permiso para ver montos, la respuesta no lleva valor hora ni costo. */
function respuestaOperador<T extends { valorHoraSnapshot: number; costoManoObra: number }>(op: T, verMontos: boolean) {
  return verMontos ? op : { ...op, valorHoraSnapshot: null, costoManoObra: null };
}

const horas = z.coerce.number({ error: 'Las horas deben ser un número' }).finite('Las horas deben ser un número');
const motivo = z.string().trim().max(500).nullish();

const postSchema = z.object({
  operadorId: z.string({ error: 'Falta el técnico' }).min(1, 'Falta el técnico').max(64),
  horas: horas.positive('Las horas deben ser mayores a 0'),
  motivo,
});

const patchSchema = z.object({
  itemId: z.string().min(1, 'itemId es requerido'),
  modo: z.enum(['sumar', 'fijar']).default('fijar'),
  horas,
  motivo,
});

const FALTA_MOTIVO = 'Contá por qué se cobra una cantidad distinta de la registrada';

function falla(error: unknown, donde: string) {
  if (error instanceof ErrorHorasOt) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(`Error in ${donde} /api/ordenes-trabajo/[id]/operadores:`, error);
  return NextResponse.json({ error: 'No se pudieron guardar las horas' }, { status: 500 });
}

/** Orden bloqueada y con permiso para cambiar sus horas. */
async function ordenEditable(tx: Prisma.TransactionClient, id: string, acceso: AccesoSesion) {
  await bloquearOts(tx, [id]);
  const ot = await tx.ordenTrabajo.findUnique({ where: { id }, select: { id: true, estado: true, responsableId: true, clienteId: true } });
  if (!ot) throw new ErrorHorasOt('Orden de trabajo no encontrada', 404);
  if (!puedeEditarHorasOt(acceso, ot)) throw new ErrorHorasOt(SIN_PERMISO_HORAS_OT, 403);
  if (ot.estado === 'CERRADA') throw new ErrorHorasOt('No se pueden cambiar las horas de una orden cerrada');
  return ot;
}

async function itemEditable(tx: Prisma.TransactionClient, id: string, itemId: string) {
  const item = await tx.otCicloOperador.findUnique({ where: { id: itemId }, include: { ciclo: { select: { estado: true, ordenTrabajoId: true } } } });
  if (!item || item.ciclo.ordenTrabajoId !== id) throw new ErrorHorasOt('Registro no encontrado', 404);
  if (item.ciclo.estado === 'FIRMADO') throw new ErrorHorasOt('No se pueden modificar datos de un ciclo ya firmado');
  return item;
}

/** Cobra horas que no están en el registro. Si la persona ya está en el ciclo, se suman a las suyas. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const acceso = await exigirAcceso(req);
  if (acceso instanceof NextResponse) return acceso;
  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
  const { id } = await params;
  const d = parsed.data;
  if (!d.motivo) return NextResponse.json({ error: 'Contá por qué se cobran horas que no están en el registro' }, { status: 400 });

  try {
    const { result, existente, cicloId } = await prisma.$transaction(async (tx) => {
      const ot = await ordenEditable(tx, id, acceso);
      const ciclo = await tx.otCiclo.findFirst({ where: { ordenTrabajoId: id }, orderBy: { numeroCiclo: 'desc' }, select: { id: true, estado: true } });
      if (!ciclo || ciclo.estado === 'FIRMADO') throw new ErrorHorasOt('La orden no tiene un ciclo abierto');
      if (!(await tx.operator.findUnique({ where: { id: d.operadorId }, select: { id: true } }))) throw new ErrorHorasOt('Operador no encontrado', 404);

      const existente = await tx.otCicloOperador.findFirst({ where: { cicloId: ciclo.id, operadorId: d.operadorId }, orderBy: { createdAt: 'asc' } });
      // Valor hora con la regla única de tarifas (P20): excepción del cliente para la persona, valor del cliente para
      // su categoría, valor de la categoría o valor por defecto. Una fila que ya existe conserva el suyo.
      const valorHoraSnapshot = existente?.valorHoraSnapshot || (await tarifaHora(d.operadorId, ot.clienteId, tx)).valorHora;
      const total = r2((existente?.horas ?? 0) + d.horas);
      const data = { horas: total, motivoAjuste: total === existente?.horasRegistradas ? null : d.motivo, valorHoraSnapshot, costoManoObra: r2(total * valorHoraSnapshot) };
      const result = existente
        ? await tx.otCicloOperador.update({ where: { id: existente.id }, data })
        : await tx.otCicloOperador.create({ data: { cicloId: ciclo.id, operadorId: d.operadorId, ...data } });
      await recalcularTotalesCiclo(tx, ciclo.id);
      return { result, existente, cicloId: ciclo.id };
    });

    await logAudit({
      userId: acceso.userId,
      userName: acceso.nombre,
      action: existente ? 'UPDATE' : 'CREATE',
      entity: 'OT_CICLO_OPERADOR',
      entityId: result.id,
      oldValue: existente ?? undefined,
      newValue: { ordenTrabajoId: id, cicloId, operadorId: d.operadorId, horasAgregadas: d.horas, horas: result.horas, motivo: d.motivo, valorHoraSnapshot: result.valorHoraSnapshot, costoManoObra: result.costoManoObra },
    });
    return NextResponse.json({ ...respuestaOperador(result, acceso.puede('ot.ver_montos')), sumado: !!existente }, { status: existente ? 200 : 201 });
  } catch (error) {
    return falla(error, 'POST');
  }
}

/** Quita a una persona que se cobraba sin horas en el registro. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const acceso = await exigirAcceso(req);
  if (acceso instanceof NextResponse) return acceso;
  const { id } = await params;
  const itemId = req.nextUrl.searchParams.get('itemId');
  if (!itemId) return NextResponse.json({ error: 'itemId es requerido' }, { status: 400 });

  try {
    const item = await prisma.$transaction(async (tx) => {
      await ordenEditable(tx, id, acceso);
      const item = await itemEditable(tx, id, itemId);
      if (item.horasRegistradas > 0) {
        throw new ErrorHorasOt('Estas horas vienen del registro de tiempos. Para sacarlas, quitalas de la orden desde «Horas del registro»; para no cobrarlas, ajustá a 0.');
      }
      await tx.otCicloOperador.delete({ where: { id: itemId } });
      await recalcularTotalesCiclo(tx, item.cicloId);
      return item;
    });
    await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'DELETE', entity: 'OT_CICLO_OPERADOR', entityId: itemId, oldValue: item });
    return NextResponse.json({ success: true });
  } catch (error) {
    return falla(error, 'DELETE');
  }
}

/**
 * Cambia lo que se cobra por una persona. Lo registrado no se toca: la diferencia queda como ajuste con su motivo.
 *  - "fijar": reemplaza el total. "sumar": agrega (o descuenta, con un valor negativo).
 * Se mantiene el valor hora con el que se cargó.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const acceso = await exigirAcceso(req);
  if (acceso instanceof NextResponse) return acceso;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
  const { id } = await params;
  const { itemId, modo, horas: valor, motivo } = parsed.data;

  try {
    const { item, result } = await prisma.$transaction(async (tx) => {
      await ordenEditable(tx, id, acceso);
      const item = await itemEditable(tx, id, itemId);
      const nuevas = r2(modo === 'sumar' ? item.horas + valor : valor);
      if (nuevas < 0 || (nuevas === 0 && item.horasRegistradas === 0)) throw new ErrorHorasOt('El total de horas debe ser mayor a 0. Para quitar al técnico, eliminá el registro.');
      if (nuevas !== item.horasRegistradas && !motivo) throw new ErrorHorasOt(FALTA_MOTIVO);
      const result = await tx.otCicloOperador.update({
        where: { id: itemId },
        data: { horas: nuevas, motivoAjuste: nuevas === item.horasRegistradas ? null : motivo, costoManoObra: r2(nuevas * item.valorHoraSnapshot) },
      });
      await recalcularTotalesCiclo(tx, item.cicloId);
      return { item, result };
    });

    await logAudit({
      userId: acceso.userId,
      userName: acceso.nombre,
      action: 'UPDATE',
      entity: 'OT_CICLO_OPERADOR',
      entityId: itemId,
      oldValue: { horas: item.horas, motivoAjuste: item.motivoAjuste, costoManoObra: item.costoManoObra },
      newValue: { ordenTrabajoId: id, cicloId: item.cicloId, modo, horasIngresadas: valor, horas: result.horas, horasRegistradas: result.horasRegistradas, motivoAjuste: result.motivoAjuste, costoManoObra: result.costoManoObra },
    });
    return NextResponse.json(respuestaOperador(result, acceso.puede('ot.ver_montos')));
  } catch (error) {
    return falla(error, 'PATCH');
  }
}
