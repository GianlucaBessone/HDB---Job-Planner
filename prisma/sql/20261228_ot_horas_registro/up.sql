-- Carga única de horas: la orden de trabajo toma las horas del registro de tiempos.
-- Aditiva: 5 columnas opcionales o con valor por defecto. No cambia ninguna hora ni importe existente.
BEGIN;

-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN "ordenTrabajoId" TEXT,
ADD COLUMN "otCicloId" TEXT,
ADD COLUMN "sinOrdenTrabajo" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "OtCicloOperador" ADD COLUMN "horasRegistradas" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "motivoAjuste" TEXT;

-- CreateIndex
CREATE INDEX "TimeEntry_ordenTrabajoId_idx" ON "TimeEntry"("ordenTrabajoId");

-- CreateIndex
CREATE INDEX "TimeEntry_otCicloId_idx" ON "TimeEntry"("otCicloId");

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_ordenTrabajoId_fkey" FOREIGN KEY ("ordenTrabajoId") REFERENCES "OrdenTrabajo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_otCicloId_fkey" FOREIGN KEY ("otCicloId") REFERENCES "OtCiclo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- "Sin OT" y una OT elegida no pueden ir juntas (Prisma no expresa CHECK en el esquema)
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_orden_valida" CHECK (NOT ("sinOrdenTrabajo" AND "ordenTrabajoId" IS NOT NULL));

COMMIT;
