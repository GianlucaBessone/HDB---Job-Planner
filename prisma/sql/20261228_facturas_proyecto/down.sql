-- Vuelta atrás. Se pierde a qué proyecto se asignó cada factura; las facturas y los costos cargados no cambian.
-- El costo de los proyectos baja en lo que sumaban las facturas asignadas como costo nuevo.
BEGIN;
DROP TABLE IF EXISTS "FacturaAsignacion";
COMMIT;
