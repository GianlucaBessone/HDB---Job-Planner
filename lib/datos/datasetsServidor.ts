/** Consultas de datasets compartidas por varias rutas de la API. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export interface UltimaEjecucion {
    datasetId: string;
    id: string;
    estado: string;
    fechaEjecucion: Date;
    fechaFin: Date | null;
    duracionMs: number;
    cantidadRegistros: number;
    mensajeError: string | null;
    origen: string;
    usuarioNombre: string | null;
}

/** Última ejecución de cada dataset, en una sola consulta (usa el índice datasetId + fechaEjecucion). */
export async function ultimasEjecuciones(datasetIds: string[]): Promise<Map<string, UltimaEjecucion>> {
    if (datasetIds.length === 0) return new Map();
    const filas = await prisma.$queryRaw<UltimaEjecucion[]>`
        SELECT DISTINCT ON ("datasetId")
            "datasetId", "id", "estado", "fechaEjecucion", "fechaFin", "duracionMs", "cantidadRegistros",
            "mensajeError", "origen", "usuarioNombre"
        FROM "DatasetEjecucion"
        WHERE "datasetId" IN (${Prisma.join(datasetIds)})
        ORDER BY "datasetId", "fechaEjecucion" DESC
    `;
    return new Map(filas.map((f) => [f.datasetId, f]));
}

/** El responsable de un dataset queda suscripto a sus avisos de falla (si ya lo estaba, no cambia nada). */
export async function suscribirResponsable(datasetId: string, responsableId: string | null | undefined, creadoPorId: string) {
    if (!responsableId) return;
    await prisma.datasetSuscripcion.upsert({
        where: { operatorId_datasetId: { operatorId: responsableId, datasetId } },
        create: { operatorId: responsableId, datasetId, avisarRecuperacion: true, creadoPorId },
        update: {},
    });
}

/** La categoría existe y está activa (o no se eligió ninguna). */
export async function categoriaValida(categoriaId: string | null | undefined): Promise<boolean> {
    if (!categoriaId) return true;
    const c = await prisma.datasetCategoria.findUnique({ where: { id: categoriaId }, select: { activa: true } });
    return !!c?.activa;
}
