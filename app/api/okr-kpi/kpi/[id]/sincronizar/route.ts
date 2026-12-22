import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { CAMPOS_DATASET_VINCULADO } from '@/lib/datos/datasetCampos';
import { logAudit } from '@/lib/audit';
import { recalcularTrasNuevaMedicion } from '@/lib/okrKpiEngine';
import { ejecutarDataset, extraerValorParaKpi } from '@/lib/datasetEngine';
import { respuestaErrorDataset } from '@/lib/datos/apiDatasets';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const kpi = await prisma.kpi.findFirst({
            where: { id: params.id, eliminadoEn: null },
            include: { dataset: { select: CAMPOS_DATASET_VINCULADO } }
        });

        if (!kpi) {
            return NextResponse.json({ error: 'KPI no encontrado' }, { status: 404 });
        }

        if (kpi.tipoRegistro !== 'Dataset' || !kpi.datasetId || !kpi.dataset) {
            return NextResponse.json({ error: 'El KPI no está configurado para registro vía Dataset o no tiene dataset asignado' }, { status: 400 });
        }

        if (!kpi.campoValor) {
            return NextResponse.json({ error: 'El KPI no tiene configurado el campoValor para extraer los datos' }, { status: 400 });
        }

        // Ejecutar el dataset
        const resultado = await ejecutarDataset(kpi.datasetId, {
            usuarioId: auth.userId,
            usuarioNombre: auth.nombre,
            origen: 'kpi',
            kpiId: kpi.id,
        });

        // Extraer el valor para el KPI
        const valorObtenidoRaw = extraerValorParaKpi(resultado.datos, kpi.campoValor, kpi.funcionAgregacion);

        if (valorObtenidoRaw === null) {
            return NextResponse.json({ error: 'No se pudo obtener un valor numérico válido desde el Dataset para el campo indicado' }, { status: 400 });
        }

        // Redondear a 2 decimales
        let valorObtenido = Math.round(valorObtenidoRaw * 100) / 100;

        const usuarioNombre = auth.nombre || null;

        // Crear medición
        const medicion = await prisma.kpiHistorico.create({
            data: {
                kpiId: params.id,
                fechaMedicion: new Date(),
                valorObtenido,
                comentario: `Sincronización automática desde Dataset: ${kpi.dataset.codigoDataset}`,
                usuarioRegistroId: auth.userId,
                usuarioRegistroNombre: usuarioNombre,
            },
        });

        // Recalcular estado del KPI y del OKR
        await recalcularTrasNuevaMedicion(params.id);

        await logAudit({
            userId: auth.userId,
            action: 'UPDATE',
            entity: 'KPI_MEDICION',
            entityId: medicion.id,
            newValue: medicion,
            metadata: { kpiId: params.id, datasetId: kpi.datasetId },
        });

        return NextResponse.json({ success: true, valorObtenido }, { status: 201 });
    } catch (error) {
        return respuestaErrorDataset(error, 'Error del servidor al sincronizar', 'Error syncing KPI');
    }
}

