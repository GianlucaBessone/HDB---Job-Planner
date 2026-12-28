import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { sesion, leerBody, responderError } from '@/lib/presupuestosServicio/sesion';
import { guardarValoresHora, valoresHoraProyecto } from '@/lib/manoObra/proyecto';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** GET: valor hora que se cobra en el proyecto por posición y persona, y el que heredaría si queda vacío. */
export async function GET(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['proyectos.costos']);
    if (s instanceof NextResponse) return s;
    try {
        return NextResponse.json(await valoresHoraProyecto((await params).id), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        return responderError(e, 'projects/[id]/valores-hora GET');
    }
}

const cambio = z.object({
    id: z.string().min(1).max(64),
    // null = quitar el valor del proyecto y volver al del cliente o la posición
    valorHora: z.number().min(0, 'El valor no puede ser negativo').max(10_000_000, 'El valor es demasiado alto').nullable(),
});
const putSchema = z.object({ posiciones: z.array(cambio).max(50).default([]), personas: z.array(cambio).max(200).default([]) });

/** PUT: guarda solo los valores que vienen. No aplica a proyectos con presupuesto (409). */
export async function PUT(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['proyectos.costos']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, putSchema);
    if (body instanceof NextResponse) return body;
    try {
        await guardarValoresHora((await params).id, body.data as Parameters<typeof guardarValoresHora>[1], s.usuario);
        return NextResponse.json({ message: 'Valores hora del proyecto guardados' });
    } catch (e) {
        return responderError(e, 'projects/[id]/valores-hora PUT');
    }
}
