/** Datos del panel de rentabilidad: la misma cuenta de cada proyecto (lib/costos/proyecto.ts), para todos a la vez. */
import { prisma } from '@/lib/prisma';
import { cuentasDeProyectos } from '@/lib/costos/proyecto';
import { saludProyecto } from '@/lib/proyectos/salud';
import { hoyArgentina } from '@/lib/presupuestosServicio/calculos';
import {
    MARGEN_MINIMO_DEFECTO, alertasProyecto, avanceTareas, confianzaDatos, margenReferencia, previstoIncompleto, proyectarCosto, type FilaPanel,
} from '@/lib/costos/panel';

/** El margen mínimo es uno para toda la empresa. Se guarda como opción de configuración: no necesita tabla propia. */
const CATEGORIA_MARGEN = 'COSTOS_MARGEN_MINIMO';

export async function leerMargenMinimo(): Promise<number> {
    const o = await prisma.configOption.findFirst({ where: { category: CATEGORIA_MARGEN }, orderBy: { createdAt: 'asc' }, select: { value: true } });
    const n = Number(o?.value);
    return o && Number.isFinite(n) ? n : MARGEN_MINIMO_DEFECTO;
}

export async function guardarMargenMinimo(valor: number) {
    const { count } = await prisma.configOption.updateMany({ where: { category: CATEGORIA_MARGEN }, data: { value: String(valor) } });
    if (!count) await prisma.configOption.create({ data: { category: CATEGORIA_MARGEN, value: String(valor) } });
}

const dia = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/** Todos los proyectos que cuentan en las métricas, salvo los archivados. Solo para quien puede ver el costo de mano de obra. */
export async function filasPanel(margenMinimo: number): Promise<FilaPanel[]> {
    const proyectos = await prisma.project.findMany({
        where: { noEnMetricas: false, estado: { not: 'archivado' } },
        select: {
            id: true, codigoProyecto: true, nombre: true, clientId: true, cliente: true, tipo: true, estado: true,
            fechaInicio: true, fechaFin: true, horasEstimadas: true, horasConsumidas: true, client: { select: { nombre: true } },
        },
        orderBy: { nombre: 'asc' },
    });
    const ids = proyectos.map((p) => p.id);
    const [cuentas, tareas, fechas] = await Promise.all([
        cuentasDeProyectos(proyectos),
        prisma.proyectoTarea.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, horasEstimadas: true, completada: true } }),
        prisma.timeEntry.groupBy({ by: ['projectId'], where: { projectId: { in: ids } }, _min: { fecha: true }, _max: { fecha: true } }),
    ]);
    const tareasDe = new Map<string, typeof tareas>();
    for (const t of tareas) tareasDe.set(t.projectId, [...(tareasDe.get(t.projectId) ?? []), t]);
    const fechasDe = new Map(fechas.map((f) => [f.projectId, f]));
    const hoy = hoyArgentina();

    return proyectos.map((p) => {
        const c = cuentas.get(p.id)!;
        const { finalizado, mo } = c;
        const cuenta = c.cuenta(true);
        const avance = avanceTareas(tareasDe.get(p.id) ?? []);
        const horasPrevistas = mo.presupuesto?.horas || p.horasEstimadas || 0;
        const proyeccion = proyectarCosto({ finalizado, cuenta, avance, horas: mo.horas, horasEstimadas: horasPrevistas });
        const referencia = margenReferencia(cuenta, finalizado, proyeccion)!;
        const conMovimiento = mo.horas > 0 || cuenta.costoVisible > 0 || c.mat.sinCosto > 0 || Boolean(mo.ordenes?.manoObra);
        const confianza = confianzaDatos({
            finalizado, conMovimiento, costoManoObraAproximado: mo.costo.aproximado, faltantes: c.faltantes, faltantesPrevisto: c.faltantesPrevisto,
        });
        const registro = fechasDe.get(p.id);
        const previsto = cuenta.previsto?.costo ?? null;
        return {
            id: p.id,
            codigo: p.codigoProyecto,
            nombre: p.nombre,
            clienteId: p.clientId,
            cliente: p.client?.nombre ?? p.cliente ?? '',
            tipo: p.tipo,
            // La fecha vencida o las horas consumidas pasan el estado a "atrasado" o "en riesgo"
            estado: saludProyecto(p).estado,
            finalizado,
            presupuesto: mo.presupuesto?.numero ?? null,
            desde: dia(registro?._min.fecha) ?? dia(p.fechaInicio),
            hasta: finalizado ? dia(registro?._max.fecha) ?? dia(p.fechaFin) : hoy,
            avance,
            horas: mo.horas,
            horasPrevistas,
            venta: cuenta.venta,
            previsto,
            costo: cuenta.costoVisible,
            proyeccion,
            referencia,
            margenPrevisto: cuenta.previsto?.margen.porcentaje ?? null,
            rubros: cuenta.filas.filter((f) => f.costo || f.venta || f.previsto).map((f) => ({ id: f.id, label: f.label, venta: f.venta, previsto: f.previsto ?? null, costo: f.costo ?? 0 })),
            alertas: alertasProyecto({
                conMovimiento, referencia, costo: cuenta.costo, horas: mo.horas, horasPrevistas, margenMinimo,
                previsto: previstoIncompleto(c.faltantesPrevisto) ? null : previsto,
                proyectado: proyeccion?.costo ?? null,
            }),
            confianza: confianza.nivel,
            motivos: confianza.motivos,
        };
    });
}
