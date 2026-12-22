-- Vuelta atrás de bi_objetivos_calidad. Primero volver el código anterior. No toca registros.

BEGIN;

DROP INDEX IF EXISTS "Kpi_responsableId_idx";

ALTER TABLE "Kpi"
    DROP CONSTRAINT IF EXISTS "Kpi_vigencia_en_orden",
    DROP CONSTRAINT IF EXISTS "Kpi_responsableId_fkey",
    DROP COLUMN IF EXISTS "responsableId",
    DROP COLUMN IF EXISTS "vigenciaDesde",
    DROP COLUMN IF EXISTS "vigenciaHasta",
    DROP COLUMN IF EXISTS "accionesPrevistas",
    DROP COLUMN IF EXISTS "recursos";

COMMIT;
