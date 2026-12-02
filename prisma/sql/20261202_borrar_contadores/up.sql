-- Limpieza (auditoría, P41): los contadores por documento se reemplazaron por el numerador común (Numerador).
-- 1. Lo que tenían los contadores pasa al numerador, sin bajar ningún valor que el numerador ya esté usando.
--    Las recepciones de compra (InventarioCounter "REC") no se pasan: desde P41 usan su propio prefijo RCP.
INSERT INTO "Numerador" ("serie", "anio", "ultimo", "updatedAt")
SELECT s, y, n, NOW() FROM (
          SELECT 'OT'  AS s, "year" AS y, "currentNumber" AS n FROM "OtCounter"
UNION ALL SELECT 'VTA', "year", "currentNumber" FROM "VentaCounter"
UNION ALL SELECT 'REM', "year", "currentNumber" FROM "RemitoEntregaCounter"
UNION ALL SELECT 'COT', "year", "currentNumber" FROM "CotizacionCounter"
UNION ALL SELECT 'TCK', "year", "currentNumber" FROM "TicketCounter"
UNION ALL SELECT 'VJE', "year", "currentNumber" FROM "ViajeCounter"
UNION ALL SELECT 'PS',  "year", "currentNumber" FROM "PresupuestoServicioCounter"
UNION ALL SELECT CASE "serie" WHEN 'NC' THEN 'NCC' ELSE "serie" END, "year", "currentNumber" FROM "CuentaCorrienteCounter"
UNION ALL SELECT "serie", "year", "currentNumber" FROM "InventarioCounter" WHERE "serie" IN ('MOV', 'OPI', 'CNT', 'OC')
) t
WHERE n > 0
ON CONFLICT ("serie", "anio") DO UPDATE SET "ultimo" = GREATEST("Numerador"."ultimo", EXCLUDED."ultimo"), "updatedAt" = NOW();

-- 2. Se borran los contadores viejos.
-- DropTable
DROP TABLE "CotizacionCounter";

-- DropTable
DROP TABLE "CuentaCorrienteCounter";

-- DropTable
DROP TABLE "InventarioCounter";

-- DropTable
DROP TABLE "OtCounter";

-- DropTable
DROP TABLE "PresupuestoServicioCounter";

-- DropTable
DROP TABLE "RemitoEntregaCounter";

-- DropTable
DROP TABLE "TicketCounter";

-- DropTable
DROP TABLE "VentaCounter";

-- DropTable
DROP TABLE "ViajeCounter";

