import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sesion, errorJson, esTablaFaltante, responderError } from '@/lib/presupuestosServicio/sesion';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import { recargoEn } from '@/lib/manoObra/costo';

export const dynamic = 'force-dynamic';

/**
 * GET ?clientId= o ?projectId=: recargo sobre el costo hora, el que rige hoy y su historial.
 * En un proyecto sin recargo propio, el que rige es el de su cliente. Se cargan por POST /api/mano-obra/costos.
 */
export async function GET(req: NextRequest) {
    const s = await sesion(req, ['mano_obra.costos_ver', 'mano_obra.costos_gestionar']);
    if (s instanceof NextResponse) return s;
    const projectId = req.nextUrl.searchParams.get('projectId');
    let clientId = req.nextUrl.searchParams.get('clientId');
    if (!projectId && !clientId) return errorJson(400, 'Falta el cliente o el proyecto');
    const select = { id: true, vigenteDesde: true, porcentaje: true, creadoPorNombre: true };
    const orderBy = { vigenteDesde: 'desc' as const };
    try {
        if (projectId) clientId = (await prisma.project.findUnique({ where: { id: projectId }, select: { clientId: true } }))?.clientId ?? null;
        const [recargosProyecto, recargosCliente] = await Promise.all([
            projectId ? prisma.recargoCostoHora.findMany({ where: { projectId }, select, orderBy }) : [],
            clientId ? prisma.recargoCostoHora.findMany({ where: { clientId }, select, orderBy }) : [],
        ]);
        const hoy = hoyArgentina();
        return NextResponse.json(
            { hoy, vigente: recargoEn({ recargosProyecto, recargosCliente }, hoy), historial: projectId ? recargosProyecto : recargosCliente },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (e) {
        if (esTablaFaltante(e)) return errorJson(503, 'Los recargos todavía no están instalados en la base de datos.');
        return responderError(e, 'mano-obra/recargos GET');
    }
}
