-- Vuelta atrás de 20261227_bi_quitar_graficos: recrea "GraficoConfig" y sus 4 registros.
-- Volver primero el código que la usa (pestaña Gráficos y /api/okr-kpi/graficos).

BEGIN;

CREATE TABLE "GraficoConfig" (
    "id" TEXT NOT NULL,
    "codigoGrafico" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "tipoGrafico" TEXT NOT NULL,
    "vistaOrigen" TEXT,
    "configuracion" JSONB,
    "estado" TEXT NOT NULL DEFAULT 'Activo',
    "datasetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GraficoConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GraficoConfig_codigoGrafico_key" ON "GraficoConfig"("codigoGrafico");
CREATE INDEX "GraficoConfig_datasetId_idx" ON "GraficoConfig"("datasetId");
ALTER TABLE "GraficoConfig"
    ADD CONSTRAINT "GraficoConfig_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Respaldo de producción (22/12/2026). El dataset se vuelve a enlazar solo si todavía existe.
INSERT INTO "GraficoConfig" ("id", "codigoGrafico", "nombre", "descripcion", "tipoGrafico", "vistaOrigen", "configuracion", "estado", "datasetId", "createdAt", "updatedAt")
SELECT r."id", r."codigoGrafico", r."nombre", r."descripcion", r."tipoGrafico", r."vistaOrigen", r."configuracion"::jsonb, r."estado",
       (SELECT d."id" FROM "Dataset" d WHERE d."id" = r."datasetId"), r."createdAt"::timestamp, r."updatedAt"::timestamp
FROM (VALUES
    ('8daeffeb-c72b-46bd-aa4c-7cf7a139fcd8', 'GRF-001', 'Encuesta Cliente', '', 'Indicador', 'DASH-SRV-NPS-TREND',
     '{"ejeX":"mes","series":["promedio_nps"]}', 'Activo', '956a490b-9508-47de-a1d7-8fe246a0b904', '2026-06-25 20:25:58.13', '2026-08-26 14:24:25.66'),
    ('8bc90be6-1ecc-4de6-9426-0416fabe368a', 'GRF-DASH-001', 'TPI por Proyecto', NULL, 'Barra', NULL,
     '{"ejeX":"nombre","series":["ipt"]}', 'Activo', 'e0ae3c47-564c-4d2d-8692-836f4ff04273', '2026-06-27 01:44:36.278', '2026-06-27 01:44:36.278'),
    ('f7e2ac00-5511-48b5-8ae4-43b0be10ce8d', 'GRF-DASH-002', 'Clasificación de Performance', NULL, 'Torta', NULL,
     '{"ejeX":"clasificacion","series":["cantidad"],"colores":["#10b981","#f43f5e","#3b82f6"]}', 'Activo', 'f494dcbf-3779-492a-bc46-0547dbe9ba35', '2026-06-27 01:44:36.78', '2026-06-27 01:44:36.78'),
    ('e075f7e9-beec-4e7d-8300-3686401ad54c', 'GRF-DASH-003', 'Balance de Horas por Proyecto', NULL, 'Barra', NULL,
     '{"ejeX":"nombre","series":["ahorro"]}', 'Activo', 'bb86f53c-a0b0-47d4-8c3f-4e3a89d0059c', '2026-06-27 01:44:37.117', '2026-06-27 01:44:37.117')
) AS r("id", "codigoGrafico", "nombre", "descripcion", "tipoGrafico", "vistaOrigen", "configuracion", "estado", "datasetId", "createdAt", "updatedAt");

COMMIT;
