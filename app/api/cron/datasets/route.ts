import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ejecutarDataset, calcularProximaEjecucion, marcarEjecucionesInterrumpidas } from '@/lib/datasetEngine';
import { enviarAvisosDatasets } from '@/lib/datos/avisosDataset';
import type { EventoAlerta } from '@/lib/datos/alertas';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Endpoint para ejecución programada de datasets.
 * Se invoca periódicamente desde un servicio externo (cron-job.org).
 * Ejecuta todos los datasets programados cuya proximaEjecucion ha pasado.
 */
export async function GET(req: NextRequest) {
    // Verificar token de seguridad (mismo patrón que /api/cron/reminders)
    const { searchParams } = new URL(req.url);
    const token = searchParams.get('token');
    const expectedToken = process.env.CRON_SECRET;

    if (!expectedToken) {
        console.error('cron/datasets: CRON_SECRET no está configurado');
        return NextResponse.json({ error: 'CRON_SECRET no configurado' }, { status: 500 });
    }

    if (token !== expectedToken) {
        console.error('Unauthorized cron/datasets access attempt');
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const ahora = new Date();

        // Ejecuciones que quedaron "en curso" porque el proceso se cortó.
        const interrumpidas = await marcarEjecucionesInterrumpidas();

        // Buscar datasets programados cuya próxima ejecución ha pasado
        const datasetsPendientes = await prisma.dataset.findMany({
            where: {
                tipoEjecucion: 'Programada',
                habilitado: true,
                eliminadoEn: null,
                estado: { not: 'Inactivo' },
                proximaEjecucion: { lte: ahora },
            },
            select: {
                id: true,
                codigoDataset: true,
                nombre: true,
                frecuencia: true,
                horaEjecucion: true,
                zonaHoraria: true,
                proximaEjecucion: true,
            },
        });

        if (datasetsPendientes.length === 0) {
            return NextResponse.json({
                success: true,
                message: 'No hay datasets pendientes de ejecución',
                ejecutados: 0,
                interrumpidas,
            });
        }

        const resultados: { id: string; codigo: string; estado: string; error?: string }[] = [];
        // Los avisos de falla se juntan y se mandan al final: un aviso por persona aunque fallen varios.
        const avisos: EventoAlerta[] = [];

        for (const ds of datasetsPendientes) {
            // La próxima ejecución se fija antes de ejecutar, y solo si nadie la cambió desde que se leyó:
            // si dos llamadas del cron coinciden, una sola toma el dataset.
            const proximaEjecucion = calcularProximaEjecucion(
                ds.frecuencia || 'Diario',
                ds.horaEjecucion,
                ds.zonaHoraria
            );
            const tomado = await prisma.dataset.updateMany({
                where: { id: ds.id, proximaEjecucion: ds.proximaEjecucion },
                data: { proximaEjecucion },
            });
            if (tomado.count === 0) continue;

            try {
                await ejecutarDataset(ds.id, { origen: 'programada', avisos });

                resultados.push({
                    id: ds.id,
                    codigo: ds.codigoDataset,
                    estado: 'Exitosa',
                });

                console.log(`[CRON-DATASETS] ✓ ${ds.codigoDataset} ejecutado correctamente`);
            } catch (err: any) {
                resultados.push({
                    id: ds.id,
                    codigo: ds.codigoDataset,
                    estado: 'Error',
                    error: err.message,
                });

                console.error(`[CRON-DATASETS] ✗ ${ds.codigoDataset} falló:`, err.message);
            }
        }

        const exitosos = resultados.filter(r => r.estado === 'Exitosa').length;
        const errores = resultados.filter(r => r.estado === 'Error').length;
        const enviados = await enviarAvisosDatasets(avisos);

        return NextResponse.json({
            success: true,
            message: `${exitosos} datasets ejecutados correctamente, ${errores} con errores`,
            ejecutados: exitosos,
            errores,
            interrumpidas,
            avisos: enviados,
            detalles: resultados,
        });
    } catch (error) {
        console.error('[CRON-DATASETS] Error general:', error);
        return NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }
}
