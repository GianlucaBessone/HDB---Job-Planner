import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { generateCodigoDataset } from '@/lib/codeGenerator';
import { Prisma } from '@prisma/client';
import { validarSQL } from '@/lib/datasetEngine';
import { aVersion2, compilarVisual } from '@/lib/datos/compilador';
import { CAMPOS_DATASET, CAMPOS_DATASET_LISTADO, datasetParaAuditoria } from '@/lib/datos/datasetCampos';
import { datasetEsquema, mensajeZod } from '@/lib/datos/datasetEsquema';
import { sincronizarDisparador } from '@/lib/datos/disparador';
import { categoriaValida, suscribirResponsable, ultimasEjecuciones } from '@/lib/datos/datasetsServidor';
import { describirProgramacion, estadoProgramacion, programacionDeDataset } from '@/lib/datos/programacion';
import { ZONA_HORARIA_PREDETERMINADA, zonaValida } from '@/lib/datos/zonaHoraria';

export const dynamic = 'force-dynamic';

const SIN_PROXIMAS = 'La programación no tiene ejecuciones futuras: revisá la fecha (una sola vez) o la fecha de fin. Para guardarla igual, pausala.';

/**
 * Listado liviano de datasets (sin la consulta): categoría, responsable, usos, última ejecución,
 * programación en palabras y si quien consulta lo sigue. Los dados de baja no aparecen.
 * Filtros opcionales: `estado`, `habilitado`, `categoriaId` (`sin` para los que no tienen).
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const { searchParams } = new URL(req.url);
        const estado = searchParams.get('estado');
        const habilitado = searchParams.get('habilitado');
        const categoriaId = searchParams.get('categoriaId');

        const where: Record<string, unknown> = { eliminadoEn: null };
        if (estado) where.estado = estado;
        if (habilitado !== null) where.habilitado = habilitado === 'true';
        if (categoriaId) where.categoriaId = categoriaId === 'sin' ? null : categoriaId;

        const [datasets, suscripciones] = await Promise.all([
            prisma.dataset.findMany({
                where,
                select: {
                    ...CAMPOS_DATASET_LISTADO,
                    categoria: { select: { id: true, nombre: true, orden: true } },
                    responsable: { select: { id: true, nombreCompleto: true } },
                    _count: { select: { kpisAsociados: { where: { eliminadoEn: null } }, historico: true, suscripciones: true } },
                },
                orderBy: { codigoDataset: 'asc' },
            }),
            prisma.datasetSuscripcion.findMany({
                where: { operatorId: auth.userId },
                select: { datasetId: true, categoriaId: true },
            }),
        ]);

        const ultimas = await ultimasEjecuciones(datasets.map((d) => d.id));
        const sigoDataset = new Set(suscripciones.map((s) => s.datasetId).filter(Boolean));
        const sigoCategoria = new Set(suscripciones.map((s) => s.categoriaId).filter(Boolean));

        return NextResponse.json(
            datasets.map((d) => {
                const programacion = programacionDeDataset(d);
                return {
                    ...d,
                    programacion,
                    programacionTexto: describirProgramacion(programacion),
                ultima: ultimas.get(d.id) ?? null,
                siguiendo: sigoDataset.has(d.id),
                    siguiendoPorCategoria: !!d.categoriaId && sigoCategoria.has(d.categoriaId),
                };
            }),
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (error) {
        console.error('Error fetching datasets:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = datasetEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const body = parsed.data;

        if (!(await categoriaValida(body.categoriaId))) {
            return NextResponse.json({ error: 'La categoría elegida no existe o está desactivada' }, { status: 400 });
        }

        let consultaSQL = body.consultaSQL?.trim() ? body.consultaSQL : null;
        const zonaHoraria = body.zonaHoraria ? zonaValida(body.zonaHoraria) : ZONA_HORARIA_PREDETERMINADA;
        const variables = body.variables ?? [];

        // Visual: el SQL guardado es siempre el que sale de la definición (y la definición queda en la versión 2).
        let definicionVisual = body.definicionVisual ?? undefined;
        if (body.modoConsulta === 'Visual') {
            const compilado = compilarVisual(body.definicionVisual, { zonaHoraria });
            if (!compilado.sql) {
                return NextResponse.json({ error: 'La consulta visual está incompleta', detalles: compilado.problemas }, { status: 400 });
            }
            consultaSQL = compilado.sql;
            definicionVisual = aVersion2(body.definicionVisual);
        }

        if (consultaSQL) {
            const validacion = validarSQL(consultaSQL, variables as any, zonaHoraria);
            if (!validacion.valido) {
                return NextResponse.json({ error: 'SQL inválido', detalles: validacion.errores }, { status: 400 });
            }
        }

        const codigoDataset = await generateCodigoDataset();

        const programacion = body.programacion ?? null;
        const programacionActiva = body.programacionActiva !== false;
        const { tipoEjecucion, proximaEjecucion } = estadoProgramacion(programacion, programacionActiva, zonaHoraria);
        if (programacion && programacionActiva && !proximaEjecucion) {
            return NextResponse.json({ error: SIN_PROXIMAS }, { status: 400 });
        }

        const dataset = await prisma.dataset.create({
            data: {
                codigoDataset,
                nombre: body.nombre,
                descripcion: body.descripcion ?? null,
                responsableId: body.responsableId ?? null,
                categoriaId: body.categoriaId ?? null,
                habilitado: body.habilitado !== false,
                modoConsulta: body.modoConsulta ?? 'SQL',
                consultaSQL,
                definicionVisual: definicionVisual as any,
                variables: variables as any,
                tipoEjecucion,
                programacion: programacion ? (programacion as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
                programacionActiva,
                zonaHoraria,
                proximaEjecucion,
                timeoutSegundos: body.timeoutSegundos ?? 30,
                limiteRegistros: body.limiteRegistros ?? 10000,
                usuarioCreacionId: auth.userId,
            },
            select: {
                ...CAMPOS_DATASET,
                responsable: { select: { id: true, nombreCompleto: true } },
            },
        });

        await suscribirResponsable(dataset.id, dataset.responsableId, auth.userId);
        if (programacion) after(() => sincronizarDisparador());

        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: 'CREATE',
            entity: 'DATASET',
            entityId: dataset.id,
            newValue: datasetParaAuditoria(dataset),
        });

        return NextResponse.json(dataset, { status: 201 });
    } catch (error: any) {
        console.error('Error creating dataset:', error);
        return NextResponse.json({ error: 'Error del servidor al crear dataset' }, { status: 500 });
    }
}
