-- Rediseño de BI, fase 6: indicadores con área, sector, categoría, sentido y tipo de valor, objetivo opcional,
-- y registros con período, origen y reemplazo (un solo registro vigente por indicador y período).
-- Aditiva: no borra registros. Completa columnas nuevas desde los datos existentes y recalcula el cumplimiento
-- con la regla nueva (D1).

BEGIN;

-- ─── Categorías de indicadores ──────────────────────────────────────────────
CREATE TABLE "KpiCategoria" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiCategoria_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "KpiCategoria_nombre_no_vacio" CHECK (length(btrim("nombre")) > 0)
);
CREATE UNIQUE INDEX "KpiCategoria_nombre_key" ON "KpiCategoria"(lower(btrim("nombre")));

-- ─── Kpi ────────────────────────────────────────────────────────────────────
ALTER TABLE "Kpi" ALTER COLUMN "okrId" DROP NOT NULL;

ALTER TABLE "Kpi"
    ADD COLUMN "areaId" TEXT,
    ADD COLUMN "sectorId" TEXT,
    ADD COLUMN "categoriaId" TEXT,
    ADD COLUMN "sentido" TEXT NOT NULL DEFAULT 'mayor',
    ADD COLUMN "tipoValor" TEXT NOT NULL DEFAULT 'numero',
    ADD COLUMN "permiteCargaManual" BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT "Kpi_sentido_valido" CHECK ("sentido" IN ('mayor', 'menor', 'rango')),
    ADD CONSTRAINT "Kpi_tipoValor_valido" CHECK ("tipoValor" IN ('numero', 'porcentaje', 'entero', 'moneda', 'horas'));

CREATE INDEX "Kpi_areaId_idx" ON "Kpi"("areaId");
CREATE INDEX "Kpi_sectorId_idx" ON "Kpi"("sectorId");
CREATE INDEX "Kpi_categoriaId_idx" ON "Kpi"("categoriaId");
ALTER TABLE "Kpi" ADD CONSTRAINT "Kpi_areaId_fkey"
    FOREIGN KEY ("areaId") REFERENCES "AreaOrganizacional"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Kpi" ADD CONSTRAINT "Kpi_sectorId_fkey"
    FOREIGN KEY ("sectorId") REFERENCES "AreaOrganizacional"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Kpi" ADD CONSTRAINT "Kpi_categoriaId_fkey"
    FOREIGN KEY ("categoriaId") REFERENCES "KpiCategoria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Área y sector: los del objetivo.
UPDATE "Kpi" k SET "areaId" = o."areaId", "sectorId" = o."sectorId"
FROM "Okr" o WHERE o."id" = k."okrId";

-- Tipo de valor: porcentaje si la unidad es "%".
UPDATE "Kpi" SET "tipoValor" = 'porcentaje' WHERE btrim(coalesce("unidadMedida", '')) = '%';

-- Tipo de registro: solo "Manual" o "Dataset". Otro valor ("Automatico") es "Dataset" si tiene dataset y, si no
-- (no se podía sincronizar), "Manual".
UPDATE "Kpi" SET "tipoRegistro" = CASE WHEN "datasetId" IS NOT NULL THEN 'Dataset' ELSE 'Manual' END
WHERE "tipoRegistro" IS NULL OR "tipoRegistro" NOT IN ('Manual', 'Dataset');
ALTER TABLE "Kpi" ADD CONSTRAINT "Kpi_tipoRegistro_valido" CHECK ("tipoRegistro" IN ('Manual', 'Dataset'));

-- Frecuencia: la forma canónica; sin una conocida, mensual (el período de cada registro depende de ella).
UPDATE "Kpi" SET "frecuenciaMedicion" = CASE lower(btrim(coalesce("frecuenciaMedicion", '')))
        WHEN 'diario' THEN 'Diario' WHEN 'diaria' THEN 'Diario' WHEN 'semanal' THEN 'Semanal'
        WHEN 'mensual' THEN 'Mensual' WHEN 'trimestral' THEN 'Trimestral' WHEN 'semestral' THEN 'Semestral'
        WHEN 'anual' THEN 'Anual' ELSE 'Mensual' END
WHERE "frecuenciaMedicion" IS DISTINCT FROM CASE lower(btrim(coalesce("frecuenciaMedicion", '')))
        WHEN 'diario' THEN 'Diario' WHEN 'diaria' THEN 'Diario' WHEN 'semanal' THEN 'Semanal'
        WHEN 'mensual' THEN 'Mensual' WHEN 'trimestral' THEN 'Trimestral' WHEN 'semestral' THEN 'Semestral'
        WHEN 'anual' THEN 'Anual' ELSE 'Mensual' END;

-- ─── KpiHistorico (registros) ──────────────────────────────────────────────
ALTER TABLE "KpiHistorico"
    ADD COLUMN "periodo" TEXT,
    ADD COLUMN "periodoInicio" DATE,
    ADD COLUMN "periodoFin" DATE,
    ADD COLUMN "origen" TEXT NOT NULL DEFAULT 'manual',
    ADD COLUMN "estado" TEXT NOT NULL DEFAULT 'vigente',
    ADD COLUMN "reemplazadoPorId" TEXT,
    ADD COLUMN "ejecucionId" TEXT,
    ADD CONSTRAINT "KpiHistorico_origen_valido" CHECK ("origen" IN ('manual', 'automatico', 'importacion')),
    ADD CONSTRAINT "KpiHistorico_estado_valido" CHECK ("estado" IN ('vigente', 'reemplazado'));

ALTER TABLE "KpiHistorico" ADD CONSTRAINT "KpiHistorico_reemplazadoPorId_fkey"
    FOREIGN KEY ("reemplazadoPorId") REFERENCES "KpiHistorico"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "KpiHistorico" ADD CONSTRAINT "KpiHistorico_ejecucionId_fkey"
    FOREIGN KEY ("ejecucionId") REFERENCES "DatasetEjecucion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Origen: las sincronizaciones dejaban este comentario.
UPDATE "KpiHistorico" SET "origen" = 'automatico' WHERE "comentario" LIKE 'Sincronización automática desde%';

-- Período de cada registro, por la frecuencia de su indicador y la fecha de calendario del registro: tal cual si se
-- cargó sin hora (medianoche UTC), en la hora de Buenos Aires si tiene hora (lib/okr/periodos.ts).
WITH f AS (
    SELECT h."id", k."frecuenciaMedicion" AS frecuencia,
           CASE WHEN h."fechaMedicion" = date_trunc('day', h."fechaMedicion") THEN h."fechaMedicion"::date
                ELSE (h."fechaMedicion" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date END AS d
    FROM "KpiHistorico" h JOIN "Kpi" k ON k."id" = h."kpiId"
    WHERE h."periodo" IS NULL
), p AS (
    SELECT "id",
        CASE frecuencia
            WHEN 'Diario' THEN to_char(d, 'YYYY-MM-DD')
            WHEN 'Semanal' THEN to_char(d, 'IYYY') || '-W' || to_char(d, 'IW')
            WHEN 'Trimestral' THEN to_char(d, 'YYYY') || '-T' || to_char(d, 'Q')
            WHEN 'Semestral' THEN to_char(d, 'YYYY') || '-S' || CASE WHEN extract(month FROM d) <= 6 THEN '1' ELSE '2' END
            WHEN 'Anual' THEN to_char(d, 'YYYY')
            ELSE to_char(d, 'YYYY-MM') END AS periodo,
        CASE frecuencia
            WHEN 'Diario' THEN d
            WHEN 'Semanal' THEN date_trunc('week', d)::date
            WHEN 'Trimestral' THEN date_trunc('quarter', d)::date
            WHEN 'Semestral' THEN make_date(extract(year FROM d)::int, CASE WHEN extract(month FROM d) <= 6 THEN 1 ELSE 7 END, 1)
            WHEN 'Anual' THEN date_trunc('year', d)::date
            ELSE date_trunc('month', d)::date END AS inicio,
        CASE frecuencia
            WHEN 'Diario' THEN d
            WHEN 'Semanal' THEN date_trunc('week', d)::date + 6
            WHEN 'Trimestral' THEN (date_trunc('quarter', d) + interval '3 months')::date - 1
            WHEN 'Semestral' THEN make_date(extract(year FROM d)::int, CASE WHEN extract(month FROM d) <= 6 THEN 6 ELSE 12 END, CASE WHEN extract(month FROM d) <= 6 THEN 30 ELSE 31 END)
            WHEN 'Anual' THEN make_date(extract(year FROM d)::int, 12, 31)
            ELSE (date_trunc('month', d) + interval '1 month')::date - 1 END AS fin
    FROM f
)
UPDATE "KpiHistorico" h SET "periodo" = p.periodo, "periodoInicio" = p.inicio, "periodoFin" = p.fin
FROM p WHERE p."id" = h."id";

-- Un solo registro vigente por indicador y período: el más reciente. Los demás quedan como reemplazados por él
-- (se conservan y se ven en el historial).
WITH r AS (
    SELECT "id", first_value("id") OVER w AS vigente, row_number() OVER w AS n
    FROM "KpiHistorico"
    WHERE "periodo" IS NOT NULL AND "estado" = 'vigente'
    WINDOW w AS (PARTITION BY "kpiId", "periodo" ORDER BY "fechaMedicion" DESC, "createdAt" DESC, "id" DESC)
)
UPDATE "KpiHistorico" h SET "estado" = 'reemplazado', "reemplazadoPorId" = r.vigente
FROM r WHERE r."id" = h."id" AND r.n > 1;

CREATE UNIQUE INDEX "KpiHistorico_vigente_por_periodo_key" ON "KpiHistorico"("kpiId", "periodo") WHERE "estado" = 'vigente';
CREATE INDEX "KpiHistorico_kpiId_periodoInicio_idx" ON "KpiHistorico"("kpiId", "periodoInicio");

-- ─── Cumplimiento con la regla nueva (D1) ──────────────────────────────────
-- Todos los indicadores existentes son "más es mejor": cumple si valor ≥ objetivo; en riesgo si valor ≥ mínimo
-- aceptable (o, sin mínimo válido, objetivo − 10 %). El porcentaje es valor / objetivo (antes, valor / máximo).
WITH ultimo AS (
    SELECT DISTINCT ON ("kpiId") "kpiId", "valorObtenido"
    FROM "KpiHistorico" WHERE "estado" = 'vigente'
    ORDER BY "kpiId", "periodoInicio" DESC NULLS LAST, "createdAt" DESC
)
UPDATE "Kpi" k SET
    "ultimoValor" = u."valorObtenido",
    "estadoCumplimiento" = CASE
        WHEN k."valorObjetivo" = 0 THEN CASE WHEN u."valorObtenido" >= 0 THEN 'Cumple' ELSE 'No Cumple' END
        WHEN u."valorObtenido" >= k."valorObjetivo" THEN 'Cumple'
        WHEN u."valorObtenido" >= CASE WHEN k."valorMinimoAceptable" IS NOT NULL AND k."valorMinimoAceptable" <= k."valorObjetivo"
                                       THEN k."valorMinimoAceptable" ELSE k."valorObjetivo" - abs(k."valorObjetivo") * 0.1 END THEN 'En Riesgo'
        ELSE 'No Cumple' END
FROM ultimo u WHERE u."kpiId" = k."id";

-- Avance de cada objetivo: promedio del cumplimiento (hasta 100 %) de sus indicadores activos con datos; sin datos,
-- 0 y "Sin datos" (D2, como lo calcula el código desde la fase 5).
WITH avance AS (
    SELECT o."id",
           round(avg(LEAST(100, GREATEST(0, CASE WHEN k."valorObjetivo" = 0 THEN CASE WHEN k."ultimoValor" >= 0 THEN 100 ELSE 0 END
                                                  WHEN k."valorObjetivo" > 0 THEN k."ultimoValor" / k."valorObjetivo" * 100
                                                  WHEN k."ultimoValor" >= k."valorObjetivo" THEN 100 ELSE 0 END)))
                     FILTER (WHERE k."id" IS NOT NULL)::numeric, 2) AS p
    FROM "Okr" o
    LEFT JOIN "Kpi" k ON k."okrId" = o."id" AND k."estado" = 'Activo' AND k."eliminadoEn" IS NULL AND k."ultimoValor" IS NOT NULL
    WHERE o."eliminadoEn" IS NULL
    GROUP BY o."id"
)
UPDATE "Okr" o SET
    "porcentajeAvance" = coalesce(a.p, 0),
    "estadoCumplimiento" = CASE WHEN a.p IS NULL THEN 'Sin datos' WHEN a.p >= 100 THEN 'Verde' WHEN a.p >= 70 THEN 'Amarillo' ELSE 'Rojo' END
FROM avance a WHERE a."id" = o."id";

COMMIT;
