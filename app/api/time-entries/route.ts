import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withIdempotency } from '@/lib/idempotency';
import { exigirAcceso } from '@/lib/permisosServer';

import { actualizarRegistro, crearRegistro, eliminarRegistro, ErrorRegistro } from '@/lib/registroHoras';

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const date = searchParams.get('date');
        const from = searchParams.get('from');
        const to = searchParams.get('to');
        const operatorId = searchParams.get('operatorId');
        const projectId = searchParams.get('projectId');

        let where: any = {};
        if (date) where.fecha = date;
        if (from || to) {
            where.fecha = {
                ...(from ? { gte: from } : {}),
                ...(to ? { lte: to } : {})
            };
        }
        if (operatorId) where.operatorId = operatorId;
        if (projectId) where.projectId = projectId;

        // Exclude legacy punch-in records (they have a deviceId).
        // New punch-ins go to the Fichada table. This ensures time-entries only returns manual entries.
        where.deviceId = null;

        const entries = await prisma.timeEntry.findMany({
            where,
            include: {
                project: { select: { nombre: true, cliente: true, codigoProyecto: true } },
                proyectoTarea: { select: { id: true, descripcion: true } },
                ordenTrabajo: { select: { id: true, numeroOT: true, estado: true } },
                operator: { select: { nombreCompleto: true } }
            },
            orderBy: [{ fecha: 'desc' }, { horaIngreso: 'desc' }]
        });

        // Attach causaRegistro as a virtual display name when no project
        // (it's already in the data from prisma)

        return NextResponse.json(entries);
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch time entries' }, { status: 500 });
    }
}

// Formatos que mandan Registro de tiempos y la campana (aprobar una modificación).
const fechaSchema = z.string({ error: 'Falta la fecha' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
/** "HH:mm" (o "HH:mm:ss"); vacío o null cuando no hay hora (p. ej. ausencias). */
const horaSchema = z.union([z.literal(''), z.string().regex(/^\d{1,2}:\d{2}(:\d{2})?$/, 'Hora inválida (HH:mm)')]).nullish();
const idSchema = z.string().trim().max(64);
const textoSchema = z.string().max(2000).nullish();

/** Usuario y rol salen de la sesión: requestUserId / requestUserRole del cuerpo se descartan. */
const postSchema = z.object({
    operatorId: z.string({ error: 'Falta el operador' }).trim().min(1, 'Falta el operador').max(64),
    fecha: fechaSchema,
    projectId: idSchema.nullish(),
    proyectoTareaId: idSchema.nullish(),
    /** null con sinOrdenTrabajo en false: no se eligió. Ausentes: la pantalla no lo pregunta. */
    ordenTrabajoId: idSchema.nullish(),
    sinOrdenTrabajo: z.boolean().optional(),
    causaRegistro: z.string().trim().max(200).nullish(),
    horaIngreso: horaSchema,
    horaEgreso: horaSchema,
    isExtra: z.boolean().optional(),
    isDevolucion: z.boolean().optional(),
    descripcionDevolucion: textoSchema,
});

/** Campos ausentes conservan el valor guardado; null lo borra donde el campo lo admite. */
const putSchema = z.object({
    id: z.string({ error: 'Falta el id del registro' }).trim().min(1, 'Falta el id del registro').max(64),
    fecha: fechaSchema.optional(),
    projectId: idSchema.nullish(),
    proyectoTareaId: idSchema.nullish(),
    /** null con sinOrdenTrabajo en false: no se eligió. Ausentes: la pantalla no lo pregunta. */
    ordenTrabajoId: idSchema.nullish(),
    sinOrdenTrabajo: z.boolean().optional(),
    causaRegistro: z.string().trim().max(200).nullish(),
    horaIngreso: horaSchema,
    horaEgreso: horaSchema,
    estadoConfirmado: z.boolean().optional(),
    isExtra: z.boolean().optional(),
    isDevolucion: z.boolean().optional(),
    descripcionDevolucion: textoSchema,
});

function datosInvalidos(error: z.ZodError) {
    return NextResponse.json({ error: error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
}

export async function POST(req: Request) {
    return withIdempotency(req, async () => {
        try {
            // Usuario y permisos salen de la sesión: se ignoran requestUserId / requestUserRole del cuerpo.
            const acceso = await exigirAcceso(req);
            if (acceso instanceof NextResponse) return acceso;
            const gestionaHoras = acceso.puede('timesheets.gestionar_horas');

            const parsed = postSchema.safeParse(await req.json().catch(() => null));
            if (!parsed.success) return datosInvalidos(parsed.error);
            const { operatorId, projectId, proyectoTareaId, ordenTrabajoId, sinOrdenTrabajo, causaRegistro, fecha, horaIngreso, horaEgreso, isExtra, isDevolucion, descripcionDevolucion } = parsed.data;

            // DEVOLUCIÓN requires a description
            if (isDevolucion && (!descripcionDevolucion || !descripcionDevolucion.trim())) {
                return NextResponse.json({ error: 'Para tipo DEVOLUCIÓN debe ingresar una descripción obligatoria.' }, { status: 400 });
            }

            if (!operatorId || !fecha) {
                console.error("POST Error: Missing required fields", { operatorId, fecha });
                return NextResponse.json({ error: 'Faltan campos obligatorios (Operador o Fecha).' }, { status: 400 });
            }

            // Must have either project or causa, never both
            if (!projectId && !causaRegistro) {
                return NextResponse.json({ error: 'Debe seleccionar un Proyecto o una Causa.' }, { status: 400 });
            }
            if (projectId && causaRegistro) {
                return NextResponse.json({ error: 'No puede seleccionar Proyecto y Causa simultáneamente.' }, { status: 400 });
            }

            if (!gestionaHoras && operatorId !== acceso.userId) {
                return NextResponse.json({ error: 'No tienes permisos para crear registros para otros operadores.' }, { status: 403 });
            }

            // Horas consumidas del proyecto, horas de la orden de trabajo y auditoría: lib/registroHoras.ts
            const { entry, aviso } = await crearRegistro(
                {
                    operatorId, fecha, projectId: projectId || null, proyectoTareaId, ordenTrabajoId, sinOrdenTrabajo, causaRegistro: causaRegistro || null,
                    horaIngreso, horaEgreso, isExtra: isExtra || false, isDevolucion: isDevolucion || false, descripcionDevolucion,
                },
                gestionaHoras,
                { id: acceso.userId, nombre: acceso.nombre }
            );

            return NextResponse.json(aviso ? { ...entry, aviso } : entry, { status: 201 });
        } catch (error: any) {
            if (error instanceof ErrorRegistro) return NextResponse.json({ error: error.message }, { status: error.status });
            console.error("POST Error: ", error);
            return NextResponse.json({ error: error?.message || 'Failed to create time entry' }, { status: 500 });
        }
    });
}


export async function PUT(req: Request) {
    try {
        const acceso = await exigirAcceso(req);
        if (acceso instanceof NextResponse) return acceso;
        const gestionaHoras = acceso.puede('timesheets.gestionar_horas');

        const parsed = putSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return datosInvalidos(parsed.error);
        const { id, projectId, proyectoTareaId, ordenTrabajoId, sinOrdenTrabajo, causaRegistro, fecha, horaIngreso, horaEgreso, estadoConfirmado, isExtra, isDevolucion, descripcionDevolucion } = parsed.data;

        // DEVOLUCIÓN requires a description
        if (isDevolucion && (!descripcionDevolucion || !descripcionDevolucion.trim())) {
            return NextResponse.json({ error: 'Para tipo DEVOLUCIÓN debe ingresar una descripción obligatoria.' }, { status: 400 });
        }

        // Check if existing
        const existing = await prisma.timeEntry.findUnique({ where: { id } });
        if (!existing) return NextResponse.json({ error: 'Entry not found' }, { status: 404 });

        if (!gestionaHoras && existing.operatorId !== acceso.userId) {
            return NextResponse.json({ error: 'No tienes permisos para modificar los registros de otros operadores.' }, { status: 403 });
        }

        // Un día ya confirmado solo lo edita quien gestiona horas
        if (existing.estadoConfirmado && !gestionaHoras) {
            return NextResponse.json({ error: 'No tienes permisos para editar un día ya confirmado.' }, { status: 403 });
        }

        // Edición, horas consumidas del proyecto y auditoría: lib/registroHoras.ts (lo comparte la aprobación de solicitudes)
        const updated = await actualizarRegistro(
            existing,
            { projectId, proyectoTareaId, ordenTrabajoId, sinOrdenTrabajo, causaRegistro, fecha, horaIngreso, horaEgreso, estadoConfirmado, isExtra, isDevolucion, descripcionDevolucion },
            { id: acceso.userId, nombre: acceso.nombre },
            gestionaHoras
        );

        return NextResponse.json(updated);
    } catch (error: any) {
        if (error instanceof ErrorRegistro) return NextResponse.json({ error: error.message }, { status: error.status });
        console.error("PUT Error [Detailed]: ", error, error?.stack);
        return NextResponse.json({ error: error?.message || 'Failed to update time entry' }, { status: 500 });
    }
}

export async function DELETE(req: Request) {
    try {
        const acceso = await exigirAcceso(req);
        if (acceso instanceof NextResponse) return acceso;
        const gestionaHoras = acceso.puede('timesheets.gestionar_horas');

        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');

        if (!id) return NextResponse.json({ error: 'ID is required' }, { status: 400 });

        const existing = await prisma.timeEntry.findUnique({ where: { id } });
        if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

        if (!gestionaHoras && existing.operatorId !== acceso.userId) {
            return NextResponse.json({ error: 'No tienes permisos para eliminar los registros de otros operadores.' }, { status: 403 });
        }

        if (existing.estadoConfirmado && !gestionaHoras) {
            return NextResponse.json({ error: 'No tienes permisos para eliminar un día ya confirmado.' }, { status: 403 });
        }

        await eliminarRegistro(existing, { id: acceso.userId, nombre: acceso.nombre }, gestionaHoras);

        return NextResponse.json({ success: true });
    } catch (error: any) {
        if (error instanceof ErrorRegistro) return NextResponse.json({ error: error.message }, { status: error.status });
        console.error("DELETE Error: ", error);
        return NextResponse.json({ error: error?.message || 'Failed to delete time entry' }, { status: 500 });
    }
}
