import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { ejecutarDataset, extraerValorParaKpi } from '@/lib/datasetEngine';
import { respuestaErrorDataset } from '@/lib/datos/apiDatasets';
import { frecuenciaEfectiva, periodoActual } from '@/lib/okr/periodos';
import { WHERE_KPI_VISIBLE, ZONA_KPI, filaKpi, registrarValor } from '@/lib/okr/kpiServidor';
import { respuestaDeError } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/**
 * Actualiza un indicador automático: ejecuta su dataset y guarda el valor como registro del período en curso
 * (reemplaza el de una actualización anterior del mismo período; los reemplazados se conservan).
 */
export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const kpi = await prisma.kpi.findFirst({
            where: { id: params.id, ...WHERE_KPI_VISIBLE },
            select: { id: true, codigoKpi: true, tipoRegistro: true, datasetId: true, campoValor: true, funcionAgregacion: true, frecuenciaMedicion: true, dataset: { select: { codigoDataset: true, eliminadoEn: true } } },
        });
        if (!kpi) return NextResponse.json({ error: 'Indicador no encontrado' }, { status: 404 });
        if (kpi.tipoRegistro !== 'Dataset' || !kpi.datasetId || !kpi.dataset) {
            return NextResponse.json({ error: 'El indicador no toma sus valores de un dataset.' }, { status: 400 });
        }
        if (kpi.dataset.eliminadoEn) return NextResponse.json({ error: `El dataset ${kpi.dataset.codigoDataset} está dado de baja.` }, { status: 409 });
        if (!kpi.campoValor && kpi.funcionAgregacion?.toUpperCase() !== 'COUNT') {
            return NextResponse.json({ error: 'Falta elegir el campo del dataset del que sale el valor.' }, { status: 400 });
        }

        const resultado = await ejecutarDataset(kpi.datasetId, { usuarioId: auth.userId, usuarioNombre: auth.nombre, origen: 'kpi', kpiId: kpi.id });
        const valor = extraerValorParaKpi(resultado.datos, kpi.campoValor ?? '*', kpi.funcionAgregacion);
        if (valor === null) {
            return NextResponse.json(
                { error: resultado.datos.length === 0 ? `El dataset ${kpi.dataset.codigoDataset} no devolvió filas.` : `El campo "${kpi.campoValor}" no tiene valores numéricos en el resultado del dataset.` },
                { status: 422 }
            );
        }

        const periodo = periodoActual(frecuenciaEfectiva(kpi.frecuenciaMedicion), new Date(), ZONA_KPI);
        const r = await registrarValor(
            kpi.id,
            { periodo: periodo.clave, valor, observaciones: `Actualización desde el dataset ${kpi.dataset.codigoDataset}` },
            { userId: auth.userId, nombre: auth.nombre ?? null },
            { origen: 'automatico', ejecucionId: resultado.ejecucionId ?? null }
        );
        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: r.anterior ? 'UPDATE' : 'CREATE',
            entity: 'KPI_MEDICION',
            entityId: r.registro.id,
            oldValue: r.anterior ?? undefined,
            newValue: r.registro,
            metadata: { kpiId: kpi.id, kpiCodigo: kpi.codigoKpi, periodo: periodo.clave, reemplaza: r.anterior?.id ?? null, datasetId: kpi.datasetId, ejecucionId: resultado.ejecucionId ?? null },
        });

        return NextResponse.json({ registro: r.registro, valor: r.registro.valorObtenido, periodo, kpi: await filaKpi(kpi.id) }, { status: 201 });
    } catch (error) {
        const e = respuestaDeError(error);
        if (e) return NextResponse.json(e.cuerpo, { status: e.estado });
        return respuestaErrorDataset(error, 'No se pudo actualizar el indicador', 'Error syncing KPI');
    }
}
