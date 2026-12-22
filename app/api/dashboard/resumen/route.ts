import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ULTIMO_BLOQUEANTE, proyectoConSalud } from '@/lib/proyectos/salud';
import { exigirAcceso } from '@/lib/permisosServer';
import { agregarOrdenes, agregarProyectos, filtrosDeBusqueda, opcionesTablero, type DatosTablero } from '@/lib/dashboard/agregacion';

export const dynamic = 'force-dynamic';

/**
 * Tablero general: los números y las listas cortas ya calculados (fase 11). Reemplaza a /api/dashboard/raw, que
 * mandaba al navegador todos los proyectos, planificaciones y órdenes para sumar allá.
 * Filtros: estado, cliente, desde, hasta (YYYY-MM-DD), proyecto, clasificacion, operador, area.
 */
export async function GET(req: Request) {
    const acceso = await exigirAcceso(req, ['dashboard.ver'], 'No tenés permiso para ver el panel de análisis');
    if (acceso instanceof NextResponse) return acceso;

    const filtros = filtrosDeBusqueda(new URL(req.url).searchParams);
    try {
        const [proyectos, operators, plannings, clientDelays, ordenesServicio] = await Promise.all([
            // Estado con "en riesgo" y "atrasado" calculados (P27)
            prisma.project.findMany({ include: { checklistItems: { select: { completed: true, excluded: true } }, logs: ULTIMO_BLOQUEANTE } }),
            prisma.operator.findMany({ select: { id: true, nombreCompleto: true, activo: true } }),
            prisma.planning.findMany({ select: { blocks: true } }),
            prisma.clientDelay.findMany({ select: { projectId: true, area: true, motivo: true, duracion: true, fecha: true } }),
            // Las OS anuladas no cuentan en las métricas.
            prisma.ordenServicio.findMany({
                where: { estado: { not: 'anulada' } },
                select: {
                    projectId: true,
                    fechaCreacion: true,
                    cobroGenerado: true,
                    cobroTotalFinal: true,
                    cobroValorManoObra: true,
                    cobroFechaGeneracion: true,
                    cobroFechaPago: true,
                    materiales: { select: { cantidad: true, precioUnitario: true } },
                    operadores: { select: { operadorId: true, horas: true } },
                    firma: { select: { fechaFirma: true } },
                    project: { select: { clientId: true, codigoProyecto: true } },
                },
            }),
        ]);

        const datos: DatosTablero = {
            projects: proyectos.map(({ checklistItems, ...p }) => proyectoConSalud({ ...p, checklistItems })),
            operators,
            plannings,
            clientDelays,
            ordenesServicio,
        };

        return NextResponse.json(
            {
                filtros,
                proyectos: agregarProyectos(datos, filtros),
                ordenes: agregarOrdenes(datos, filtros),
                opciones: opcionesTablero(datos),
                actualizado: new Date().toISOString(),
            },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (error) {
        console.error('[TABLERO] no se pudo calcular el resumen', error);
        return NextResponse.json({ error: 'No se pudo calcular el tablero. Probá de nuevo en un momento.' }, { status: 500 });
    }
}
