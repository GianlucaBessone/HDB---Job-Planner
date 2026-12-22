import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { CAMPOS_DATASET_VINCULADO } from '@/lib/datos/datasetCampos';
import { logAudit } from '@/lib/audit';
import { generateCodigoKpi } from '@/lib/codeGenerator';
import { recalcularAvanceOkr } from '@/lib/okrKpiEngine';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const { searchParams } = new URL(req.url);
        const okrId = searchParams.get('okrId');
        const estado = searchParams.get('estado');

        // Los dados de baja (y los de objetivos dados de baja) no se listan.
        const where: any = { eliminadoEn: null, okr: { eliminadoEn: null } };
        if (okrId) where.okrId = okrId;
        if (estado) where.estado = estado;

        const kpis = await prisma.kpi.findMany({
            where,
            include: {
                okr: { select: { id: true, codigoOkr: true, nombre: true } },
                responsableCarga: { select: { id: true, nombreCompleto: true } },
                dataset: { select: CAMPOS_DATASET_VINCULADO },
                historico: {
                    orderBy: { fechaMedicion: 'desc' },
                    take: 10,
                },
                _count: { select: { historico: true, planesAccion: true } },
            },
            orderBy: { codigoKpi: 'asc' },
        });

        return NextResponse.json(kpis);
    } catch (error) {
        console.error('Error fetching KPIs:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await req.json();

        if (!body.okrId || !body.nombre || body.valorObjetivo === undefined) {
            return NextResponse.json({ error: 'okrId, nombre y valorObjetivo son obligatorios' }, { status: 400 });
        }

        // Verify OKR exists
        const okr = await prisma.okr.findFirst({ where: { id: body.okrId, eliminadoEn: null } });
        if (!okr) {
            return NextResponse.json({ error: 'OKR no encontrado' }, { status: 404 });
        }

        const codigoKpi = await generateCodigoKpi();

        const kpi = await prisma.kpi.create({
            data: {
                codigoKpi,
                okrId: body.okrId,
                nombre: body.nombre,
                descripcion: body.descripcion || null,
                formulaCalculo: body.formulaCalculo || null,
                unidadMedida: body.unidadMedida || null,
                valorObjetivo: parseFloat(body.valorObjetivo),
                valorMinimoAceptable: body.valorMinimoAceptable != null ? parseFloat(body.valorMinimoAceptable) : null,
                valorMaximoEsperado: body.valorMaximoEsperado != null ? parseFloat(body.valorMaximoEsperado) : null,
                frecuenciaMedicion: body.frecuenciaMedicion || null,
                responsableCargaId: body.responsableCargaId || null,
                fuenteDatos: body.fuenteDatos || null,
                estado: 'Activo',
                esSgi: body.esSgi === true,
                tipoRegistro: body.tipoRegistro || 'Manual',
                datasetId: body.datasetId || null,
                campoValor: body.campoValor || null,
                funcionAgregacion: body.funcionAgregacion || null,
                usuarioCreacionId: auth.userId,
                usuarioModificacionId: auth.userId,
            },
            include: {
                okr: { select: { id: true, codigoOkr: true, nombre: true } },
                responsableCarga: { select: { id: true, nombreCompleto: true } },
                dataset: { select: CAMPOS_DATASET_VINCULADO },
            },
        });

        // Recalculate OKR advance
        await recalcularAvanceOkr(body.okrId);

        await logAudit({
            userId: auth.userId,
            action: 'CREATE',
            entity: 'KPI',
            entityId: kpi.id,
            newValue: kpi,
        });

        return NextResponse.json(kpi, { status: 201 });
    } catch (error) {
        console.error('Error creating KPI:', error);
        return NextResponse.json({ error: 'Error del servidor al crear KPI' }, { status: 500 });
    }
}
