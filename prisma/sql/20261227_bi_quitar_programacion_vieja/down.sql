-- Vuelta atrás de 20261227_bi_quitar_programacion_vieja: vuelven las columnas, con los valores que tenían en
-- producción el 22/12/2026. Volver primero el código.

BEGIN;

ALTER TABLE "Dataset"
    ADD COLUMN "frecuencia" TEXT,
    ADD COLUMN "horaEjecucion" TEXT,
    ADD COLUMN "cronExpresion" TEXT;

UPDATE "Dataset" SET "frecuencia" = 'Semanal', "horaEjecucion" = '09:00' WHERE "codigoDataset" = 'DS-001';
UPDATE "Dataset" SET "frecuencia" = '', "horaEjecucion" = '' WHERE "codigoDataset" = 'DS-004';

COMMIT;
