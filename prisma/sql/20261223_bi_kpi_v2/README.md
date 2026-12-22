# Migración: indicadores v2 (área, categoría, sentido, tipo de valor y registros por período)

Fase 6 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §8).

- **`KpiCategoria`** (tabla nueva): categorías configurables de indicadores (Calidad, Productividad, Seguridad…).
  Nombre único sin distinguir mayúsculas ni espacios (índice por expresión que Prisma no modela).
- **`Kpi`**:
  - `okrId` pasa a ser opcional: un indicador operativo de un área no necesita un objetivo.
  - `areaId`, `sectorId` (del catálogo `AreaOrganizacional`) y `categoriaId`. Área y sector se completan con los de
    su objetivo.
  - `sentido`: `mayor` (todos los existentes: es como se calculaban), `menor` o `rango`.
  - `tipoValor`: `numero`, `porcentaje` (los que tenían unidad "%"), `entero`, `moneda` u `horas`.
  - `permiteCargaManual`: un automático acepta un valor a mano solo si está activo.
  - Normaliza `tipoRegistro` a `Manual` o `Dataset` (un `Automatico` sin dataset, que no se podía sincronizar, queda
    `Manual`) y `frecuenciaMedicion` a su forma canónica (sin una conocida, `Mensual`).
- **`KpiHistorico`** (registros): `periodo` ("2026-11", "2026-W47", "2026-T4"…), `periodoInicio`, `periodoFin`,
  `origen` (`manual`, `automatico` —las sincronizaciones, por su comentario— o `importacion`), `estado` (`vigente` o
  `reemplazado`), `reemplazadoPorId` y `ejecucionId` (la ejecución del dataset que lo produjo).
  - El período sale de la frecuencia del indicador y de la fecha del registro en la hora de Buenos Aires (una fecha
    sin hora se toma tal cual), igual que `lib/okr/periodos.ts`.
  - Si un período tiene varios registros (sincronizaciones repetidas), el más reciente queda vigente y los demás
    `reemplazado` por él. **No se borra ninguno**: se ven en el historial.
  - Índice único parcial `(kpiId, periodo) WHERE estado = 'vigente'`: un solo valor vigente por período, también
    con dos cargas simultáneas.
- **Cumplimiento (D1)**: recalcula `Kpi.ultimoValor` y `estadoCumplimiento` y el avance de los objetivos con la regla
  nueva: el porcentaje es valor / objetivo (antes, valor / máximo esperado) y el umbral de riesgo es el mínimo
  aceptable (antes, el 90 % fijo). Un objetivo sin datos queda en 0 y "Sin datos".

**Aditiva: primero la base, después el código.** El código anterior sigue funcionando con la base migrada: no lee
las columnas nuevas, y lo que registre entre la migración y el merge queda sin período (el código nuevo lo calcula de
la fecha y `relleno.sql` lo completa).

`down.sql` quita lo agregado y vuelve `okrId` a obligatorio; si hay indicadores sin objetivo se detiene y los lista.
Los registros reemplazados vuelven a ser registros comunes. Las normalizaciones de `tipoRegistro` y
`frecuenciaMedicion` no se revierten.

Probada ida y vuelta en una base local con registros repetidos en el mismo mes, un registro cargado a las 22 h de
Buenos Aires del último día del mes (01 h UTC del día siguiente), uno sin hora, semanas ISO de cambio de año (2026-W53,
2026-W01), un `Automatico` sin dataset y frecuencias en minúscula o vacías: los registros vuelven idénticos.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261223_bi_kpi_v2/up.sql`
2. Mergear el PR.
3. `psql "$DATABASE_URL" -f prisma/sql/20261223_bi_kpi_v2/relleno.sql` (completa el período de lo registrado entre
   1 y 2; se puede correr más de una vez).
