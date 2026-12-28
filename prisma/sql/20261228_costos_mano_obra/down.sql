-- Vuelta atrás: se pierden los costos, posiciones por fecha, recargos y valores por proyecto cargados.
-- La posición actual de cada persona sigue en "Operator"."manoObraCategoriaId".
BEGIN;

DROP TABLE "ProyectoTarifa";
DROP TABLE "FactorCostoExtra";
DROP TABLE "RecargoCostoHora";
DROP TABLE "OperadorCondicion";
DROP TABLE "CostoHoraCategoria";

-- Supervisor se quita solo si nadie la usa
DELETE FROM "ManoObraCategoria" c
WHERE c."id" = 'mo_supervisor'
  AND NOT EXISTS (SELECT 1 FROM "Operator" o WHERE o."manoObraCategoriaId" = c."id")
  AND NOT EXISTS (SELECT 1 FROM "PresupuestoServicioManoObra" l WHERE l."categoriaId" = c."id")
  AND NOT EXISTS (SELECT 1 FROM "ClienteTarifaCategoria" t WHERE t."categoriaId" = c."id");

COMMIT;
