/** Los registros vigentes más recientes de cada indicador, en una sola consulta (filas de KPI y planes de acción). */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

type Db = Prisma.TransactionClient | typeof prisma;

export interface RegistroVigente {
    id: string;
    kpiId: string;
    periodo: string | null;
    fechaMedicion: Date;
    valorObtenido: number;
    createdAt: Date;
    usuarioRegistroNombre: string | null;
    origen: string;
}

/** Los registros vigentes más recientes de cada indicador (por período), en una sola consulta. */
export async function registrosVigentes(kpiIds: string[], porKpi = 14, db: Db = prisma): Promise<Map<string, RegistroVigente[]>> {
    const mapa = new Map<string, RegistroVigente[]>();
    if (kpiIds.length === 0) return mapa;
    const filas = await db.$queryRaw<RegistroVigente[]>`
        SELECT "id", "kpiId", "periodo", "fechaMedicion", "valorObtenido", "createdAt", "usuarioRegistroNombre", "origen"
        FROM (
            SELECT h.*, row_number() OVER (
                PARTITION BY h."kpiId"
                ORDER BY coalesce(h."periodoInicio", h."fechaMedicion"::date) DESC, h."fechaMedicion" DESC, h."createdAt" DESC
            ) AS n
            FROM "KpiHistorico" h
            WHERE h."estado" = 'vigente' AND h."kpiId" IN (${Prisma.join(kpiIds)})
        ) x
        WHERE n <= ${porKpi}`;
    for (const f of filas) {
        const lista = mapa.get(f.kpiId) ?? [];
        lista.push(f);
        mapa.set(f.kpiId, lista);
    }
    return mapa;
}
