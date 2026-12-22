-- Rediseño de BI, fase 8: indicadores automáticos con período de cálculo y estado de la actualización.
-- Aditiva: no cambia ni borra datos existentes.

BEGIN;

ALTER TABLE "Kpi"
    -- Qué período calcula la actualización automática: por defecto, el anterior (cerrado).
    ADD COLUMN "periodoCalculo" TEXT NOT NULL DEFAULT 'anterior',
    -- Última actualización que terminó bien, último intento (bien o mal) y su resultado.
    ADD COLUMN "ultimaActualizacion" TIMESTAMP(3),
    ADD COLUMN "ultimoIntento" TIMESTAMP(3),
    ADD COLUMN "estadoActualizacion" TEXT,
    ADD COLUMN "errorActualizacion" TEXT,
    -- Ejecución del dataset del último intento (para ver el detalle del error).
    ADD COLUMN "ultimaEjecucionId" TEXT,
    ADD CONSTRAINT "Kpi_periodoCalculo_valido" CHECK ("periodoCalculo" IN ('anterior', 'en_curso')),
    ADD CONSTRAINT "Kpi_estadoActualizacion_valido" CHECK ("estadoActualizacion" IS NULL OR "estadoActualizacion" IN ('ok', 'error'));

-- Los automáticos existentes siguen calculando el período en curso, como hacía "Actualizar" hasta ahora.
UPDATE "Kpi" SET "periodoCalculo" = 'en_curso' WHERE "tipoRegistro" = 'Dataset';

-- Los automáticos que ya se actualizaron: su última actualización es la del registro automático más reciente.
UPDATE "Kpi" k
SET "ultimaActualizacion" = h."createdAt",
    "ultimoIntento" = h."createdAt",
    "estadoActualizacion" = 'ok',
    "ultimaEjecucionId" = h."ejecucionId"
FROM (
    SELECT DISTINCT ON ("kpiId") "kpiId", "createdAt", "ejecucionId"
    FROM "KpiHistorico"
    WHERE "origen" = 'automatico'
    ORDER BY "kpiId", "createdAt" DESC
) h
WHERE k."id" = h."kpiId" AND k."tipoRegistro" = 'Dataset';

COMMIT;
