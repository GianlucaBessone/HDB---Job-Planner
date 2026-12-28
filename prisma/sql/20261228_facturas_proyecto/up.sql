-- Facturas por proyecto (fase 5 de costos): a qué proyecto corresponde cada factura de proveedor.
-- Aditiva: 1 tabla nueva. No cambia tablas ni datos existentes.
BEGIN;

-- CreateTable
CREATE TABLE "FacturaAsignacion" (
    "id" TEXT NOT NULL,
    "facturaId" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "modo" TEXT NOT NULL,
    "projectId" TEXT,
    "rubro" TEXT,
    "proyectoCostoId" TEXT,
    "viajeId" TEXT,
    "importe" DOUBLE PRECISION NOT NULL,
    "creadoPorId" TEXT,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FacturaAsignacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FacturaAsignacion_facturaId_idx" ON "FacturaAsignacion"("facturaId");

-- CreateIndex
CREATE INDEX "FacturaAsignacion_projectId_idx" ON "FacturaAsignacion"("projectId");

-- CreateIndex
CREATE INDEX "FacturaAsignacion_proyectoCostoId_idx" ON "FacturaAsignacion"("proyectoCostoId");

-- CreateIndex
CREATE INDEX "FacturaAsignacion_viajeId_idx" ON "FacturaAsignacion"("viajeId");

-- AddForeignKey
ALTER TABLE "FacturaAsignacion" ADD CONSTRAINT "FacturaAsignacion_facturaId_fkey" FOREIGN KEY ("facturaId") REFERENCES "FacturaConsumo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacturaAsignacion" ADD CONSTRAINT "FacturaAsignacion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacturaAsignacion" ADD CONSTRAINT "FacturaAsignacion_proyectoCostoId_fkey" FOREIGN KEY ("proyectoCostoId") REFERENCES "ProyectoCosto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacturaAsignacion" ADD CONSTRAINT "FacturaAsignacion_viajeId_fkey" FOREIGN KEY ("viajeId") REFERENCES "Viaje"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Límites que Prisma no expresa
ALTER TABLE "FacturaAsignacion" ADD CONSTRAINT "FacturaAsignacion_importe_valido" CHECK ("importe" > 0);
ALTER TABLE "FacturaAsignacion" ADD CONSTRAINT "FacturaAsignacion_rubro_valido" CHECK ("rubro" IS NULL OR "rubro" IN ('materiales', 'vehiculo', 'equipo', 'subcontrato', 'viatico', 'otro'));
-- Un importe suma, respalda una sola cosa o es general: nunca dos a la vez
ALTER TABLE "FacturaAsignacion" ADD CONSTRAINT "FacturaAsignacion_modo_valido" CHECK (
    ("modo" = 'suma' AND "projectId" IS NOT NULL AND "rubro" IS NOT NULL AND "proyectoCostoId" IS NULL AND "viajeId" IS NULL)
    OR ("modo" = 'general' AND "projectId" IS NULL AND "rubro" IS NULL AND "proyectoCostoId" IS NULL AND "viajeId" IS NULL)
    OR ("modo" = 'respalda' AND "projectId" IS NOT NULL AND (
        ("rubro" IS NULL AND ("proyectoCostoId" IS NULL) <> ("viajeId" IS NULL))
        OR ("rubro" IS NOT NULL AND "rubro" = 'materiales' AND "proyectoCostoId" IS NULL AND "viajeId" IS NULL)
    ))
);

COMMIT;
