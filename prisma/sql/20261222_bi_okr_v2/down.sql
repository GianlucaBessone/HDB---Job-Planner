-- Vuelve atrás la migración 20261222_bi_okr_v2. Primero volver el código: el actual lee estas columnas.
-- Se pierden el catálogo de áreas y sectores, el tipo de cada objetivo y el área y sector elegidos
-- ("areaResponsable" conserva el nombre del área, porque el código nuevo lo sigue escribiendo).
-- Los objetivos e indicadores dados de baja vuelven a aparecer: se marcan "Cancelado" e "Inactivo".

BEGIN;

UPDATE "Okr" SET "estado" = 'Cancelado' WHERE "eliminadoEn" IS NOT NULL;
UPDATE "Kpi" SET "estado" = 'Inactivo' WHERE "eliminadoEn" IS NOT NULL;

DROP INDEX IF EXISTS "Kpi_eliminadoEn_idx";
ALTER TABLE "Kpi"
    DROP COLUMN "eliminadoEn",
    DROP COLUMN "eliminadoPorId",
    DROP COLUMN "motivoEliminacion";

ALTER TABLE "Okr" DROP CONSTRAINT "Okr_areaId_fkey";
ALTER TABLE "Okr" DROP CONSTRAINT "Okr_sectorId_fkey";
DROP INDEX IF EXISTS "Okr_areaId_idx";
DROP INDEX IF EXISTS "Okr_sectorId_idx";
DROP INDEX IF EXISTS "Okr_eliminadoEn_idx";
ALTER TABLE "Okr"
    DROP CONSTRAINT "Okr_tipo_valido",
    DROP COLUMN "tipo",
    DROP COLUMN "areaId",
    DROP COLUMN "sectorId",
    DROP COLUMN "eliminadoEn",
    DROP COLUMN "eliminadoPorId",
    DROP COLUMN "motivoEliminacion";

DROP TABLE "AreaOrganizacional";

COMMIT;
