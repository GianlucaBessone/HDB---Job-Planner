-- Rediseño de BI, fase 4a: programación de ejecuciones ampliada y latido del cron.
-- Aditiva: agrega columnas y una tabla; convierte la programación vieja a la nueva sin borrarla.

BEGIN;

ALTER TABLE "Dataset"
    ADD COLUMN "programacion" JSONB,
    ADD COLUMN "programacionActiva" BOOLEAN NOT NULL DEFAULT true;

-- La programación vieja (frecuencia + hora) pasa a la nueva con los mismos horarios que calculaba el cron:
-- "Cada hora" al comienzo de cada hora, "Diario" todos los días, "Semanal" los domingos, "Mensual" el día 1.
-- Una hora inválida o vacía queda en 06:00. Igual que programacionDesdeLegado() en lib/datos/programacion.ts.
WITH legado AS (
    SELECT "id", "frecuencia",
        CASE WHEN btrim(coalesce("horaEjecucion", '')) ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
             THEN lpad(split_part(btrim("horaEjecucion"), ':', 1), 2, '0') || ':' || split_part(btrim("horaEjecucion"), ':', 2)
             ELSE '06:00' END AS hora
    FROM "Dataset"
    WHERE "tipoEjecucion" = 'Programada' AND "frecuencia" IS NOT NULL AND "programacion" IS NULL
)
UPDATE "Dataset" d SET "programacion" = CASE l."frecuencia"
    WHEN 'Cada hora' THEN jsonb_build_object('tipo', 'cada_horas', 'cadaHoras', 1, 'desde', '00:00', 'hasta', NULL,
        'dias', '["lun","mar","mie","jue","vie","sab","dom"]'::jsonb)
    WHEN 'Semanal' THEN jsonb_build_object('tipo', 'semanal', 'dias', '["dom"]'::jsonb, 'horas', jsonb_build_array(l.hora))
    WHEN 'Mensual' THEN jsonb_build_object('tipo', 'mensual', 'regla', jsonb_build_object('modo', 'dia', 'dia', 1),
        'horas', jsonb_build_array(l.hora))
    ELSE jsonb_build_object('tipo', 'diaria', 'horas', jsonb_build_array(l.hora), 'soloHabiles', false)
END
FROM legado l
WHERE d."id" = l."id";

-- ─── Latido del cron ─────────────────────────────────────────────────────────
CREATE TABLE "CronLatido" (
    "nombre" TEXT NOT NULL,
    "ultimoLlamado" TIMESTAMP(3),
    "resultado" JSONB,
    "jobExternoId" INTEGER,
    "jobUrl" TEXT,

    CONSTRAINT "CronLatido_pkey" PRIMARY KEY ("nombre")
);

COMMIT;
