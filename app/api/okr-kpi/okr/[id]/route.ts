import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { recalcularAvanceOkr } from '@/lib/okrKpiEngine';
import { bajaEsquema, mensajeZod, okrEdicionEsquema } from '@/lib/okr/esquemas';
import { bajaOkr, CAMPOS_AUDITORIA_OKR, respuestaDeError, validarAreaSector } from '@/lib/okr/servidor';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const okr = await prisma.okr.findFirst({
            where: { id: params.id, eliminadoEn: null },
            include: {
                responsable: { select: { id: true, nombreCompleto: true } },
                area: { select: { id: true, nombre: true } },
                sector: { select: { id: true, nombre: true } },
                kpis: {
                    where: { eliminadoEn: null },
                    include: {
                        responsableCarga: { select: { id: true, nombreCompleto: true } },
                        historico: { orderBy: { fechaMedicion: 'desc' }, take: 20 },
                        planesAccion: { orderBy: { createdAt: 'desc' } },
                        _count: { select: { historico: true, planesAccion: true } },
                    },
                    orderBy: { codigoKpi: 'asc' },
                },
            },
        });
        if (!okr) return NextResponse.json({ error: 'Objetivo no encontrado' }, { status: 404 });
        return NextResponse.json(okr);
    } catch (error) {
        console.error('Error fetching OKR:', error);
        return NextResponse.json({ error: 'No se pudo leer el objetivo' }, { status: 500 });
    }
}

export async function PUT(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = okrEdicionEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const d = parsed.data;

        const existing = await prisma.okr.findFirst({ where: { id: params.id, eliminadoEn: null }, select: CAMPOS_AUDITORIA_OKR });
        if (!existing) return NextResponse.json({ error: 'Objetivo no encontrado' }, { status: 404 });

        // Lo que no llega queda como estaba; las reglas se miran con el resultado.
        const areaId = d.areaId !== undefined ? d.areaId : existing.areaId;
        const sectorId = d.sectorId !== undefined ? d.sectorId : d.areaId !== undefined && d.areaId !== existing.areaId ? null : existing.sectorId;
        const fechaInicio = d.fechaInicio !== undefined ? d.fechaInicio : existing.fechaInicio?.toISOString().slice(0, 10) ?? null;
        const fechaFin = d.fechaFin !== undefined ? d.fechaFin : existing.fechaFin?.toISOString().slice(0, 10) ?? null;
        if (fechaInicio && fechaFin && fechaFin < fechaInicio) {
            return NextResponse.json({ error: 'La fecha de fin no puede ser anterior a la de inicio' }, { status: 400 });
        }
        const area = await validarAreaSector(areaId, sectorId, { areaId: existing.areaId, sectorId: existing.sectorId });
        if (area.error) return NextResponse.json({ error: area.error }, { status: 400 });

        const okr = await prisma.okr.update({
            where: { id: params.id },
            data: {
                ...(d.nombre !== undefined && { nombre: d.nombre }),
                ...(d.descripcion !== undefined && { descripcion: d.descripcion }),
                ...(d.tipo !== undefined && { tipo: d.tipo }),
                areaId,
                sectorId,
                areaResponsable: area.nombreArea,
                ...(d.responsableId !== undefined && { responsableId: d.responsableId }),
                fechaInicio: fechaInicio ? new Date(fechaInicio) : null,
                fechaFin: fechaFin ? new Date(fechaFin) : null,
                ...(d.frecuenciaRevision !== undefined && { frecuenciaRevision: d.frecuenciaRevision }),
                ...(d.metaGlobal !== undefined && { metaGlobal: d.metaGlobal }),
                ...(d.estado !== undefined && { estado: d.estado }),
                ...(d.observaciones !== undefined && { observaciones: d.observaciones }),
                usuarioModificacionId: auth.userId,
            },
            select: CAMPOS_AUDITORIA_OKR,
        });

        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'OKR', entityId: okr.id, oldValue: existing, newValue: okr });
        await recalcularAvanceOkr(params.id);

        return NextResponse.json(okr);
    } catch (error) {
        console.error('Error updating OKR:', error);
        return NextResponse.json({ error: 'No se pudo guardar el objetivo' }, { status: 500 });
    }
}

/** Baja lógica (requiere `okr.eliminar`): motivo, código escrito si hay registros, e `incluirKpis` si tiene indicadores. */
export async function DELETE(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.eliminar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const parsed = bajaEsquema.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });

        const { okr, impacto } = await bajaOkr(params.id, parsed.data, auth.userId);
        await logAudit({
            userId: auth.userId,
            userName: auth.nombre,
            action: 'DELETE',
            entity: 'OKR',
            entityId: params.id,
            oldValue: { ...okr, eliminadoEn: null, eliminadoPorId: null, motivoEliminacion: null },
            metadata: {
                bajaLogica: true,
                motivo: parsed.data.motivo,
                kpis: (impacto.kpis ?? []).map(k => k.codigoKpi),
                registros: impacto.registros,
                planesCerrados: impacto.planesCerrados,
            },
        });
        return NextResponse.json({ success: true, kpis: (impacto.kpis ?? []).length });
    } catch (error) {
        const r = respuestaDeError(error);
        if (r) return NextResponse.json(r.cuerpo, { status: r.estado });
        console.error('Error deleting OKR:', error);
        return NextResponse.json({ error: 'No se pudo dar de baja el objetivo' }, { status: 500 });
    }
}
