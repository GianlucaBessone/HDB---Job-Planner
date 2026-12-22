-- Vuelta atrás de bi_kpi_v2. Primero volver el código anterior.
-- No borra registros: los reemplazados vuelven a ser registros comunes (el código anterior los muestra todos, como
-- antes de la migración). No se puede volver si hay indicadores sin objetivo: hay que asignarles uno antes.

BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Kpi" WHERE "okrId" IS NULL) THEN
        RAISE EXCEPTION 'Hay indicadores sin objetivo. Asignales uno antes de volver atrás: %',
            (SELECT string_agg("codigoKpi", ', ' ORDER BY "codigoKpi") FROM "Kpi" WHERE "okrId" IS NULL);
    END IF;
END $$;

DROP INDEX IF EXISTS "KpiHistorico_vigente_por_periodo_key";
DROP INDEX IF EXISTS "KpiHistorico_kpiId_periodoInicio_idx";
ALTER TABLE "KpiHistorico"
    DROP CONSTRAINT IF EXISTS "KpiHistorico_reemplazadoPorId_fkey",
    DROP CONSTRAINT IF EXISTS "KpiHistorico_ejecucionId_fkey",
    DROP CONSTRAINT IF EXISTS "KpiHistorico_origen_valido",
    DROP CONSTRAINT IF EXISTS "KpiHistorico_estado_valido",
    DROP COLUMN IF EXISTS "periodo",
    DROP COLUMN IF EXISTS "periodoInicio",
    DROP COLUMN IF EXISTS "periodoFin",
    DROP COLUMN IF EXISTS "origen",
    DROP COLUMN IF EXISTS "estado",
    DROP COLUMN IF EXISTS "reemplazadoPorId",
    DROP COLUMN IF EXISTS "ejecucionId";

ALTER TABLE "Kpi"
    DROP CONSTRAINT IF EXISTS "Kpi_areaId_fkey",
    DROP CONSTRAINT IF EXISTS "Kpi_sectorId_fkey",
    DROP CONSTRAINT IF EXISTS "Kpi_categoriaId_fkey",
    DROP CONSTRAINT IF EXISTS "Kpi_sentido_valido",
    DROP CONSTRAINT IF EXISTS "Kpi_tipoValor_valido",
    DROP CONSTRAINT IF EXISTS "Kpi_tipoRegistro_valido",
    DROP COLUMN IF EXISTS "areaId",
    DROP COLUMN IF EXISTS "sectorId",
    DROP COLUMN IF EXISTS "categoriaId",
    DROP COLUMN IF EXISTS "sentido",
    DROP COLUMN IF EXISTS "tipoValor",
    DROP COLUMN IF EXISTS "permiteCargaManual";
ALTER TABLE "Kpi" ALTER COLUMN "okrId" SET NOT NULL;

DROP TABLE IF EXISTS "KpiCategoria";

COMMIT;
