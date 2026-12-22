import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { generateCodigoOkr } from '@/lib/codeGenerator';
import { mensajeZod, okrEsquema } from '@/lib/okr/esquemas';
import { CAMPOS_AUDITORIA_OKR, listarOkrs, validarAreaSector } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

/**
 * Objetivos con sus indicadores, avance y motivos de atención (filas livianas: sin históricos completos).
 * `?eliminados=1` lista los dados de baja (requiere `okr.eliminar`).
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const eliminados = new URL(req.url).searchParams.get('eliminados') === '1';
        if (eliminados && !auth.puede('okr.eliminar')) {
            return NextResponse.json({ error: 'No tenés permiso para ver los objetivos dados de baja' }, { status: 403 });
        }
        return NextResponse.json(await listarOkrs({ eliminados }));
    } catch (error) {
        console.error('Error fetching OKRs:', error);
        return NextResponse.json({ error: 'No se pudieron leer los objetivos' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = okrEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const d = parsed.data;

        const area = await validarAreaSector(d.areaId ?? null, d.sectorId ?? null);
        if (area.error) return NextResponse.json({ error: area.error }, { status: 400 });

        const codigoOkr = await generateCodigoOkr();
        const okr = await prisma.okr.create({
            data: {
                codigoOkr,
                nombre: d.nombre,
                descripcion: d.descripcion ?? null,
                tipo: d.tipo,
                areaId: d.areaId ?? null,
                sectorId: d.sectorId ?? null,
                areaResponsable: area.nombreArea,
                responsableId: d.responsableId ?? null,
                fechaInicio: d.fechaInicio ? new Date(d.fechaInicio) : null,
                fechaFin: d.fechaFin ? new Date(d.fechaFin) : null,
                frecuenciaRevision: d.frecuenciaRevision ?? null,
                metaGlobal: d.metaGlobal ?? null,
                estado: d.estado ?? 'Activo',
                observaciones: d.observaciones ?? null,
                usuarioCreacionId: auth.userId,
                usuarioModificacionId: auth.userId,
            },
            select: CAMPOS_AUDITORIA_OKR,
        });

        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'CREATE', entity: 'OKR', entityId: okr.id, newValue: okr });

        return NextResponse.json(okr, { status: 201 });
    } catch (error) {
        console.error('Error creating OKR:', error);
        return NextResponse.json({ error: 'No se pudo crear el objetivo' }, { status: 500 });
    }
}
