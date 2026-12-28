-- Costos reales de proyectos (fase 2): vehículos y equipos, costos cargados al proyecto y materiales a costo.
-- Aditiva: 4 tablas nuevas. No cambia tablas ni datos existentes.
BEGIN;

-- CreateTable
CREATE TABLE "RecursoCosto" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "clase" TEXT NOT NULL,
    "propiedad" TEXT NOT NULL DEFAULT 'propio',
    "identificacion" TEXT,
    "unidad" TEXT NOT NULL,
    "proveedorId" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "observaciones" TEXT,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecursoCosto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecursoCostoVigencia" (
    "id" TEXT NOT NULL,
    "recursoId" TEXT NOT NULL,
    "vigenteDesde" TEXT NOT NULL,
    "costo" DOUBLE PRECISION NOT NULL,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecursoCostoVigencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProyectoCosto" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "rubro" TEXT NOT NULL,
    "recursoId" TEXT,
    "descripcion" TEXT NOT NULL,
    "fecha" TEXT NOT NULL,
    "fechaHasta" TEXT,
    "enCurso" BOOLEAN NOT NULL DEFAULT false,
    "cantidad" DOUBLE PRECISION NOT NULL,
    "unidad" TEXT NOT NULL,
    "costoUnitario" DOUBLE PRECISION NOT NULL,
    "comprobante" TEXT,
    "observaciones" TEXT,
    "creadoPorId" TEXT,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProyectoCosto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProyectoMaterialCosto" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "costoUnitario" DOUBLE PRECISION NOT NULL,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProyectoMaterialCosto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecursoCosto_proveedorId_idx" ON "RecursoCosto"("proveedorId");

-- CreateIndex
CREATE UNIQUE INDEX "RecursoCostoVigencia_recursoId_vigenteDesde_key" ON "RecursoCostoVigencia"("recursoId", "vigenteDesde");

-- CreateIndex
CREATE INDEX "ProyectoCosto_projectId_idx" ON "ProyectoCosto"("projectId");

-- CreateIndex
CREATE INDEX "ProyectoCosto_recursoId_idx" ON "ProyectoCosto"("recursoId");

-- CreateIndex
CREATE UNIQUE INDEX "ProyectoMaterialCosto_projectId_clave_key" ON "ProyectoMaterialCosto"("projectId", "clave");

-- AddForeignKey
ALTER TABLE "RecursoCosto" ADD CONSTRAINT "RecursoCosto_proveedorId_fkey" FOREIGN KEY ("proveedorId") REFERENCES "ProveedorVentas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecursoCostoVigencia" ADD CONSTRAINT "RecursoCostoVigencia_recursoId_fkey" FOREIGN KEY ("recursoId") REFERENCES "RecursoCosto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProyectoCosto" ADD CONSTRAINT "ProyectoCosto_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProyectoCosto" ADD CONSTRAINT "ProyectoCosto_recursoId_fkey" FOREIGN KEY ("recursoId") REFERENCES "RecursoCosto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProyectoMaterialCosto" ADD CONSTRAINT "ProyectoMaterialCosto_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Límites que Prisma no expresa
ALTER TABLE "RecursoCosto" ADD CONSTRAINT "RecursoCosto_clase_valida" CHECK ("clase" IN ('vehiculo', 'equipo'));
ALTER TABLE "RecursoCostoVigencia" ADD CONSTRAINT "RecursoCostoVigencia_costo_positivo" CHECK ("costo" > 0);
ALTER TABLE "ProyectoCosto" ADD CONSTRAINT "ProyectoCosto_importes_validos" CHECK ("cantidad" >= 0 AND "costoUnitario" > 0);
ALTER TABLE "ProyectoMaterialCosto" ADD CONSTRAINT "ProyectoMaterialCosto_costo_valido" CHECK ("costoUnitario" >= 0);

COMMIT;
