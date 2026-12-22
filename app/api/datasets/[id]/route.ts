import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { Prisma } from '@prisma/client';
import { validarSQL } from '@/lib/datasetEngine';
import { aVersion2, compilarVisual } from '@/lib/datos/compilador';
import { estadoProgramacion, leerProgramacion, programacionDeDataset } from '@/lib/datos/programacion';
import { CAMPOS_DATASET, datasetParaAuditoria } from '@/lib/datos/datasetCampos';
import { datasetEdicionEsquema, mensajeZod } from '@/lib/datos/datasetEsquema';
import { categoriaValida, suscribirResponsable } from '@/lib/datos/datasetsServidor';
import { zonaValida } from '@/lib/datos/zonaHoraria';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Dataset completo (con la consulta), para editarlo o duplicarlo. */
export async function GET(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const dataset = await prisma.dataset.findFirst({
            where: { id: params.id, eliminadoEn: null },
            select: {
                ...CAMPOS_DATASET,
                fallasConsecutivas: true,
                categoria: { select: { id: true, nombre: true } },
                responsable: { select: { id: true, nombreCompleto: true } },
                kpisAsociados: { where: { eliminadoEn: null }, select: { id: true, codigoKpi: true, nombre: true, estadoCumplimiento: true } },
                graficosAsociados: { select: { id: true, codigoGrafico: true, nombre: true } },
            },
        });

        if (!dataset) {
            return NextResponse.json({ error: 'Dataset no encontrado' }, { status: 404 });
        }
        return NextResponse.json(dataset, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching dataset:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

export async function PUT(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = datasetEdicionEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const body = parsed.data;

        const existing = await prisma.dataset.findFirst({ where: { id: params.id, eliminadoEn: null }, select: CAMPOS_DATASET });
        if (!existing) {
            return NextResponse.json({ error: 'Dataset no encontrado' }, { status: 404 });
        }
        if (body.categoriaId !== undefined && body.categoriaId !== existing.categoriaId && !(await categoriaValida(body.categoriaId))) {
            return NextResponse.json({ error: 'La categoría elegida no existe o está desactivada' }, { status: 400 });
        }

        let consultaSQL = body.consultaSQL !== undefined ? (body.consultaSQL?.trim() ? body.consultaSQL : null) : existing.consultaSQL;
        const modoConsulta = body.modoConsulta ?? existing.modoConsulta;
        let definicionVisual = body.definicionVisual !== undefined ? body.definicionVisual : existing.definicionVisual;
        const zonaHoraria = body.zonaHoraria ? zonaValida(body.zonaHoraria) : existing.zonaHoraria;

        // Visual: el SQL guardado es siempre el que sale de la definición (y la definición queda en la versión 2).
        // Solo se recompila si cambia algo de la consulta: activar o desactivar no depende de ella.
        const tocaConsulta = body.modoConsulta !== undefined || body.definicionVisual !== undefined || body.zonaHoraria !== undefined;
        if (modoConsulta === 'Visual' && tocaConsulta) {
            const compilado = compilarVisual(definicionVisual, { zonaHoraria });
            if (!compilado.sql) {
                return NextResponse.json({ error: 'La consulta visual está incompleta', detalles: compilado.problemas }, { status: 400 });
            }
            consultaSQL = compilado.sql;
            definicionVisual = aVersion2(definicionVisual) as any;
        }

        const variables = body.variables !== undefined ? body.variables : existing.variables;

        if (consultaSQL) {
            const validacion = validarSQL(consultaSQL, variables as any, zonaHoraria);
            if (!validacion.valido) {
                return NextResponse.json({ error: 'SQL inválido', detalles: validacion.errores }, { status: 400 });
            }
        }

        // La próxima ejecución se recalcula con la programación que queda (la vieja se convierte a la nueva).
        const programacion = body.programacion !== undefined ? body.programacion : programacionDeDataset(existing);
        const programacionActiva = body.programacionActiva ?? existing.programacionActiva;
        const { tipoEjecucion, proximaEjecucion } = estadoProgramacion(programacion, programacionActiva, zonaHoraria);
        // Solo se exige una ejecución futura al cambiar la programación o reactivarla: una "una sola vez" que ya
        // corrió no impide editar la consulta.
        const tocaProgramacion = body.programacion !== undefined && JSON.stringify(body.programacion) !== JSON.stringify(leerProgramacion(existing.programacion))
            || (body.programacionActiva === true && !existing.programacionActiva);
        if (programacion && programacionActiva && !proximaEjecucion && tocaProgramacion) {
            return NextResponse.json({
                error: 'La programación no tiene ejecuciones futuras: revisá la fecha (una sola vez) o la fecha de fin. Para guardarla igual, pausala.',
            }, { status: 400 });
        }

        const dataset = await prisma.dataset.update({
            where: { id: params.id },
            data: {
                nombre: body.nombre ?? existing.nombre,
                descripcion: body.descripcion !== undefined ? body.descripcion : existing.descripcion,
                responsableId: body.responsableId !== undefined ? body.responsableId : existing.responsableId,
                categoriaId: body.categoriaId !== undefined ? body.categoriaId : existing.categoriaId,
                estado: body.estado ?? existing.estado,
                habilitado: body.habilitado ?? existing.habilitado,
                modoConsulta,
                consultaSQL,
                definicionVisual: (definicionVisual ?? undefined) as any,
                variables: (variables ?? []) as any,
                tipoEjecucion,
                programacion: programacion ? (programacion as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
                // Una programación que ya no tiene ejecuciones (vencida o "una sola vez" que ya corrió) queda pausada.
                programacionActiva: programacionActiva && (!programacion || !!proximaEjecucion),
                zonaHoraria,
                proximaEjecucion,
                timeoutSegundos: body.timeoutSegundos ?? existing.timeoutSegundos,
                limiteRegistros: body.limiteRegistros ?? existing.limiteRegistros,
            },
            select: {
                ...CAMPOS_DATASET,
                responsable: { select: { id: true, nombreCompleto: true } },
            },
        });

        if (dataset.responsableId !== existing.responsableId) {
            await suscribirResponsable(dataset.id, dataset.responsableId, auth.userId);
        }

        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: 'UPDATE',
            entity: 'DATASET',
            entityId: dataset.id,
            oldValue: datasetParaAuditoria(existing),
            newValue: datasetParaAuditoria(dataset),
        });

        return NextResponse.json(dataset);
    } catch (error: any) {
        console.error('Error updating dataset:', error);
        return NextResponse.json({ error: 'Error del servidor al actualizar dataset' }, { status: 500 });
    }
}

const bajaEsquema = z.object({
    motivo: z.string({ error: 'Escribí el motivo de la eliminación' }).trim().min(3, 'Escribí el motivo de la eliminación').max(1000),
});

/**
 * Baja lógica: el dataset deja de verse y de ejecutarse, y su historial queda. Si lo usa un KPI o un
 * gráfico no se elimina (respuesta 409 con la lista), para no dejar indicadores sin datos.
 */
export async function DELETE(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = bajaEsquema.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

        const existing = await prisma.dataset.findFirst({
            where: { id: params.id, eliminadoEn: null },
            select: {
                ...CAMPOS_DATASET,
                kpisAsociados: { where: { eliminadoEn: null }, select: { id: true, codigoKpi: true, nombre: true } },
                graficosAsociados: { select: { id: true, codigoGrafico: true, nombre: true } },
            },
        });
        if (!existing) {
            return NextResponse.json({ error: 'Dataset no encontrado' }, { status: 404 });
        }

        const usos = [
            ...existing.kpisAsociados.map((k) => ({ tipo: 'kpi' as const, id: k.id, codigo: k.codigoKpi, nombre: k.nombre })),
            ...existing.graficosAsociados.map((g) => ({ tipo: 'grafico' as const, id: g.id, codigo: g.codigoGrafico, nombre: g.nombre })),
        ];
        if (usos.length > 0) {
            return NextResponse.json(
                {
                    error: `No se puede eliminar: lo usan ${usos.length === 1 ? 'un indicador o gráfico' : `${usos.length} indicadores o gráficos`}. Quitalo de ahí o desactivá el dataset.`,
                    usos,
                },
                { status: 409 }
            );
        }

        // Solo si nadie lo dio de baja mientras tanto.
        const baja = await prisma.dataset.updateMany({
            where: { id: params.id, eliminadoEn: null },
            data: {
                eliminadoEn: new Date(),
                eliminadoPorId: auth.userId,
                motivoEliminacion: parsed.data.motivo,
                habilitado: false,
                proximaEjecucion: null,
            },
        });
        if (baja.count === 0) {
            return NextResponse.json({ error: 'Dataset no encontrado' }, { status: 404 });
        }

        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: 'DELETE',
            entity: 'DATASET',
            entityId: params.id,
            oldValue: datasetParaAuditoria(existing),
            metadata: { motivo: parsed.data.motivo, bajaLogica: true },
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error deleting dataset:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
