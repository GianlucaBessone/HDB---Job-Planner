import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { areaEsquema, mensajeZod } from '@/lib/okr/esquemas';
import type { AreaFila } from '@/lib/okr/tipos';

export const dynamic = 'force-dynamic';

/** Áreas con sus sectores y cuántos objetivos e indicadores usan cada uno. Las desactivadas también vienen (`activa`). */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.ver', 'okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const filas = await prisma.areaOrganizacional.findMany({
            select: {
                id: true, nombre: true, padreId: true, orden: true, activa: true,
                _count: {
                    select: {
                        okrsArea: { where: { eliminadoEn: null } },
                        okrsSector: { where: { eliminadoEn: null } },
                        kpisArea: { where: { eliminadoEn: null } },
                        kpisSector: { where: { eliminadoEn: null } },
                    },
                },
            },
            orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
        });
        const comoFila = (f: (typeof filas)[number]): AreaFila => ({
            id: f.id, nombre: f.nombre, padreId: f.padreId, orden: f.orden, activa: f.activa,
            usos: f._count.okrsArea + f._count.okrsSector, usosKpi: f._count.kpisArea + f._count.kpisSector, sectores: [],
        });
        const areas = filas.filter(f => !f.padreId).map(comoFila);
        for (const s of filas.filter(f => f.padreId)) areas.find(a => a.id === s.padreId)?.sectores.push(comoFila(s));
        return NextResponse.json(areas);
    } catch (error) {
        console.error('Error fetching areas:', error);
        return NextResponse.json({ error: 'No se pudieron leer las áreas' }, { status: 500 });
    }
}

/** Nueva área, o sector si llega `padreId`. */
export async function POST(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    try {
        const parsed = areaEsquema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
        const d = parsed.data;

        if (d.padreId) {
            const padre = await prisma.areaOrganizacional.findUnique({ where: { id: d.padreId }, select: { padreId: true, activa: true, nombre: true } });
            if (!padre) return NextResponse.json({ error: 'El área no existe' }, { status: 400 });
            if (padre.padreId) return NextResponse.json({ error: 'Un sector no puede tener sectores' }, { status: 400 });
            if (!padre.activa) return NextResponse.json({ error: `El área "${padre.nombre}" está desactivada: activala primero` }, { status: 409 });
        }
        const ultimo = await prisma.areaOrganizacional.aggregate({ where: { padreId: d.padreId ?? null }, _max: { orden: true } });
        const area = await prisma.areaOrganizacional.create({
            data: { nombre: d.nombre, padreId: d.padreId ?? null, orden: d.orden ?? (ultimo._max.orden ?? 0) + 10, activa: d.activa ?? true },
        });
        await logAudit({ userId: auth.userId, userName: auth.nombre, action: 'CREATE', entity: 'AREA_ORGANIZACIONAL', entityId: area.id, newValue: area });
        return NextResponse.json(area, { status: 201 });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return NextResponse.json({ error: 'Ya hay un área o sector con ese nombre en el mismo lugar' }, { status: 409 });
        }
        console.error('Error creating area:', error);
        return NextResponse.json({ error: 'No se pudo crear el área' }, { status: 500 });
    }
}
