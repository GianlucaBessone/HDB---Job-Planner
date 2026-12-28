-- Vuelta atrás. Se pierde en qué orden de trabajo se hizo cada hora y el motivo de cada ajuste.
-- Las horas del registro y las horas e importes de las órdenes quedan como están.
BEGIN;
ALTER TABLE "TimeEntry" DROP CONSTRAINT IF EXISTS "TimeEntry_orden_valida";
ALTER TABLE "TimeEntry" DROP COLUMN IF EXISTS "ordenTrabajoId", DROP COLUMN IF EXISTS "otCicloId", DROP COLUMN IF EXISTS "sinOrdenTrabajo";
ALTER TABLE "OtCicloOperador" DROP COLUMN IF EXISTS "horasRegistradas", DROP COLUMN IF EXISTS "motivoAjuste";
COMMIT;
