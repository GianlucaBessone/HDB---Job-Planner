import { NextResponse } from 'next/server';
import { dataLayer } from '@/lib/dataLayer';
import { prisma } from '@/lib/prisma';
import { withIdempotency } from '@/lib/idempotency';
import { exigirAcceso } from '@/lib/permisosServer';
import { asignadosDeVacaciones } from '@/lib/vacaciones';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/planning
 *   ?fecha=YYYY-MM-DD           → la agenda de ese día ({ blocks }).
 *   ?desde=YYYY-MM-DD&hasta=... → las agendas del rango (máx. 31 días), para la planificación semanal.
 */
export async function GET(req: Request) {
    const url = new URL(req.url);
    const desde = url.searchParams.get('desde');
    const hasta = url.searchParams.get('hasta');
    if (desde || hasta) {
        if (!desde || !hasta || !FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) {
            return NextResponse.json({ error: 'Rango de fechas inválido' }, { status: 400 });
        }
        if (Date.parse(hasta) - Date.parse(desde) > 31 * 86_400_000) {
            return NextResponse.json({ error: 'El rango no puede superar los 31 días' }, { status: 400 });
        }
        const plannings = await prisma.planning.findMany({
            where: { fecha: { gte: desde, lte: hasta } },
            select: { fecha: true, blocks: true },
            orderBy: { fecha: 'asc' },
        });
        return NextResponse.json({ plannings });
    }
    const fecha = url.searchParams.get('fecha');
    if (!fecha) return NextResponse.json({ error: 'Fecha required' }, { status: 400 });
    const planning = await dataLayer.getPlanningByDate(fecha);
    return NextResponse.json(planning || { blocks: [] });
}

// El GET sigue con solo sesión: Fichado lo usa para saber dónde está asignado cada operario.
export async function POST(req: Request) {
    const acceso = await exigirAcceso(req, ['planificacion.gestionar'], 'No tenés permiso para modificar la planificación');
    if (acceso instanceof NextResponse) return acceso;

    return withIdempotency(req, async () => {
        const { fecha, blocks } = await req.json();
        // Nadie de vacaciones puede quedar asignado ese día
        const deVacaciones = await asignadosDeVacaciones(fecha, blocks);
        if (deVacaciones.length > 0) {
            const quien = deVacaciones.join(', ');
            return NextResponse.json(
                { error: `${quien} ${deVacaciones.length === 1 ? 'está' : 'están'} de vacaciones el ${fecha}. Sacalos de la agenda para guardar.` },
                { status: 409 }
            );
        }
        const planning = await dataLayer.savePlanning(fecha, blocks);

        return NextResponse.json(planning);
    });
}

