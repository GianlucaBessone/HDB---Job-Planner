-- CreateTable
CREATE TABLE "RegistroDesempeno" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "fecha" TEXT NOT NULL,
    "visibilidad" TEXT NOT NULL DEFAULT 'interno',
    "contenido" TEXT,
    "gravedad" TEXT,
    "periodoDesde" TEXT,
    "periodoHasta" TEXT,
    "calificacion" INTEGER,
    "criterios" JSONB,
    "metricas" JSONB,
    "analisis" JSONB,
    "analizadoConIa" BOOLEAN NOT NULL DEFAULT false,
    "informeAnteriorId" TEXT,
    "archivoKey" TEXT,
    "archivoNombre" TEXT,
    "archivoTipo" TEXT,
    "conocidoAt" TIMESTAMP(3),
    "creadoPorId" TEXT,
    "creadoPorNombre" TEXT,
    "actualizadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistroDesempeno_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegistroDesempeno_operatorId_fecha_idx" ON "RegistroDesempeno"("operatorId", "fecha");

-- CreateIndex
CREATE INDEX "RegistroDesempeno_tipo_idx" ON "RegistroDesempeno"("tipo");

-- AddForeignKey
ALTER TABLE "RegistroDesempeno" ADD CONSTRAINT "RegistroDesempeno_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
