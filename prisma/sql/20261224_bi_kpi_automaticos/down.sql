-- Vuelta atrás de bi_kpi_automaticos. Primero volver el código anterior. No toca registros.

BEGIN;

ALTER TABLE "Kpi"
    DROP CONSTRAINT IF EXISTS "Kpi_periodoCalculo_valido",
    DROP CONSTRAINT IF EXISTS "Kpi_estadoActualizacion_valido",
    DROP COLUMN IF EXISTS "periodoCalculo",
    DROP COLUMN IF EXISTS "ultimaActualizacion",
    DROP COLUMN IF EXISTS "ultimoIntento",
    DROP COLUMN IF EXISTS "estadoActualizacion",
    DROP COLUMN IF EXISTS "errorActualizacion",
    DROP COLUMN IF EXISTS "ultimaEjecucionId";

COMMIT;
