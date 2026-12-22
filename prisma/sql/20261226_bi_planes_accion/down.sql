-- Vuelta atrás de bi_planes_accion. Primero volver el código anterior. No toca tareas ni registros.

BEGIN;

DROP INDEX IF EXISTS "Tarea_kpiRegistroId_idx";
ALTER TABLE "Tarea"
    DROP CONSTRAINT IF EXISTS "Tarea_kpiRegistroId_fkey",
    DROP COLUMN IF EXISTS "kpiRegistroId";

COMMIT;
