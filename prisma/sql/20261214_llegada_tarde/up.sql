-- CreateTable
CREATE TABLE "LlegadaTarde" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "fecha" TEXT NOT NULL,
    "horaEsperada" TEXT NOT NULL,
    "horaLlegada" TEXT NOT NULL,
    "minutos" INTEGER NOT NULL,
    "observacion" TEXT,
    "marcadoPorId" TEXT,
    "marcadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LlegadaTarde_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LlegadaTarde_fecha_idx" ON "LlegadaTarde"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "LlegadaTarde_operatorId_fecha_key" ON "LlegadaTarde"("operatorId", "fecha");

-- AddForeignKey
ALTER TABLE "LlegadaTarde" ADD CONSTRAINT "LlegadaTarde_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
