-- AlterTable
ALTER TABLE "SystemSetting" ADD COLUMN     "diasAvisoVacaciones" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "VacacionPeriodo" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "desde" TEXT NOT NULL,
    "hasta" TEXT NOT NULL,
    "observaciones" TEXT,
    "creadoPorId" TEXT,
    "creadoPorNombre" TEXT,
    "avisadoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VacacionPeriodo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VacacionPeriodo_operatorId_idx" ON "VacacionPeriodo"("operatorId");

-- CreateIndex
CREATE INDEX "VacacionPeriodo_desde_hasta_idx" ON "VacacionPeriodo"("desde", "hasta");

-- AddForeignKey
ALTER TABLE "VacacionPeriodo" ADD CONSTRAINT "VacacionPeriodo_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

