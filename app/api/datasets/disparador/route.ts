import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { configurarDisparador, destinoDisparador, FILTRO_PROGRAMADOS } from '@/lib/datos/disparador';
import { CRON_DATASETS, disparadorAtrasado } from '@/lib/datos/latidoCron';

export const dynamic = 'force-dynamic';

/**
 * Estado del disparador de los datasets programados: último llamado del cron y si hay ejecuciones vencidas que no
 * tomó (la pantalla lo avisa). Con `datasets.gestionar`, también si se puede configurar desde acá.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['datasets.usar', 'datasets.gestionar']);
    if (auth instanceof NextResponse) return auth;

    const [latido, resumen] = await Promise.all([
        prisma.cronLatido.findUnique({ where: { nombre: CRON_DATASETS } }),
        prisma.dataset.aggregate({ where: FILTRO_PROGRAMADOS, _count: true, _min: { proximaEjecucion: true } }),
    ]);
    const programadas = resumen._count;
    const gestiona = auth.puede('datasets.gestionar');
    const destino = gestiona ? destinoDisparador(req.headers.get('x-forwarded-host') ?? req.headers.get('host')) : null;

    return NextResponse.json(
        {
            ultimoLlamado: latido?.ultimoLlamado ?? null,
            programadas,
            atrasado: programadas > 0 && disparadorAtrasado(latido?.ultimoLlamado, resumen._min.proximaEjecucion),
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

/** Crea o actualiza en cron-job.org el trabajo que llama al cron a las horas programadas. */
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
        newValue: { url: r.url },
    });
    return NextResponse.json({ success: true, creado: r.creado });
}
