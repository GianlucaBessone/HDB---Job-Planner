import { NextRequest, NextResponse } from 'next/server';
import { leerBody, sesion } from '@/lib/presupuestosServicio/sesion';
import { crearRecurso, listarRecursos } from '@/lib/costos/recursos';
import { recursoCrearSchema } from '@/lib/costos/schemas';
import { fallaCostos } from '@/lib/costos/ruta';

export const dynamic = 'force-dynamic';

/** Vehículos y equipos con su costo vigente y su historial. */
export async function GET(req: NextRequest) {
    const s = await sesion(req, ['costos.recursos_gestionar', 'costos.cargar']);
    if (s instanceof NextResponse) return s;
    try {
        return NextResponse.json(await listarRecursos(), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        return fallaCostos(e, 'costos/recursos GET');
    }
}

export async function POST(req: NextRequest) {
    const s = await sesion(req, ['costos.recursos_gestionar']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, recursoCrearSchema);
    if (body instanceof NextResponse) return body;
    try {
        return NextResponse.json(await crearRecurso(body.data as Parameters<typeof crearRecurso>[0], s.usuario), { status: 201 });
    } catch (e) {
        return fallaCostos(e, 'costos/recursos POST');
    }
}
