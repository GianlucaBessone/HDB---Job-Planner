import { NextRequest, NextResponse } from 'next/server';
import { sesion } from '@/lib/presupuestosServicio/sesion';
import { usarLoFacturado } from '@/lib/costos/facturasServer';
import { fallaCostos } from '@/lib/costos/ruta';

/** Corrige el costo cargado para que valga lo que se facturó. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; costoId: string }> }) {
    const s = await sesion(req, ['costos.cargar']);
    if (s instanceof NextResponse) return s;
    const { id, costoId } = await params;
    try {
        await usarLoFacturado(id, costoId, s.usuario);
        return NextResponse.json({ ok: true });
    } catch (e) {
        return fallaCostos(e, 'projects/costos/facturado POST');
    }
}
