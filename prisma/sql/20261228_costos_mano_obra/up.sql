-- Costos de mano de obra (costos de proyectos, fase 1).
-- Aditiva: 5 tablas nuevas y la posición Supervisor. No cambia tablas ni datos existentes.
BEGIN;

-- CreateTable
CREATE TABLE "CostoHoraCategoria" (
    "id" TEXT NOT NULL,
    "categoriaId" TEXT NOT NULL,
    "vigenteDesde" TEXT NOT NULL,
    "costoHora" DOUBLE PRECISION NOT NULL,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CostoHoraCategoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperadorCondicion" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "vigenteDesde" TEXT NOT NULL,
    "categoriaId" TEXT,
    "costoHora" DOUBLE PRECISION,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OperadorCondicion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecargoCostoHora" (
    "id" TEXT NOT NULL,
    "clientId" TEXT,
    "projectId" TEXT,
    "vigenteDesde" TEXT NOT NULL,
    "porcentaje" DOUBLE PRECISION NOT NULL,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecargoCostoHora_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactorCostoExtra" (
    "id" TEXT NOT NULL,
    "vigenteDesde" TEXT NOT NULL,
    "factor" DOUBLE PRECISION NOT NULL,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FactorCostoExtra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProyectoTarifa" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "categoriaId" TEXT,
    "operatorId" TEXT,
    "valorHora" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProyectoTarifa_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CostoHoraCategoria_categoriaId_vigenteDesde_key" ON "CostoHoraCategoria"("categoriaId", "vigenteDesde");

-- CreateIndex
CREATE INDEX "OperadorCondicion_categoriaId_idx" ON "OperadorCondicion"("categoriaId");

-- CreateIndex
CREATE UNIQUE INDEX "OperadorCondicion_operatorId_vigenteDesde_key" ON "OperadorCondicion"("operatorId", "vigenteDesde");

-- CreateIndex
CREATE UNIQUE INDEX "RecargoCostoHora_clientId_vigenteDesde_key" ON "RecargoCostoHora"("clientId", "vigenteDesde");

-- CreateIndex
CREATE UNIQUE INDEX "RecargoCostoHora_projectId_vigenteDesde_key" ON "RecargoCostoHora"("projectId", "vigenteDesde");

-- CreateIndex
CREATE UNIQUE INDEX "FactorCostoExtra_vigenteDesde_key" ON "FactorCostoExtra"("vigenteDesde");

-- CreateIndex
CREATE INDEX "ProyectoTarifa_categoriaId_idx" ON "ProyectoTarifa"("categoriaId");

-- CreateIndex
CREATE INDEX "ProyectoTarifa_operatorId_idx" ON "ProyectoTarifa"("operatorId");

-- CreateIndex
CREATE UNIQUE INDEX "ProyectoTarifa_projectId_categoriaId_key" ON "ProyectoTarifa"("projectId", "categoriaId");

-- CreateIndex
CREATE UNIQUE INDEX "ProyectoTarifa_projectId_operatorId_key" ON "ProyectoTarifa"("projectId", "operatorId");

-- AddForeignKey
ALTER TABLE "CostoHoraCategoria" ADD CONSTRAINT "CostoHoraCategoria_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "ManoObraCategoria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperadorCondicion" ADD CONSTRAINT "OperadorCondicion_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperadorCondicion" ADD CONSTRAINT "OperadorCondicion_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "ManoObraCategoria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecargoCostoHora" ADD CONSTRAINT "RecargoCostoHora_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "HdbClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecargoCostoHora" ADD CONSTRAINT "RecargoCostoHora_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProyectoTarifa" ADD CONSTRAINT "ProyectoTarifa_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProyectoTarifa" ADD CONSTRAINT "ProyectoTarifa_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "ManoObraCategoria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProyectoTarifa" ADD CONSTRAINT "ProyectoTarifa_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Cada recargo es de un cliente o de un proyecto, y cada valor de proyecto es de una posición o de una persona.
ALTER TABLE "RecargoCostoHora" ADD CONSTRAINT "RecargoCostoHora_un_destino" CHECK (num_nonnulls("clientId", "projectId") = 1);
ALTER TABLE "ProyectoTarifa" ADD CONSTRAINT "ProyectoTarifa_un_destino" CHECK (num_nonnulls("categoriaId", "operatorId") = 1);

-- Posición Supervisor (Ayudante, Medio oficial, Oficial y Oficial especializado ya existen). Valor hora en 0: se carga después.
INSERT INTO "ManoObraCategoria" ("id", "nombre", "valorHora", "ivaPorcentaje", "orden", "activo", "updatedAt")
SELECT 'mo_supervisor', 'Supervisor', 0, 21, 0, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "ManoObraCategoria" WHERE lower("nombre") = 'supervisor');

COMMIT;
