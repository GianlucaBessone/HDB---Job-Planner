-- Vuelta atrás. Se pierden los vehículos, equipos y costos cargados.
BEGIN;
DROP TABLE IF EXISTS "ProyectoMaterialCosto";
DROP TABLE IF EXISTS "ProyectoCosto";
DROP TABLE IF EXISTS "RecursoCostoVigencia";
DROP TABLE IF EXISTS "RecursoCosto";
COMMIT;
