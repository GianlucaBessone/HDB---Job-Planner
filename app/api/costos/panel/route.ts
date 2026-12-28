import { NextResponse } from 'next/server';
import { z } from 'zod';
import { exigirAcceso } from '@/lib/permisosServer';
import { filasPanel, guardarMargenMinimo, leerMargenMinimo } from '@/lib/costos/panelServer';
import { facturasPendientes } from '@/lib/costos/facturasServer';
import type { RespuestaPanel } from '@/lib/costos/panel';

export const dynamic = 'force-dynamic';

const SIN_CACHE = { 'Cache-Control': 'private, no-store' };
const SIN_PERMISO = 'No tenés permiso para ver la rentabilidad de los proyectos';

/** Rentabilidad de todos los proyectos. Muestra costos y márgenes totales, así que exige ver el costo de mano de obra. */
export async function GET(req: Request) {
    const acceso = await exigirAcceso(req, ['proyectos.costos'], SIN_PERMISO);
    if (acceso instanceof NextResponse) return acceso;
    if (!acceso.puede('mano_obra.costos_ver') && !acceso.puede('mano_obra.costos_gestionar')) {
        return NextResponse.json({ error: SIN_PERMISO }, { status: 403, headers: SIN_CACHE });
    }
    try {
        const veFacturas = acceso.puede('gastos.ver') || acceso.puede('gastos.gestionar');
        const [margenMinimo, pendientes] = await Promise.all([leerMargenMinimo(), veFacturas ? facturasPendientes() : null]);
        const respuesta: RespuestaPanel = {
            filas: await filasPanel(margenMinimo),
            margenMinimo,
            puedeConfigurar: acceso.puede('mano_obra.costos_gestionar'),
            actualizado: new Date().toISOString(),
            facturasPendientes: pendientes,
        };
        return NextResponse.json(respuesta, { headers: SIN_CACHE });
    } catch (error) {
        console.error('[RENTABILIDAD] no se pudo calcular el panel', error);
        return NextResponse.json({ error: 'No se pudo calcular la rentabilidad. Probá de nuevo en un momento.' }, { status: 500 });
    }
}

const ajuste = z.object({ margenMinimo: z.number().min(0, 'El margen mínimo va de 0 a 99 %').max(99, 'El margen mínimo va de 0 a 99 %') });

/** Margen mínimo aceptable (en %), uno para toda la empresa: por debajo, el proyecto tiene alerta. */
export async function PUT(req: Request) {
    const acceso = await exigirAcceso(req, ['mano_obra.costos_gestionar'], 'No tenés permiso para cambiar el margen mínimo');
    if (acceso instanceof NextResponse) return acceso;
    const datos = ajuste.safeParse(await req.json().catch(() => null));
    if (!datos.success) return NextResponse.json({ error: datos.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    await guardarMargenMinimo(datos.data.margenMinimo);
    return NextResponse.json(datos.data);
}
