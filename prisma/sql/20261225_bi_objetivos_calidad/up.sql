-- Rediseño de BI, fase 9: objetivos de calidad con los datos que pide ISO 9001 §6.2.2.
-- Aditiva: no cambia ni borra datos existentes.

BEGIN;

ALTER TABLE "Kpi"
    -- Quién responde por el objetivo (puede no ser quien carga los valores).
    ADD COLUMN "responsableId" TEXT,
    -- Cuándo rige y cuándo se finaliza.
    ADD COLUMN "vigenciaDesde" DATE,
    ADD COLUMN "vigenciaHasta" DATE,
    -- Qué se va a hacer para lograrlo y con qué recursos.
    ADD COLUMN "accionesPrevistas" TEXT,
    ADD COLUMN "recursos" TEXT,
    ADD CONSTRAINT "Kpi_responsableId_fkey" FOREIGN KEY ("responsableId") REFERENCES "Operator"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "Kpi_vigencia_en_orden" CHECK ("vigenciaDesde" IS NULL OR "vigenciaHasta" IS NULL OR "vigenciaHasta" >= "vigenciaDesde");

CREATE INDEX "Kpi_responsableId_idx" ON "Kpi"("responsableId");

COMMIT;
