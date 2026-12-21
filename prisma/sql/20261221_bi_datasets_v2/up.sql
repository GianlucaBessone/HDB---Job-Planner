-- Rediseño de BI, fase 3: categorías de datasets, historial de ejecuciones completo,
-- suscripciones a alertas de falla y baja lógica. Aditiva: no borra ni reescribe datos existentes.

BEGIN;

-- ─── Categorías ──────────────────────────────────────────────────────────────
CREATE TABLE "DatasetCategoria" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DatasetCategoria_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DatasetCategoria_nombre_key" ON "DatasetCategoria"("nombre");

INSERT INTO "DatasetCategoria" ("id", "nombre", "orden", "updatedAt")
SELECT gen_random_uuid()::text, c.nombre, c.orden, CURRENT_TIMESTAMP
FROM (VALUES
    ('Operativos', 10), ('Producción', 20), ('Mantenimiento', 30), ('Facturación', 40),
    ('Administración', 50), ('Recursos Humanos', 60), ('Calidad', 70), ('Otros', 80)
) AS c(nombre, orden);

-- ─── Dataset: categoría, control de alertas y baja lógica ───────────────────
ALTER TABLE "Dataset"
    ADD COLUMN "categoriaId" TEXT,
    ADD COLUMN "fallasConsecutivas" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "alertaEnviadaEn" TIMESTAMP(3),
    ADD COLUMN "eliminadoEn" TIMESTAMP(3),
    ADD COLUMN "eliminadoPorId" TEXT,
    ADD COLUMN "motivoEliminacion" TEXT;

CREATE INDEX "Dataset_categoriaId_idx" ON "Dataset"("categoriaId");
CREATE INDEX "Dataset_eliminadoEn_idx" ON "Dataset"("eliminadoEn");
ALTER TABLE "Dataset" ADD CONSTRAINT "Dataset_categoriaId_fkey"
    FOREIGN KEY ("categoriaId") REFERENCES "DatasetCategoria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Un dataset que hoy está en error arranca con una falla registrada: su próxima falla avisa que "sigue fallando"
-- (no como si fuera la primera), y la próxima ejecución exitosa lo pone en cero.
UPDATE "Dataset" SET "fallasConsecutivas" = 1 WHERE "estado" = 'Error';

-- ─── DatasetEjecucion: origen, quién, cuándo terminó, variables y detalle del error ─
ALTER TABLE "DatasetEjecucion"
    ADD COLUMN "usuarioNombre" TEXT,
    ADD COLUMN "origen" TEXT NOT NULL DEFAULT 'manual',
    ADD COLUMN "kpiId" TEXT,
    ADD COLUMN "fechaFin" TIMESTAMP(3),
    ADD COLUMN "variables" JSONB,
    ADD COLUMN "errorCodigo" TEXT,
    ADD COLUMN "errorDetalle" JSONB;

CREATE INDEX "DatasetEjecucion_datasetId_fechaEjecucion_idx" ON "DatasetEjecucion"("datasetId", "fechaEjecucion");

-- Historial existente: el origen sale del tipo, y el nombre de quien la inició, del operador.
UPDATE "DatasetEjecucion" SET "origen" = 'programada' WHERE "tipo" = 'Programada';
UPDATE "DatasetEjecucion" e SET "usuarioNombre" = o."nombreCompleto"
FROM "Operator" o WHERE o."id" = e."usuarioId" AND e."usuarioNombre" IS NULL;
-- La duración ya estaba registrada: la hora de fin se deduce de ella.
UPDATE "DatasetEjecucion"
SET "fechaFin" = "fechaEjecucion" + ("duracionMs" * INTERVAL '1 millisecond')
WHERE "fechaFin" IS NULL;

-- ─── Suscripciones a alertas de falla ────────────────────────────────────────
CREATE TABLE "DatasetSuscripcion" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "datasetId" TEXT,
    "categoriaId" TEXT,
    "avisarRecuperacion" BOOLEAN NOT NULL DEFAULT false,
    "push" BOOLEAN NOT NULL DEFAULT true,
    "creadoPorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DatasetSuscripcion_pkey" PRIMARY KEY ("id"),
    -- Se sigue un dataset o una categoría entera, nunca los dos ni ninguno.
    CONSTRAINT "DatasetSuscripcion_dataset_o_categoria" CHECK (("datasetId" IS NULL) <> ("categoriaId" IS NULL))
);
CREATE INDEX "DatasetSuscripcion_datasetId_idx" ON "DatasetSuscripcion"("datasetId");
CREATE INDEX "DatasetSuscripcion_categoriaId_idx" ON "DatasetSuscripcion"("categoriaId");
CREATE UNIQUE INDEX "DatasetSuscripcion_operatorId_datasetId_key" ON "DatasetSuscripcion"("operatorId", "datasetId");
CREATE UNIQUE INDEX "DatasetSuscripcion_operatorId_categoriaId_key" ON "DatasetSuscripcion"("operatorId", "categoriaId");
ALTER TABLE "DatasetSuscripcion" ADD CONSTRAINT "DatasetSuscripcion_operatorId_fkey"
    FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DatasetSuscripcion" ADD CONSTRAINT "DatasetSuscripcion_datasetId_fkey"
    FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DatasetSuscripcion" ADD CONSTRAINT "DatasetSuscripcion_categoriaId_fkey"
    FOREIGN KEY ("categoriaId") REFERENCES "DatasetCategoria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- El responsable de cada dataset queda suscripto, como hará el código con los datasets nuevos.
INSERT INTO "DatasetSuscripcion" ("id", "operatorId", "datasetId", "avisarRecuperacion", "updatedAt")
SELECT gen_random_uuid()::text, d."responsableId", d."id", true, CURRENT_TIMESTAMP
FROM "Dataset" d
WHERE d."responsableId" IS NOT NULL;

COMMIT;
