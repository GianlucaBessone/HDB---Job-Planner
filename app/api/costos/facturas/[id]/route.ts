import { NextRequest, NextResponse } from 'next/server';
import { errorJson, leerBody, sesion } from '@/lib/presupuestosServicio/sesion';
import { asignarFactura, detalleFactura } from '@/lib/costos/facturasServer';
import { asignacionFacturaSchema } from '@/lib/costos/schemas';
import { fallaCostos } from '@/lib/costos/ruta';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['gastos.ver', 'gastos.gestionar']);
    if (s instanceof NextResponse) return s;
    try {
        return NextResponse.json(await detalleFactura((await params).id), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        return fallaCostos(e, 'costos/facturas/[id] GET');
    }
}

/** Reparte la factura entre proyectos: cambia el costo de los proyectos, así que exige las dos funciones. */
export async function PUT(req: NextRequest, { params }: Ctx) {
    const s = await sesion(req, ['costos.cargar']);
    if (s instanceof NextResponse) return s;
    if (!s.acceso.puede('gastos.ver') && !s.acceso.puede('gastos.gestionar')) return errorJson(403, 'No tenés permiso para ver las facturas de proveedores');
    const body = await leerBody(req, asignacionFacturaSchema);
    if (body instanceof NextResponse) return body;
    try {
        await asignarFactura((await params).id, body.data.lineas, s.usuario);
        return NextResponse.json({ ok: true });
    } catch (e) {
        return fallaCostos(e, 'costos/facturas/[id] PUT');
    }
}
