import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { ordenesParaHoras } from '@/lib/ot/horasServer';

export const dynamic = 'force-dynamic';

/** GET /api/ordenes-trabajo/para-horas?proyectoId= — órdenes en las que se pueden cargar horas de ese proyecto. */
export async function GET(req: NextRequest) {
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const proyectoId = req.nextUrl.searchParams.get('proyectoId');
    if (!proyectoId) return NextResponse.json({ error: 'Falta el proyecto' }, { status: 400 });
    try {
        return NextResponse.json(await ordenesParaHoras(proyectoId, acceso.puede('timesheets.gestionar_horas')), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        console.error('Error en ordenes-trabajo/para-horas:', e);
        return NextResponse.json({ error: 'No se pudieron cargar las órdenes de trabajo' }, { status: 500 });
    }
}
