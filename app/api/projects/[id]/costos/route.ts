import { NextRequest, NextResponse } from 'next/server';
import { leerBody, sesion } from '@/lib/presupuestosServicio/sesion';
import { crearCostoProyecto } from '@/lib/costos/recursos';
import { costoProyectoSchema } from '@/lib/costos/schemas';
import { fallaCostos } from '@/lib/costos/ruta';

/** Carga un vehículo, equipo, subcontrato u otro costo al proyecto. Se leen con GET /api/projects/[id]/cost. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const s = await sesion(req, ['costos.cargar']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, costoProyectoSchema);
    if (body instanceof NextResponse) return body;
    try {
        return NextResponse.json(await crearCostoProyecto((await params).id, body.data as Parameters<typeof crearCostoProyecto>[1], s.usuario), { status: 201 });
    } catch (e) {
        return fallaCostos(e, 'projects/costos POST');
    }
}
