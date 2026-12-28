import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { esTablaFaltante, responderError, sesion } from '@/lib/presupuestosServicio/sesion';
import { veCostosPrevistos } from '@/lib/presupuestosServicio/costosPermiso';
import { listarRecursos } from '@/lib/costos/recursos';
import { TARIFA_INICIAL, fromISODate, hoyISO, type ValoresTarifa } from '@/lib/viajes';

export const dynamic = 'force-dynamic';

/** GET: vehículos y equipos activos y valores de viáticos para cotizar. Los costos, solo con permiso para verlos. */
export async function GET(req: NextRequest) {
    const s = await sesion(req, ['presupuestos.gestionar']);
    if (s instanceof NextResponse) return s;
    try {
        const ve = veCostosPrevistos(s.acceso);
        const [recursos, tarifa] = await Promise.all([
            listarRecursos().then((r) => r.recursos).catch((e) => {
                if (esTablaFaltante(e)) return [];
                throw e;
            }),
            ve ? prisma.viajeTarifa.findFirst({ where: { vigenciaDesde: { lte: fromISODate(hoyISO()) } }, orderBy: [{ vigenciaDesde: 'desc' }, { createdAt: 'desc' }], select: { valores: true } }) : null,
        ]);
        return NextResponse.json({
            recursos: recursos.filter((r) => r.activo).map((r) => ({
                id: r.id, nombre: r.nombre, clase: r.clase, identificacion: r.identificacion, unidad: r.unidad, ...(ve ? { costo: r.costo } : {}),
            })),
            tarifa: ve ? { ...TARIFA_INICIAL, ...((tarifa?.valores as Partial<ValoresTarifa>) || {}) } : null,
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        return responderError(e, 'presupuestos-servicio/recursos');
    }
}
