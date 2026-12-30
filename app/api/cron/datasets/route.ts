import { timingSafeEqual } from 'crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { correrCronDatasets } from '@/lib/datos/cronDatasets';
import { FILTRO_PROGRAMADOS, sincronizarDisparador } from '@/lib/datos/disparador';
import { CRON_DATASETS, registrarLlamado, registrarResultado } from '@/lib/datos/latidoCron';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function iguales(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

/** `Authorization: Bearer CRON_SECRET` (lo que configura el disparador) o `?token=` (llamadores anteriores). */
function autorizado(req: NextRequest, secreto: string): boolean {
    const encabezado = req.headers.get('authorization') ?? '';
    const bearer = encabezado.toLowerCase().startsWith('bearer ') ? encabezado.slice(7).trim() : '';
    const token = bearer || new URL(req.url).searchParams.get('token') || '';
    return !!token && iguales(token, secreto);
}

/**
 * Ejecuta los datasets programados que vencieron (lib/datos/cronDatasets.ts). Lo llama un trabajo de
 * cron-job.org a las horas en que hay algo programado (ver lib/datos/disparador.ts).
 *
 * Responde enseguida y trabaja después de responder (`after`), así el servicio externo no corta la llamada por tiempo
 * aunque haya consultas largas. El resultado queda en el latido (`CronLatido`) y en el historial de cada dataset.
 * `?esperar=1` trabaja antes de responder y devuelve el resultado (para probarlo a mano).
 */
async function manejar(req: NextRequest) {
    const secreto = process.env.CRON_SECRET;
    if (!secreto) {
        console.error('cron/datasets: CRON_SECRET no está configurado');
        return NextResponse.json({ error: 'CRON_SECRET no configurado' }, { status: 500 });
    }
    if (!autorizado(req, secreto)) {
        console.error('cron/datasets: llamado sin autorización');
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await registrarLlamado(CRON_DATASETS);

    const correr = async () => {
        try {
            const resultado = await correrCronDatasets();
            await registrarResultado(CRON_DATASETS, { ...resultado, fin: new Date().toISOString() });
            if (resultado.pendientes > 0 || resultado.interrumpidas > 0) {
                console.log(`[CRON-DATASETS] ${resultado.ejecutados} ok, ${resultado.errores} con error, ${resultado.pospuestos} pospuestos`);
            }
            await sincronizarDisparador({ reintentarPronto: resultado.pospuestos > 0 });
            return resultado;
        } catch (error) {
            console.error('[CRON-DATASETS] Error general:', error);
            await registrarResultado(CRON_DATASETS, { error: error instanceof Error ? error.message : String(error), fin: new Date().toISOString() })
                .catch(() => undefined);
            return null;
        }
    };

    if (new URL(req.url).searchParams.get('esperar') === '1') {
        const resultado = await correr();
        return resultado
            ? NextResponse.json({ success: true, ...resultado })
            : NextResponse.json({ error: 'Error del servidor' }, { status: 500 });
    }

    // Lo que ya estaba vencido, para la respuesta (el detalle queda en el latido).
    const vencidos = await prisma.dataset.count({
        where: { ...FILTRO_PROGRAMADOS, proximaEjecucion: { lte: new Date() } },
    });
    after(correr);
    return NextResponse.json({ success: true, aceptado: true, vencidos });
}

export const GET = manejar;
export const POST = manejar;
