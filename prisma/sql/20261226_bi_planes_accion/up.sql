-- Rediseño de BI, fase 10: el plan de acción nace del desvío de un indicador.
-- Aditiva: no cambia ni borra datos existentes.

BEGIN;

-- El registro (valor de un período) que originó el plan. Si el registro se reemplaza por una corrección, el plan
-- sigue apuntando al original, que se conserva como "reemplazado".
ALTER TABLE "Tarea"
    ADD COLUMN "kpiRegistroId" TEXT,
    ADD CONSTRAINT "Tarea_kpiRegistroId_fkey" FOREIGN KEY ("kpiRegistroId") REFERENCES "KpiHistorico"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Tarea_kpiRegistroId_idx" ON "Tarea"("kpiRegistroId");

COMMIT;
