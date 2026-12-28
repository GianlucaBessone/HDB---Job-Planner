import { NextRequest, NextResponse } from 'next/server';
import { leerBody, sesion } from '@/lib/presupuestosServicio/sesion';
import { borrarCostoProyecto, editarCostoProyecto } from '@/lib/costos/recursos';
import { costoProyectoSchema } from '@/lib/costos/schemas';
import { fallaCostos } from '@/lib/costos/ruta';

type Ctx = { params: Promise<{ id: string; costoId: string }> };

export async function PUT(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['costos.cargar']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, costoProyectoSchema);
    if (body instanceof NextResponse) return body;
    const { id, costoId } = await params;
    try {
        await editarCostoProyecto(id, costoId, body.data as Parameters<typeof editarCostoProyecto>[2], s.usuario);
        return NextResponse.json({ ok: true });
    } catch (e) {
        return fallaCostos(e, 'projects/costos PUT');
    }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['costos.cargar']);
    if (s instanceof NextResponse) return s;
    const { id, costoId } = await params;
    try {
        await borrarCostoProyecto(id, costoId, s.usuario);
        return NextResponse.json({ ok: true });
    } catch (e) {
        return fallaCostos(e, 'projects/costos DELETE');
    }
}
