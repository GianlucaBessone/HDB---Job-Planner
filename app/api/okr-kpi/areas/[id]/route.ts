import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { textoUsos } from '@/lib/okr/objetivos';
import { areaEdicionEsquema, mensajeZod } from '@/lib/okr/esquemas';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Renombrar, ordenar, activar o desactivar. Desactivar un área desactiva también sus sectores. */
export async function PUT(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const parsed = areaEdicionEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const d = parsed.data;

        const existing = await prisma.areaOrganizacional.findUnique({ where: { id: params.id } });
        if (!existing) return NextResponse.json({ error: 'Área no encontrada' }, { status: 404 });
        if (d.activa === true && existing.padreId) {
            const padre = await prisma.areaOrganizacional.findUnique({ where: { id: existing.padreId }, select: { activa: true, nombre: true } });
            if (padre && !padre.activa) return NextResponse.json({ error: `Activá primero el área "${padre.nombre}"` }, { status: 409 });
        }

        const area = await prisma.$transaction(async tx => {
            const a = await tx.areaOrganizacional.update({ where: { id: params.id }, data: d });
            if (d.nombre !== undefined && d.nombre !== existing.nombre && !existing.padreId) {
                // El texto viejo sigue al día para lo que todavía lo lee.
                await tx.okr.updateMany({ where: { areaId: params.id }, data: { areaResponsable: d.nombre } });
            }
            if (d.activa === false && !existing.padreId) {
                await tx.areaOrganizacional.updateMany({ where: { padreId: params.id }, data: { activa: false } });
            }
            return a;
        });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'UPDATE', entity: 'AREA_ORGANIZACIONAL', entityId: area.id, oldValue: existing, newValue: area });
        return NextResponse.json(area);
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return NextResponse.json({ error: 'Ya hay un área o sector con ese nombre en el mismo lugar' }, { status: 409 });
        }
        console.error('Error updating area:', error);
        return NextResponse.json({ error: 'No se pudo guardar el área' }, { status: 500 });
    }
}

/** Solo sin uso: un área o sector que usa algún objetivo (aun dado de baja) o que tiene sectores se desactiva. */
export async function DELETE(req: NextRequest, { params: paramsPromise }: Params) {
    const params = await paramsPromise;
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const area = await prisma.areaOrganizacional.findUnique({
            where: { id: params.id },
            include: { _count: { select: { okrsArea: true, okrsSector: true, kpisArea: true, kpisSector: true, sectores: true } } },
        });
        if (!area) return NextResponse.json({ error: 'Área no encontrada' }, { status: 404 });
        // Cuenta también los dados de baja: borrarla les quitaría el área.
        const usos = area._count.okrsArea + area._count.okrsSector;
        const usosKpi = area._count.kpisArea + area._count.kpisSector;
        if (area._count.sectores > 0) return NextResponse.json({ error: 'Tiene sectores: borralos o desactivá el área' }, { status: 409 });
        if (usos + usosKpi > 0) return NextResponse.json({ error: `La ${usos + usosKpi === 1 ? 'usa' : 'usan'} ${textoUsos(usos, usosKpi)}: desactivala en vez de borrarla` }, { status: 409 });

        const { _count, ...datos } = area;
        await prisma.areaOrganizacional.delete({ where: { id: params.id } });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'DELETE', entity: 'AREA_ORGANIZACIONAL', entityId: params.id, oldValue: datos });
        return NextResponse.json({ success: true });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2003' || error.code === 'P2014')) {
            return NextResponse.json({ error: 'Está en uso: desactivala en vez de borrarla' }, { status: 409 });
        }
        console.error('Error deleting area:', error);
        return NextResponse.json({ error: 'No se pudo borrar el área' }, { status: 500 });
    }
}
