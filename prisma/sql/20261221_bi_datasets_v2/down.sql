-- Vuelve atrás la migración 20261221_bi_datasets_v2. Primero volver el código: el actual lee estas columnas.
-- Se pierden las categorías asignadas, las suscripciones y el detalle agregado de cada ejecución
-- (origen, fin, variables, error). Las ejecuciones en sí no se borran.
-- Los datasets dados de baja vuelven a aparecer: se marcan inactivos y deshabilitados antes de quitar la columna.

BEGIN;

UPDATE "Dataset" SET "estado" = 'Inactivo', "habilitado" = false WHERE "eliminadoEn" IS NOT NULL;

DROP TABLE "DatasetSuscripcion";

DROP INDEX IF EXISTS "DatasetEjecucion_datasetId_fechaEjecucion_idx";
ALTER TABLE "DatasetEjecucion"
    DROP COLUMN "usuarioNombre",
    DROP COLUMN "origen",
    DROP COLUMN "kpiId",
    DROP COLUMN "fechaFin",
    DROP COLUMN "variables",
    DROP COLUMN "errorCodigo",
    DROP COLUMN "errorDetalle";

-- Estados nuevos que el código anterior no conoce.
UPDATE "DatasetEjecucion" SET "estado" = 'Error' WHERE "estado" IN ('EnCurso', 'Interrumpida');

ALTER TABLE "Dataset" DROP CONSTRAINT "Dataset_categoriaId_fkey";
DROP INDEX IF EXISTS "Dataset_categoriaId_idx";
DROP INDEX IF EXISTS "Dataset_eliminadoEn_idx";
ALTER TABLE "Dataset"
    DROP COLUMN "categoriaId",
    DROP COLUMN "fallasConsecutivas",
    DROP COLUMN "alertaEnviadaEn",
    DROP COLUMN "eliminadoEn",
    DROP COLUMN "eliminadoPorId",
    DROP COLUMN "motivoEliminacion";

DROP TABLE "DatasetCategoria";

COMMIT;
