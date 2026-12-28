import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { manoObraDeProyecto } from '@/lib/manoObra/proyecto';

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

        // Mano de obra: lo que se cobra y, solo con `mano_obra.costos_ver`, lo que costó
        const mo = await manoObraDeProyecto(project);
        const veCostos = acceso.puede('mano_obra.costos_ver') || acceso.puede('mano_obra.costos_gestionar');

        // Fetch materials
        const materialesProyecto = await prisma.materialProyecto.findMany({
            where: { proyectoId: id },
            include: {
                usos: true,
                devoluciones: true
            }
        });

        const hasPendingReturns = materialesProyecto.some(m => 
            m.devoluciones && m.devoluciones.some(d => 
                d.estado === 'pendiente' || d.estado === 'delegacion_pendiente'
            )
        );

        const materialMap = new Map<string, { id: string, name: string, codigo: string | null, unidad: string, cantidad: number, precioUnitario: number }>();

        for (const m of materialesProyecto) {
            const cantidadUsada = m.usos && m.usos.length > 0 
                ? m.usos.reduce((acc, uso) => acc + uso.cantidadUtilizada, 0)
                : m.cantidadEntregada;

            const key = m.codigo || m.nombre;
            if (!materialMap.has(key)) {
                materialMap.set(key, {
                    id: m.codigo || m.id,
                    name: m.nombre,
                    codigo: m.codigo,
                    unidad: m.unidad,
                    cantidad: 0,
                    precioUnitario: m.precioVenta || 0
                });
            }
            materialMap.get(key)!.cantidad += cantidadUsada;
        }

        let totalMaterialsCost = 0;
        const materials = Array.from(materialMap.values())
            .filter(m => m.cantidad > 0)
            .map(m => {
                const costo = m.cantidad * m.precioUnitario;
                totalMaterialsCost += costo;
                return {
                    ...m,
                    costo
                };
            })
            .sort((a, b) => {
                if (a.codigo && b.codigo) {
                    const numA = parseInt(a.codigo, 10);
                    const numB = parseInt(b.codigo, 10);
                    if (!isNaN(numA) && !isNaN(numB)) {
                        return numA - numB;
                    }
                    return a.codigo.localeCompare(b.codigo, undefined, { numeric: true });
                }
                if (a.codigo) return -1;
                if (b.codigo) return 1;
                return a.name.localeCompare(b.name);
            });

        return NextResponse.json({
            project: {
                id: project.id,
                nombre: project.nombre,
                codigoProyecto: project.codigoProyecto
            },
            presupuesto: mo.presupuesto,
            personas: mo.personas.map(p => ({
                id: p.operatorId,
                nombre: p.nombre,
                posicion: p.tarifa.categoria,
                horas: p.horas,
                horasExtra: p.horasExtra,
                // Con presupuesto, la venta es la cotizada: no hay valor hora por persona
                valorHora: mo.presupuesto ? null : p.tarifa.valorHora,
                origenTarifa: mo.presupuesto ? null : p.tarifa.origen,
                venta: mo.presupuesto ? null : p.venta,
                ...(veCostos ? { costoHora: p.costoHora, costo: p.costo, origenCosto: p.origenCosto, horasSinCosto: p.horasSinCosto, aproximado: p.aproximado } : {}),
            })),
            materials,
            resumen: {
                horas: mo.horas,
                horasExtra: mo.horasExtra,
                horasDevolucion: mo.horasDevolucion,
                horasOT: mo.horasOT,
                ventaManoObra: mo.venta,
                ventaMateriales: totalMaterialsCost,
            },
            costoManoObra: veCostos ? mo.costo : null,
            finalizado: project.estado === 'finalizado',
            hasPendingReturns
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        console.error('Error fetching project cost:', e);
        return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
    }
}
