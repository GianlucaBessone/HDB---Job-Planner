/**
 * Envío de avisos de falla y recuperación de datasets: aviso interno (Activity) y push (OneSignal).
 * Qué se avisa y a quién se decide en lib/datos/alertas.ts; acá se leen las suscripciones y se manda.
 * Un error al avisar nunca hace fallar la ejecución: se registra en el log y sigue.
 */
import { prisma } from '@/lib/prisma';
import { sendPushNotification } from '@/lib/onesignal';
import { getAccesoDeUsuario } from '@/lib/permisosServer';
import { agruparAvisos, claveEventos, textoAviso, type EventoAlerta } from './alertas';

export async function enviarAvisosDatasets(
    eventos: readonly EventoAlerta[],
    opciones: { excluir?: readonly string[] } = {}
): Promise<{ avisos: number; destinatarios: number }> {
    if (eventos.length === 0) return { avisos: 0, destinatarios: 0 };
    try {
        const datasetIds = Array.from(new Set(eventos.map((e) => e.datasetId)));
        const categoriaIds = Array.from(new Set(eventos.map((e) => e.categoriaId).filter((c): c is string => !!c)));

        const suscripciones = await prisma.datasetSuscripcion.findMany({
            where: {
                OR: [
                    { datasetId: { in: datasetIds } },
                    ...(categoriaIds.length > 0 ? [{ categoriaId: { in: categoriaIds } }] : []),
                ],
            },
            select: { operatorId: true, datasetId: true, categoriaId: true, avisarRecuperacion: true, push: true },
        });
        if (suscripciones.length === 0) return { avisos: 0, destinatarios: 0 };

        // Solo usuarios activos que todavía pueden usar datasets (el permiso pudo cambiar después de suscribirse).
        const ids = Array.from(new Set(suscripciones.map((s) => s.operatorId)));
        const accesos = await Promise.all(ids.map((id) => getAccesoDeUsuario(id)));
        const habilitados = new Set(
            accesos.filter((a) => a.activo && (a.puede('datasets.usar') || a.puede('datasets.gestionar'))).map((a) => a.userId)
        );

        const porPersona = agruparAvisos(eventos, suscripciones, {
            excluir: opciones.excluir,
            habilitado: (id) => habilitados.has(id),
        });
        if (porPersona.length === 0) return { avisos: 0, destinatarios: 0 };

        // Quienes reciben los mismos eventos comparten un aviso.
        const grupos = new Map<string, { eventos: EventoAlerta[]; personas: string[]; push: string[] }>();
        for (const p of porPersona) {
            const clave = claveEventos(p.eventos);
            const g = grupos.get(clave) ?? { eventos: p.eventos, personas: [], push: [] };
            g.personas.push(p.operatorId);
            if (p.push) g.push.push(p.operatorId);
            grupos.set(clave, g);
        }

        for (const g of Array.from(grupos.values())) {
            const { titulo, mensaje, url } = textoAviso(g.eventos);
            const soloRecuperacion = g.eventos.every((e) => e.tipo === 'recuperacion');
            const tipo = soloRecuperacion ? 'DATASET_RECUPERADO' : 'DATASET_FALLA';
            const unico = g.eventos.length === 1 ? g.eventos[0] : null;
            await prisma.activity.create({
                data: {
                    type: tipo,
                    priority: soloRecuperacion ? 'NORMAL' : 'HIGH',
                    category: 'Datos',
                    title: titulo,
                    message: mensaje,
                    entityType: 'dataset',
                    entityId: unico ? unico.datasetId : null,
                    metadata: {
                        url,
                        eventos: g.eventos.map((e) => ({ tipo: e.tipo, datasetId: e.datasetId, ejecucionId: e.ejecucionId })),
                    },
                    recipients: { create: g.personas.map((operatorId) => ({ operatorId })) },
                },
            });
            if (g.push.length > 0) {
                await sendPushNotification({ userIds: g.push, title: titulo, message: mensaje, data: { type: tipo, url } }).catch((e) =>
                    console.error('[DATASETS] no se pudo enviar el push', e)
                );
            }
        }
        return { avisos: grupos.size, destinatarios: porPersona.length };
    } catch (e) {
        console.error('[DATASETS] no se pudieron enviar los avisos de falla', e);
        return { avisos: 0, destinatarios: 0 };
    }
}
