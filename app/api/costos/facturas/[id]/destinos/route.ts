import { NextRequest, NextResponse } from 'next/server';
import { errorJson, sesion } from '@/lib/presupuestosServicio/sesion';
import { destinosDeFactura } from '@/lib/costos/facturasServer';
import { fallaCostos } from '@/lib/costos/ruta';

/** GET ?projectId= — lo que ya está cargado en ese proyecto y la factura podría respaldar. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const s = await sesion(req, ['costos.cargar']);
    if (s instanceof NextResponse) return s;
    if (!s.acceso.puede('gastos.ver') && !s.acceso.puede('gastos.gestionar')) return errorJson(403, 'No tenés permiso para ver las facturas de proveedores');
    const projectId = req.nextUrl.searchParams.get('projectId');
    if (!projectId) return errorJson(400, 'Falta el proyecto');
    try {
        return NextResponse.json(await destinosDeFactura((await params).id, projectId), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        return fallaCostos(e, 'costos/facturas/destinos GET');
    }
}
