import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { generateCodigoDataset } from '@/lib/codeGenerator';
import { validarSQL, calcularProximaEjecucion, construirSQLDesdeVisual, DefinicionVisual } from '@/lib/datasetEngine';
import { CAMPOS_DATASET, datasetParaAuditoria } from '@/lib/datos/datasetCampos';
import { ZONA_HORARIA_PREDETERMINADA, zonaValida } from '@/lib/datos/zonaHoraria';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const { searchParams } = new URL(req.url);
        const estado = searchParams.get('estado');
        const habilitado = searchParams.get('habilitado');

        const where: any = {};
        if (estado) where.estado = estado;
        if (habilitado !== null && habilitado !== undefined) {
            where.habilitado = habilitado === 'true';
        }

        const datasets = await prisma.dataset.findMany({
            where,
            select: {
                ...CAMPOS_DATASET,
                responsable: { select: { id: true, nombreCompleto: true } },
                _count: { select: { kpisAsociados: true, historico: true, graficosAsociados: true } },
            },
            orderBy: { codigoDataset: 'asc' },
        });

        return NextResponse.json(datasets);
    } catch (error) {
        console.error('Error fetching datasets:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await req.json();

        if (!body.nombre) {
            return NextResponse.json({ error: 'El nombre es obligatorio' }, { status: 400 });
        }

        let consultaSQL = body.consultaSQL || null;
        const zonaHoraria = body.zonaHoraria ? zonaValida(body.zonaHoraria) : ZONA_HORARIA_PREDETERMINADA;

        // Si es visual y hay definición, compilar el SQL
        if (body.modoConsulta === 'Visual' && body.definicionVisual) {
            try {
                if (body.definicionVisual.tablas?.length > 0 && body.definicionVisual.campos?.length > 0) {
                    consultaSQL = construirSQLDesdeVisual(body.definicionVisual as DefinicionVisual);
                }
            } catch (err: any) {
                return NextResponse.json({
                    error: `Error al generar SQL visual: ${err.message}`,
                }, { status: 400 });
            }
        }

        // Validar SQL si se proporciona
        if (consultaSQL) {
            const validacion = validarSQL(consultaSQL, body.variables, zonaHoraria);
            if (!validacion.valido) {
                return NextResponse.json({
                    error: 'SQL inválido',
                    detalles: validacion.errores,
                }, { status: 400 });
            }
        }

        const codigoDataset = await generateCodigoDataset();

        // Calcular próxima ejecución si es programada
        let proximaEjecucion: Date | null = null;
        if (body.tipoEjecucion === 'Programada' && body.frecuencia) {
            proximaEjecucion = calcularProximaEjecucion(body.frecuencia, body.horaEjecucion, zonaHoraria);
        }

        const dataset = await prisma.dataset.create({
            data: {
                codigoDataset,
                nombre: body.nombre,
                descripcion: body.descripcion || null,
                responsableId: body.responsableId || null,
                habilitado: body.habilitado !== false,
                modoConsulta: body.modoConsulta || 'SQL',
                consultaSQL: consultaSQL,
                definicionVisual: body.definicionVisual || null,
                variables: body.variables || [],
                tipoEjecucion: body.tipoEjecucion || 'Manual',
                cronExpresion: body.cronExpresion || null,
                frecuencia: body.frecuencia || null,
                horaEjecucion: body.horaEjecucion || null,
                zonaHoraria,
                proximaEjecucion,
                timeoutSegundos: Number(body.timeoutSegundos) || 30,
                limiteRegistros: Number(body.limiteRegistros) || 10000,
                usuarioCreacionId: auth.userId,
            },
            select: {
                ...CAMPOS_DATASET,
                responsable: { select: { id: true, nombreCompleto: true } },
            },
        });

        await logAudit({
            userId: auth.userId,
            action: 'CREATE',
            entity: 'DATASET',
            entityId: dataset.id,
            newValue: datasetParaAuditoria(dataset),
        });

        return NextResponse.json(dataset, { status: 201 });
    } catch (error: any) {
        console.error('Error creating dataset:', error);
        return NextResponse.json({ 
            error: 'Error del servidor al crear dataset',
            detalles: error?.message ? [error.message] : undefined,
        }, { status: 500 });
    }
}
