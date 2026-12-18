import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { INCLUIR_RESPONSABLE, comoPlanKpi } from '@/lib/acciones';
import { exigirAcceso } from '@/lib/permisosServer';
import { CAMPOS_DATASET_VINCULADO } from '@/lib/datos/datasetCampos';
import { logAudit } from '@/lib/audit';
import { recalcularAvanceOkr } from '@/lib/okrKpiEngine';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const kpi = await prisma.kpi.findUnique({
            where: { id: params.id },
            include: {
                okr: { select: { id: true, codigoOkr: true, nombre: true } },
                responsableCarga: { select: { id: true, nombreCompleto: true } },
                dataset: { select: CAMPOS_DATASET_VINCULADO },
                historico: {
                    orderBy: { fechaMedicion: 'desc' },
                },
                planesAccion: {
                    include: INCLUIR_RESPONSABLE,
                    orderBy: { createdAt: 'desc' },
                },
            },
        });

        if (!kpi) {
            return NextResponse.json({ error: 'KPI no encontrado' }, { status: 404 });
        }

        // Planes de acción = tareas con KPI (P31): mismo formato que antes
        return NextResponse.json({ ...kpi, planesAccion: kpi.planesAccion.map(comoPlanKpi) });
    } catch (error) {
        console.error('Error fetching KPI:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}

export async function PUT(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await req.json();

        const existing = await prisma.kpi.findUnique({ where: { id: params.id } });
        if (!existing) {
            return NextResponse.json({ error: 'KPI no encontrado' }, { status: 404 });
        }

        const kpi = await prisma.kpi.update({
            where: { id: params.id },
            data: {
                nombre: body.nombre ?? existing.nombre,
                descripcion: body.descripcion !== undefined ? body.descripcion : existing.descripcion,
                formulaCalculo: body.formulaCalculo !== undefined ? body.formulaCalculo : existing.formulaCalculo,
                unidadMedida: body.unidadMedida !== undefined ? body.unidadMedida : existing.unidadMedida,
                valorObjetivo: body.valorObjetivo !== undefined ? parseFloat(body.valorObjetivo) : existing.valorObjetivo,
                valorMinimoAceptable: body.valorMinimoAceptable !== undefined ? (body.valorMinimoAceptable != null ? parseFloat(body.valorMinimoAceptable) : null) : existing.valorMinimoAceptable,
                valorMaximoEsperado: body.valorMaximoEsperado !== undefined ? (body.valorMaximoEsperado != null ? parseFloat(body.valorMaximoEsperado) : null) : existing.valorMaximoEsperado,
                frecuenciaMedicion: body.frecuenciaMedicion !== undefined ? body.frecuenciaMedicion : existing.frecuenciaMedicion,
                responsableCargaId: body.responsableCargaId !== undefined ? (body.responsableCargaId === "" ? null : body.responsableCargaId) : existing.responsableCargaId,
                fuenteDatos: body.fuenteDatos !== undefined ? (body.fuenteDatos === "" ? null : body.fuenteDatos) : existing.fuenteDatos,
                estado: body.estado ?? existing.estado,
                esSgi: typeof body.esSgi === 'boolean' ? body.esSgi : existing.esSgi,
                tipoRegistro: body.tipoRegistro !== undefined ? body.tipoRegistro : existing.tipoRegistro,
                datasetId: body.datasetId !== undefined ? (body.datasetId === "" ? null : body.datasetId) : existing.datasetId,
                campoValor: body.campoValor !== undefined ? body.campoValor : existing.campoValor,
                funcionAgregacion: body.funcionAgregacion !== undefined ? body.funcionAgregacion : existing.funcionAgregacion,
                usuarioModificacionId: auth.userId,
            },
            include: {
                okr: { select: { id: true, codigoOkr: true, nombre: true } },
                responsableCarga: { select: { id: true, nombreCompleto: true } },
                dataset: { select: CAMPOS_DATASET_VINCULADO },
            },
        });

        // Recalculate OKR advance (valor objetivo may have changed)
        await recalcularAvanceOkr(existing.okrId);

        await logAudit({
            userId: auth.userId,
            action: 'UPDATE',
            entity: 'KPI',
            entityId: kpi.id,
            oldValue: existing,
            newValue: kpi,
        });

        return NextResponse.json(kpi);
    } catch (error) {
        console.error('Error updating KPI:', error);
        return NextResponse.json({ error: 'Error del servidor al actualizar KPI' }, { status: 500 });
    }
}
