-- Rediseño de BI, fase 5: catálogo de áreas y sectores, tipo de objetivo y baja lógica de objetivos e indicadores.
-- Aditiva: no borra ni reescribe datos existentes ("areaResponsable" queda como estaba).

BEGIN;

-- ─── Áreas y sectores ────────────────────────────────────────────────────────
-- Un área es una fila sin padre; un sector, una fila cuyo padre es un área (un solo nivel).
CREATE TABLE "AreaOrganizacional" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "padreId" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AreaOrganizacional_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AreaOrganizacional_nombre_no_vacio" CHECK (length(btrim("nombre")) > 0)
);
CREATE INDEX "AreaOrganizacional_padreId_idx" ON "AreaOrganizacional"("padreId");
-- El mismo nombre no se repite entre las áreas, ni entre los sectores de un área (sin distinguir mayúsculas).
CREATE UNIQUE INDEX "AreaOrganizacional_padre_nombre_key"
    ON "AreaOrganizacional"(COALESCE("padreId", ''), lower(btrim("nombre")));
ALTER TABLE "AreaOrganizacional" ADD CONSTRAINT "AreaOrganizacional_padreId_fkey"
    FOREIGN KEY ("padreId") REFERENCES "AreaOrganizacional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Relleno: las áreas que ya se escribieron a mano en los objetivos.
INSERT INTO "AreaOrganizacional" ("id", "nombre", "orden", "updatedAt")
SELECT gen_random_uuid()::text, a.nombre, (row_number() OVER (ORDER BY a.nombre)) * 10, CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT ON (lower(btrim("areaResponsable"))) btrim("areaResponsable") AS nombre
    FROM "Okr"
    WHERE "areaResponsable" IS NOT NULL AND btrim("areaResponsable") <> ''
    ORDER BY lower(btrim("areaResponsable")), btrim("areaResponsable")
) AS a;

-- ─── Okr: tipo, área, sector y baja lógica ──────────────────────────────────
ALTER TABLE "Okr"
    ADD COLUMN "tipo" TEXT NOT NULL DEFAULT 'estrategico',
    ADD COLUMN "areaId" TEXT,
    ADD COLUMN "sectorId" TEXT,
    ADD COLUMN "eliminadoEn" TIMESTAMP(3),
    ADD COLUMN "eliminadoPorId" TEXT,
    ADD COLUMN "motivoEliminacion" TEXT,
    ADD CONSTRAINT "Okr_tipo_valido" CHECK ("tipo" IN ('estrategico', 'area', 'calidad'));

CREATE INDEX "Okr_areaId_idx" ON "Okr"("areaId");
CREATE INDEX "Okr_sectorId_idx" ON "Okr"("sectorId");
CREATE INDEX "Okr_eliminadoEn_idx" ON "Okr"("eliminadoEn");
ALTER TABLE "Okr" ADD CONSTRAINT "Okr_areaId_fkey"
    FOREIGN KEY ("areaId") REFERENCES "AreaOrganizacional"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Okr" ADD CONSTRAINT "Okr_sectorId_fkey"
    FOREIGN KEY ("sectorId") REFERENCES "AreaOrganizacional"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "Okr" o SET "areaId" = a."id"
FROM "AreaOrganizacional" a
WHERE a."padreId" IS NULL AND lower(btrim(o."areaResponsable")) = lower(a."nombre");

-- ─── Kpi: baja lógica ───────────────────────────────────────────────────────
ALTER TABLE "Kpi"
    ADD COLUMN "eliminadoEn" TIMESTAMP(3),
    ADD COLUMN "eliminadoPorId" TEXT,
    ADD COLUMN "motivoEliminacion" TEXT;
CREATE INDEX "Kpi_eliminadoEn_idx" ON "Kpi"("eliminadoEn");

COMMIT;
