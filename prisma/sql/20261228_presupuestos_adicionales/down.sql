-- Vuelta atrás. Se pierden los vehículos, equipos, viáticos y otros rubros cargados en los presupuestos.
-- Los totales de los presupuestos que los tenían siguen incluyéndolos hasta que se vuelvan a guardar.
BEGIN;
DROP TABLE IF EXISTS "PresupuestoServicioAdicional";
COMMIT;
