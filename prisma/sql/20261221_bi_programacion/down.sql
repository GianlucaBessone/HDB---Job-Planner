-- Vuelve atrás la fase 4a. Primero volver el código: el anterior no usa estas columnas.
-- La programación vieja (tipoEjecucion, frecuencia, horaEjecucion) no se tocó, así que sigue valiendo.
-- Lo configurado solo con la programación nueva (varios días, reglas mensuales, vigencia) se pierde.

BEGIN;
DROP TABLE IF EXISTS "CronLatido";
ALTER TABLE "Dataset" DROP COLUMN IF EXISTS "programacionActiva", DROP COLUMN IF EXISTS "programacion";
COMMIT;
