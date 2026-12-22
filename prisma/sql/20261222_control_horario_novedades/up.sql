-- AlterTable: horas extra controladas en el ajuste
ALTER TABLE "ControlHorarioAjuste" ADD COLUMN "horasExtra" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "ControlHorarioNovedad" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "fecha" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "horasPagables" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "observacion" TEXT,
    "marcadoPorId" TEXT,
    "marcadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ControlHorarioNovedad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ControlHorarioNovedad_fecha_idx" ON "ControlHorarioNovedad"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "ControlHorarioNovedad_operatorId_fecha_key" ON "ControlHorarioNovedad"("operatorId", "fecha");

-- AddForeignKey
ALTER TABLE "ControlHorarioNovedad" ADD CONSTRAINT "ControlHorarioNovedad_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
