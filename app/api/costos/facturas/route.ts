import { NextRequest, NextResponse } from 'next/server';
import { sesion } from '@/lib/presupuestosServicio/sesion';
import { listarFacturas } from '@/lib/costos/facturasServer';
import { fallaCostos } from '@/lib/costos/ruta';

export const dynamic = 'force-dynamic';

/** Facturas de proveedores con su reparto entre proyectos. */
export async function GET(req: NextRequest) {
    const s = await sesion(req, ['gastos.ver', 'gastos.gestionar']);
    if (s instanceof NextResponse) return s;
    try {
        return NextResponse.json({ facturas: await listarFacturas() }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        return fallaCostos(e, 'costos/facturas GET');
    }
}
