import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { cuentaDeProyecto } from '@/lib/costos/proyecto';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
    try {
        const acceso = await exigirAcceso(req, ['proyectos.costos'], 'No tenés permiso para ver o ajustar costos de proyecto');
        if (acceso instanceof NextResponse) return acceso;

        const { id } = params;

        // Fetch project
        const project = await prisma.project.findUnique({
            where: { id },
        });

        if (!project) {
            return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
        }

        const c = await cuentaDeProyecto(project);
        const { mo, mat } = c;
        // El costo de mano de obra es información de sueldos: sin permiso no va ni sumado al total
        const veManoObra = acceso.puede('mano_obra.costos_ver') || acceso.puede('mano_obra.costos_gestionar');

        return NextResponse.json({
            hoy: c.hoy,
            project: {
                id: project.id,
                nombre: project.nombre,
                codigoProyecto: project.codigoProyecto
            },
            presupuesto: mo.presupuesto,
            cuenta: c.cuenta(veManoObra),
            personas: mo.personas.map(p => ({
                id: p.operatorId,
                nombre: p.nombre,
                posicion: p.tarifa.categoria,
                horas: p.horas,
                horasExtra: p.horasExtra,
                horasEnOt: p.horasEnOt,
                // Con presupuesto, la venta es la cotizada: no hay valor hora por persona
                valorHora: mo.presupuesto ? null : p.tarifa.valorHora,
                origenTarifa: mo.presupuesto ? null : p.tarifa.origen,
                venta: mo.presupuesto ? null : p.venta,
                ...(veManoObra ? { costoHora: p.costoHora, costo: p.costo, origenCosto: p.origenCosto, horasSinCosto: p.horasSinCosto, aproximado: p.aproximado } : {}),
            })),
            /** null: el proyecto no tiene órdenes de trabajo. */
            ordenes: mo.ordenes,
            materials: mat.materiales,
            materialesOt: mat.materialesOt,
            preciosConIva: mat.preciosConIva,
            viajes: c.viajes,
            /** null: faltan las tablas de costos cargados. */
            cargas: c.cargas,
            /** null: falta la tabla de facturas asignadas. */
            facturas: c.facturas,
            contraste: c.contraste,
            resumen: {
                horas: mo.horas,
                horasExtra: mo.horasExtra,
                horasDevolucion: mo.horasDevolucion,
                ventaManoObra: mo.venta,
                ventaMateriales: mat.venta,
            },
            costoManoObra: veManoObra ? mo.costo : null,
            faltantes: { ...c.faltantes, horasSinCosto: veManoObra ? c.faltantes.horasSinCosto : 0 },
            faltantesPrevisto: c.faltantesPrevisto && { ...c.faltantesPrevisto, horasSinCosto: veManoObra ? c.faltantesPrevisto.horasSinCosto : 0 },
            finalizado: c.finalizado,
            hasPendingReturns: mat.devolucionesPendientes
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        console.error('Error fetching project cost:', e);
        return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
    }
}
