-- Rediseño de BI, fase 12: se quitan las columnas de la programación vieja de "Dataset".
-- DESTRUCTIVA. Correr solo después de publicar el código que ya no las lee.
-- Desde la fase 4a la programación está en "Dataset"."programacion" (lib/datos/programacion.ts).

BEGIN;

-- Un dataset programado solo con las columnas viejas dejaría de ejecutarse: si hay alguno, no se borra nada.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Dataset" WHERE "programacion" IS NULL AND "tipoEjecucion" = 'Programada') THEN
        RAISE EXCEPTION 'Hay datasets programados sin "programacion": convertirlos antes (prisma/sql/20261221_bi_programacion)';
    END IF;
END $$;

ALTER TABLE "Dataset"
    DROP COLUMN "frecuencia",
    DROP COLUMN "horaEjecucion",
    DROP COLUMN "cronExpresion";

COMMIT;
