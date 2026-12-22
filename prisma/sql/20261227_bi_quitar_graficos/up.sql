-- Rediseño de BI, fase 12: se quita la sección Gráficos (docs/bi-rediseno/02-PROPUESTA.md §12).
-- DESTRUCTIVA: borra la tabla "GraficoConfig". Correr solo después de publicar el código que ya no la usa.
-- down.sql la recrea con los 4 registros que tenía en producción el 22/12/2026.

BEGIN;

-- Si alguien creó un gráfico después del respaldo, no se borra: se aborta para revisarlo a mano.
DO $$
BEGIN
    IF (SELECT count(*) FROM "GraficoConfig"
        WHERE "codigoGrafico" NOT IN ('GRF-001', 'GRF-DASH-001', 'GRF-DASH-002', 'GRF-DASH-003')) > 0 THEN
        RAISE EXCEPTION 'Hay gráficos que no están en el respaldo de down.sql: revisarlos antes de borrar la tabla';
    END IF;
END $$;

DROP TABLE "GraficoConfig";

COMMIT;
