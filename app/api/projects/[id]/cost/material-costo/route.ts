import { NextRequest, NextResponse } from 'next/server';
import { leerBody, sesion } from '@/lib/presupuestosServicio/sesion';
import { guardarCostoMaterial } from '@/lib/costos/recursos';
import { costoMaterialSchema } from '@/lib/costos/schemas';
import { fallaCostos } from '@/lib/costos/ruta';

/** Corrige el costo unitario de un material en este proyecto. Con null vuelve al del catálogo. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const s = await sesion(req, ['costos.cargar']);
    if (s instanceof NextResponse) return s;
    const body = await leerBody(req, costoMaterialSchema);
    if (body instanceof NextResponse) return body;
    try {
        await guardarCostoMaterial((await params).id, body.data.clave!, body.data.costoUnitario ?? null, s.usuario);
        return NextResponse.json({ ok: true });
    } catch (e) {
        return fallaCostos(e, 'projects/material-costo PUT');
    }
}
