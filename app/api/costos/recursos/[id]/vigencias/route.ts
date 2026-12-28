import { NextRequest, NextResponse } from 'next/server';
import { errorJson, leerBody, sesion } from '@/lib/presupuestosServicio/sesion';
import { borrarCostoRecurso, guardarCostoRecurso } from '@/lib/costos/recursos';
import { vigenciaRecursoSchema } from '@/lib/costos/schemas';
import { fallaCostos } from '@/lib/costos/ruta';

type Ctx = { params: Promise<{ id: string }> };

/** Costo de un vehículo o equipo desde una fecha. Lo ya cargado en proyectos no cambia. */
export async function POST(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['costos.recursos_gestionar']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, vigenciaRecursoSchema);
    if (body instanceof NextResponse) return body;
    try {
        await guardarCostoRecurso((await params).id, body.data as Parameters<typeof guardarCostoRecurso>[1], s.usuario);
        return NextResponse.json({ message: 'Costo guardado' });
    } catch (e) {
        return fallaCostos(e, 'costos/recursos vigencias POST');
    }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['costos.recursos_gestionar']);
    if (s instanceof NextResponse) return s;
    const vigencia = req.nextUrl.searchParams.get('id');
    if (!vigencia) return errorJson(400, 'Datos inválidos');
    try {
        await borrarCostoRecurso((await params).id, vigencia, s.usuario);
        return NextResponse.json({ message: 'Registro eliminado' });
    } catch (e) {
        return fallaCostos(e, 'costos/recursos vigencias DELETE');
    }
}
