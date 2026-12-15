import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { calcularInforme } from '@/lib/informesOperativos/calculo';
import { periodoDe } from '@/lib/informesOperativos/tipos';
import { SIN_CACHE, esTablaInformesFaltante, periodoSchema, respuestaError } from '@/lib/informesOperativos/servicio';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * GET /api/informes-operativos/vista-previa?tipo=semanal&fecha=2026-12-10 — calcula el informe del período que
 * contiene la fecha, sin guardarlo. Indica si ya existe un informe para ese período.
 */
export async function GET(req: Request) {
    const acceso = await exigirAcceso(req, ['informes_operativos.ver', 'informes_operativos.gestionar'], 'No tenés permiso para ver los informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    const sp = new URL(req.url).searchParams;
    const parsed = periodoSchema.safeParse({ tipo: sp.get('tipo'), fecha: sp.get('fecha') });
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const periodo = periodoDe(parsed.data.tipo, parsed.data.fecha);
    try {
        const [datos, existente] = await Promise.all([
            calcularInforme(periodo),
            prisma.informeOperativo
                .findUnique({ where: { tipo_periodoDesde: { tipo: periodo.tipo, periodoDesde: periodo.desde } }, select: { id: true, estado: true } })
                .catch((e) => {
                    if (esTablaInformesFaltante(e)) return null;
                    throw e;
                }),
        ]);
        return NextResponse.json({ datos, existente }, { headers: SIN_CACHE });
    } catch (e) {
        return respuestaError(e, 'vista previa');
    }
}
