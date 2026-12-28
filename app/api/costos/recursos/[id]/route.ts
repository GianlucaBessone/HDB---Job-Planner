import { NextRequest, NextResponse } from 'next/server';
import { leerBody, sesion } from '@/lib/presupuestosServicio/sesion';
import { editarRecurso } from '@/lib/costos/recursos';
import { recursoEditarSchema } from '@/lib/costos/schemas';
import { fallaCostos } from '@/lib/costos/ruta';

/** Edita un vehículo o equipo, o lo activa y desactiva. No se borra: los proyectos lo siguen mostrando. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const s = await sesion(req, ['costos.recursos_gestionar']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, recursoEditarSchema);
    if (body instanceof NextResponse) return body;
    try {
        await editarRecurso((await params).id, body.data as Parameters<typeof editarRecurso>[1], s.usuario);
        return NextResponse.json({ ok: true });
    } catch (e) {
        return fallaCostos(e, 'costos/recursos PATCH');
    }
}
