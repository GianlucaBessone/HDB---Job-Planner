-- Presupuestos completos (fase 3 de costos): vehículos, equipos, viáticos y otros rubros cotizados.
-- Aditiva: 1 tabla nueva. No cambia tablas ni datos existentes.
BEGIN;

-- CreateTable
CREATE TABLE "PresupuestoServicioAdicional" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "rubro" TEXT NOT NULL,
    "recursoId" TEXT,
    "descripcion" TEXT NOT NULL,
    "unidad" TEXT NOT NULL,
    "cantidad" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "costoUnitario" DOUBLE PRECISION,
    "precioUnitario" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ivaPorcentaje" DOUBLE PRECISION NOT NULL DEFAULT 21,
    "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "PresupuestoServicioAdicional_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PresupuestoServicioAdicional_versionId_idx" ON "PresupuestoServicioAdicional"("versionId");

-- CreateIndex
CREATE INDEX "PresupuestoServicioAdicional_recursoId_idx" ON "PresupuestoServicioAdicional"("recursoId");

-- AddForeignKey
ALTER TABLE "PresupuestoServicioAdicional" ADD CONSTRAINT "PresupuestoServicioAdicional_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PresupuestoServicioVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresupuestoServicioAdicional" ADD CONSTRAINT "PresupuestoServicioAdicional_recursoId_fkey" FOREIGN KEY ("recursoId") REFERENCES "RecursoCosto"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Límites que Prisma no expresa
ALTER TABLE "PresupuestoServicioAdicional" ADD CONSTRAINT "PresupuestoServicioAdicional_rubro_valido" CHECK ("rubro" IN ('vehiculo', 'equipo', 'subcontrato', 'viatico', 'otro'));
ALTER TABLE "PresupuestoServicioAdicional" ADD CONSTRAINT "PresupuestoServicioAdicional_importes_validos" CHECK ("cantidad" > 0 AND "precioUnitario" >= 0 AND ("costoUnitario" IS NULL OR "costoUnitario" >= 0));

COMMIT;
