import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { exigirAcceso } from '@/lib/permisosServer';
import {
    horasTramos,
    minutosEntre,
    NOVEDAD_INFO,
    NOVEDAD_TIPOS,
    round2,
    validarTramos,
    type AjusteDia,
    type LlegadaTardeDia,
    type NovedadDia,
} from '@/lib/controlHorario';
import { ajusteSelect, comoAjuste, comoLlegadaTarde, comoNovedad, faltaColumna, faltaTabla, SIN_MIGRACION } from '@/lib/controlHorarioServer';

export const dynamic = 'force-dynamic';

/**
 * Jornada controlada de un operador en un día: lo que vale para liquidar.
 *   PUT    { operatorId, fecha, tramos[], horasExtra, novedad?, llegadaTarde?, observacion? }
 *          tramos vacío: no trabajó (hace falta una novedad). horasExtra: cuántas de las horas trabajadas son extra.
 *          novedad: { tipo, horasPagables } (falta y permiso: 0 h). llegadaTarde: { horaEsperada, horaLlegada } o null.
 *   DELETE ?operatorId=&fecha=  → quita el control del día (horario, novedad y llegada tarde): vuelve a valer el registro.
 * Pide timesheets.control_horario y queda en la auditoría (CONTROL_HORARIO).
 */

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MSG_PERMISO = 'Solo supervisores y administradores pueden usar el control horario.';

const tramoSchema = z.object({
    ingreso: z.string().regex(HORA, 'Ingreso inválido (HH:mm)'),
    egreso: z.string().regex(HORA, 'Egreso inválido (HH:mm)'),
});

const diaSchema = z.object({
    operatorId: z.string().min(1),
    fecha: z.string().regex(FECHA, 'Fecha inválida'),
    tramos: z.array(tramoSchema).max(6, 'Como máximo 6 tramos por jornada'),
    horasExtra: z.number().min(0, 'Las horas extra no pueden ser negativas').max(24),
    novedad: z
        .object({
            tipo: z.enum(NOVEDAD_TIPOS as [string, ...string[]]),
            horasPagables: z.number().min(0, 'Las horas pagables no pueden ser negativas').max(24, 'Como máximo 24 h pagables por día'),
        })
        .nullish(),
    llegadaTarde: z
        .object({
            horaEsperada: z.string().regex(HORA, 'Hora de entrada inválida (HH:mm)'),
            horaLlegada: z.string().regex(HORA, 'Hora de llegada inválida (HH:mm)'),
        })
        .nullish(),
    observacion: z.string().trim().max(500).nullish(),
});

const borrarSchema = z.object({ operatorId: z.string().min(1), fecha: z.string().regex(FECHA, 'Fecha inválida') });

type Dia = { ajuste: AjusteDia | null; novedad: NovedadDia | null; llegadaTarde: LlegadaTardeDia | null };

async function leerDia(tx: Prisma.TransactionClient, operatorId: string, fecha: string) {
    const where = { operatorId_fecha: { operatorId, fecha } };
    const [ajuste, novedad, llegadaTarde] = await Promise.all([
        tx.controlHorarioAjuste.findUnique({ where, select: ajusteSelect(true) }),
        tx.controlHorarioNovedad.findUnique({ where }),
        tx.llegadaTarde.findUnique({ where }),
    ]);
    return { ajuste, novedad, llegadaTarde };
}

function comoDia(d: Awaited<ReturnType<typeof leerDia>>): Dia {
    return {
        ajuste: d.ajuste ? comoAjuste(d.ajuste) : null,
        novedad: d.novedad ? comoNovedad(d.novedad) : null,
        llegadaTarde: d.llegadaTarde ? comoLlegadaTarde(d.llegadaTarde) : null,
    };
}

function errorDeBase(error: unknown, accion: string) {
    if (faltaTabla(error) || faltaColumna(error)) return NextResponse.json({ error: SIN_MIGRACION }, { status: 503 });
    console.error(`${accion} control-horario/dia`, error);
    return NextResponse.json({ error: 'No se pudo guardar el control de la jornada' }, { status: 500 });
}

export async function PUT(req: Request) {
    const acceso = await exigirAcceso(req, ['timesheets.control_horario'], MSG_PERMISO);
    if (acceso instanceof NextResponse) return acceso;

    const parsed = diaSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const { operatorId, fecha, tramos, novedad, llegadaTarde } = parsed.data;
    const observacion = parsed.data.observacion || null;

    // Validaciones de la jornada
    if (tramos.length === 0 && !novedad) {
        return NextResponse.json({ error: 'Cargá el horario trabajado o marcá una novedad (falta, permiso, carpeta médica…).' }, { status: 400 });
    }
    if (tramos.length > 0) {
        const invalido = validarTramos(tramos);
        if (invalido) return NextResponse.json({ error: `${invalido}.` }, { status: 400 });
    }
    const horas = tramos.length > 0 ? horasTramos(tramos) : 0;
    const horasExtra = round2(parsed.data.horasExtra);
    if (horasExtra > horas + 0.001) {
        return NextResponse.json({ error: `Las horas extra (${horasExtra}) no pueden ser más que las horas trabajadas (${horas}).` }, { status: 400 });
    }
    const horasPagables = novedad ? (NOVEDAD_INFO[novedad.tipo as keyof typeof NOVEDAD_INFO].pagable ? round2(novedad.horasPagables) : 0) : 0;
    const minutosTarde = llegadaTarde ? minutosEntre(llegadaTarde.horaEsperada, llegadaTarde.horaLlegada) : null;
    if (llegadaTarde && (minutosTarde === null || minutosTarde <= 0)) {
        return NextResponse.json({ error: 'La llegada tiene que ser posterior a la hora en que tenía que entrar.' }, { status: 400 });
    }

    try {
        const persona = await prisma.operator.findUnique({ where: { id: operatorId }, select: { id: true } });
        if (!persona) return NextResponse.json({ error: 'La persona no existe' }, { status: 404 });

        const where = { operatorId_fecha: { operatorId, fecha } };
        const quien = { id: acceso.userId, nombre: acceso.nombre || null };

        const { anterior, nuevo } = await prisma.$transaction(async tx => {
            const anterior = await leerDia(tx, operatorId, fecha);

            // Horario trabajado
            if (tramos.length > 0) {
                const data = {
                    horaIngreso: tramos[0].ingreso,
                    horaEgreso: tramos[tramos.length - 1].egreso,
                    horas,
                    horasExtra,
                    tramos: tramos.length > 1 ? (tramos as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
                    observacion,
                    ajustadoPorId: quien.id,
                    ajustadoPorNombre: quien.nombre,
                };
                await tx.controlHorarioAjuste.upsert({ where, create: { operatorId, fecha, ...data }, update: data });
            } else if (anterior.ajuste) {
                await tx.controlHorarioAjuste.delete({ where });
            }

            // Novedad
            if (novedad) {
                const data = { tipo: novedad.tipo, horasPagables, observacion, marcadoPorId: quien.id, marcadoPorNombre: quien.nombre };
                await tx.controlHorarioNovedad.upsert({ where, create: { operatorId, fecha, ...data }, update: data });
            } else if (anterior.novedad) {
                await tx.controlHorarioNovedad.delete({ where });
            }

            // Llegada tarde
            if (llegadaTarde) {
                const data = {
                    horaEsperada: llegadaTarde.horaEsperada,
                    horaLlegada: llegadaTarde.horaLlegada,
                    minutos: minutosTarde!,
                    observacion: anterior.llegadaTarde?.observacion ?? null,
                    marcadoPorId: quien.id,
                    marcadoPorNombre: quien.nombre,
                };
                const igual = anterior.llegadaTarde && anterior.llegadaTarde.horaEsperada === data.horaEsperada && anterior.llegadaTarde.horaLlegada === data.horaLlegada;
                if (!igual) await tx.llegadaTarde.upsert({ where, create: { operatorId, fecha, ...data }, update: data });
            } else if (anterior.llegadaTarde) {
                await tx.llegadaTarde.delete({ where });
            }

            return { anterior, nuevo: await leerDia(tx, operatorId, fecha) };
        });

        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: anterior.ajuste || anterior.novedad || anterior.llegadaTarde ? 'UPDATE' : 'CREATE',
            entity: 'CONTROL_HORARIO',
            entityId: `${operatorId}|${fecha}`,
            oldValue: anterior,
            newValue: nuevo,
        });

        return NextResponse.json(comoDia(nuevo));
    } catch (error) {
        return errorDeBase(error, 'PUT');
    }
}

export async function DELETE(req: Request) {
    const acceso = await exigirAcceso(req, ['timesheets.control_horario'], MSG_PERMISO);
    if (acceso instanceof NextResponse) return acceso;
    const { searchParams } = new URL(req.url);
    const parsed = borrarSchema.safeParse({ operatorId: searchParams.get('operatorId'), fecha: searchParams.get('fecha') });
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const { operatorId, fecha } = parsed.data;

    try {
        const where = { operatorId_fecha: { operatorId, fecha } };
        const anterior = await prisma.$transaction(async tx => {
            const anterior = await leerDia(tx, operatorId, fecha);
            if (anterior.ajuste) await tx.controlHorarioAjuste.delete({ where });
            if (anterior.novedad) await tx.controlHorarioNovedad.delete({ where });
            if (anterior.llegadaTarde) await tx.llegadaTarde.delete({ where });
            return anterior;
        });
        if (anterior.ajuste || anterior.novedad || anterior.llegadaTarde) {
            await logAudit({
                userId: acceso.userId,
                userName: acceso.nombre,
                action: 'DELETE',
                entity: 'CONTROL_HORARIO',
                entityId: `${operatorId}|${fecha}`,
                oldValue: anterior,
            });
        }
        return NextResponse.json({ ok: true });
    } catch (error) {
        return errorDeBase(error, 'DELETE');
    }
}
