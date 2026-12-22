-- bi_kpi_v2: completa el período de los registros que el código anterior guardó sin período (entre la migración y el
-- merge). Idempotente: sin registros sin período, no cambia nada.
-- En cada período afectado queda vigente el registro más reciente (entre los nuevos y el que ya estaba vigente); los
-- demás, reemplazados por él.

BEGIN;

CREATE TEMP TABLE _sin_periodo ON COMMIT DROP AS
WITH f AS (
    SELECT h."id", k."frecuenciaMedicion" AS frecuencia,
           CASE WHEN h."fechaMedicion" = date_trunc('day', h."fechaMedicion") THEN h."fechaMedicion"::date
                ELSE (h."fechaMedicion" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date END AS d
    FROM "KpiHistorico" h JOIN "Kpi" k ON k."id" = h."kpiId"
    WHERE h."periodo" IS NULL
)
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
FROM f;

-- Los nuevos entran como reemplazados (así no chocan con el vigente de su período) …
UPDATE "KpiHistorico" h SET
    "periodo" = s.periodo, "periodoInicio" = s.inicio, "periodoFin" = s.fin, "estado" = 'reemplazado',
    "origen" = CASE WHEN h."comentario" LIKE 'Sincronización automática desde%' THEN 'automatico' ELSE h."origen" END
FROM _sin_periodo s WHERE s."id" = h."id";

-- … y en cada período afectado se elige el vigente entre los nuevos y el que ya estaba.
CREATE TEMP TABLE _orden ON COMMIT DROP AS
SELECT h."id", first_value(h."id") OVER w AS vigente, row_number() OVER w AS n
FROM "KpiHistorico" h
JOIN (SELECT DISTINCT x."kpiId", x."periodo" FROM "KpiHistorico" x JOIN _sin_periodo s ON s."id" = x."id") g
  ON g."kpiId" = h."kpiId" AND g."periodo" = h."periodo"
WHERE h."id" IN (SELECT "id" FROM _sin_periodo) OR h."estado" = 'vigente'
WINDOW w AS (PARTITION BY h."kpiId", h."periodo" ORDER BY h."fechaMedicion" DESC, h."createdAt" DESC, h."id" DESC);

UPDATE "KpiHistorico" h SET "estado" = 'reemplazado', "reemplazadoPorId" = o.vigente FROM _orden o WHERE o."id" = h."id" AND o.n > 1;
UPDATE "KpiHistorico" h SET "estado" = 'vigente', "reemplazadoPorId" = NULL FROM _orden o WHERE o."id" = h."id" AND o.n = 1;

COMMIT;
