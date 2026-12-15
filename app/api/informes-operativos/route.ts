import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { calcularInforme } from '@/lib/informesOperativos/calculo';
import { TIPOS_INFORME, periodoDe, resumenDe, type TipoInforme } from '@/lib/informesOperativos/tipos';
import { ErrorInforme, SELECT_LISTA, SIN_CACHE, periodoSchema, respuestaError } from '@/lib/informesOperativos/servicio';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** GET /api/informes-operativos?tipo=semanal|mensual — historial de informes (sin los datos completos). */
export async function GET(req: Request) {
    const acceso = await exigirAcceso(req, ['informes_operativos.ver', 'informes_operativos.gestionar'], 'No tenés permiso para ver los informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    const tipo = new URL(req.url).searchParams.get('tipo');
    try {
        const informes = await prisma.informeOperativo.findMany({
            where: tipo && (TIPOS_INFORME as readonly string[]).includes(tipo) ? { tipo: tipo as TipoInforme } : {},
            select: SELECT_LISTA,
            orderBy: { periodoDesde: 'desc' },
            take: 200,
        });
        return NextResponse.json({ informes }, { headers: SIN_CACHE });
    } catch (e) {
        return respuestaError(e, 'listar');
    }
}

/** POST /api/informes-operativos { tipo, fecha } — crea el informe del período en borrador, con los datos calculados. */
export async function POST(req: Request) {
    const acceso = await exigirAcceso(req, ['informes_operativos.gestionar'], 'No tenés permiso para generar informes operativos');
    if (acceso instanceof NextResponse) return acceso;
    const parsed = periodoSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const periodo = periodoDe(parsed.data.tipo, parsed.data.fecha);
    try {
        const existente = await prisma.informeOperativo.findUnique({ where: { tipo_periodoDesde: { tipo: periodo.tipo, periodoDesde: periodo.desde } }, select: { id: true, estado: true } });
        if (existente) throw new ErrorInforme(`Ya existe el informe de ${periodo.etiqueta}. Abrilo desde el historial.`, 409);

        const datos = await calcularInforme(periodo);
        const informe = await prisma.informeOperativo.create({
            data: {
                tipo: periodo.tipo,
                periodoDesde: periodo.desde,
                periodoHasta: periodo.hasta,
                etiqueta: periodo.etiqueta,
                estado: 'borrador',
                esquemaVersion: datos.esquema,
                datos: datos as object,
                resumen: resumenDe(datos) as object,
                creadoPorId: acceso.userId,
                creadoPorNombre: acceso.nombre,
            },
            select: { id: true },
        });
        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: 'CREATE',
            entity: 'INFORME_OPERATIVO',
            entityId: informe.id,
            newValue: { tipo: periodo.tipo, periodo: periodo.etiqueta, estado: 'borrador' },
        });
        return NextResponse.json({ id: informe.id }, { status: 201, headers: SIN_CACHE });
    } catch (e) {
        return respuestaError(e, 'crear');
    }
}
