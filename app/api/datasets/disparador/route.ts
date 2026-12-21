import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { configurarDisparador, destinoDisparador } from '@/lib/datos/disparador';
import { CRON_DATASETS, latidoAtrasado, MINUTOS_SIN_LATIDO } from '@/lib/datos/latidoCron';

export const dynamic = 'force-dynamic';

/**
 * Estado del disparador de los datasets programados: último llamado del cron y si está atrasado con programaciones
 * activas (la pantalla lo avisa). Con `datasets.gestionar`, también si se puede configurar desde acá.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    const [latido, programadas] = await Promise.all([
        prisma.cronLatido.findUnique({ where: { nombre: CRON_DATASETS } }),
        prisma.dataset.count({
            where: { tipoEjecucion: 'Programada', programacionActiva: true, habilitado: true, eliminadoEn: null, estado: { not: 'Inactivo' } },
        }),
    ]);
    const gestiona = auth.puede('datasets.gestionar');
    const destino = gestiona ? destinoDisparador(req.headers.get('x-forwarded-host') ?? req.headers.get('host')) : null;

    return NextResponse.json(
        {
            ultimoLlamado: latido?.ultimoLlamado ?? null,
            programadas,
            atrasado: programadas > 0 && latidoAtrasado(latido?.ultimoLlamado),
            minutosSinLatido: MINUTOS_SIN_LATIDO,
            ...(gestiona
                ? {
                      resultado: latido?.resultado ?? null,
                      configurado: !!latido?.jobExternoId,
                      puedeConfigurar: !!destino && 'url' in destino,
                      motivo: destino && 'motivo' in destino ? destino.motivo : null,
                  }
                : {}),
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
    );
}

/** Crea o actualiza en cron-job.org el trabajo que llama al cron cada 5 minutos. */
export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    const r = await configurarDisparador(req.headers.get('x-forwarded-host') ?? req.headers.get('host'));
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });

    await logAudit({
        userId: auth.userId,
        userName: auth.nombre,
        action: r.creado ? 'CREATE' : 'UPDATE',
        entity: 'DATASET_DISPARADOR',
        entityId: String(r.jobId),
        newValue: { url: r.url, cada: '5 minutos' },
    });
    return NextResponse.json({ success: true, creado: r.creado });
}
