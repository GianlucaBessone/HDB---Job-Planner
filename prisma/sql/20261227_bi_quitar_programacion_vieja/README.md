# Migración: se quitan las columnas de la programación vieja de datasets

Fase 12 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §5 y §15). Desde la fase 4a
(`prisma/sql/20261221_bi_programacion`) la programación de un dataset está en `Dataset.programacion`, y
`frecuencia`, `horaEjecucion` y `cronExpresion` se leían solo para un dataset que no se hubiera convertido. En
producción no queda ninguno: los 5 datasets tienen `programacion` o son manuales.

- Se borran `Dataset.frecuencia`, `Dataset.horaEjecucion` y `Dataset.cronExpresion`.
- Se conservan `tipoEjecucion`, `programacion`, `programacionActiva` y `zonaHoraria`.

Al 22/12/2026 solo DS-001 tenía valores (`Semanal`, `09:00`, ya convertido a "domingos 09:00") y DS-004 dos textos
vacíos. `down.sql` los repone. `up.sql` se detiene sin borrar nada si encuentra un dataset programado sin
`programacion`.

**Destructiva: primero el código, después la base.**

## Despliegue

1. Mergear el PR y esperar el despliegue.
2. `psql "$DATABASE_URL" -f prisma/sql/20261227_bi_quitar_programacion_vieja/up.sql`

Vuelta atrás: volver el código y correr `down.sql`.

**Estado: aplicada en producción el 22/12/2026**, después del merge de #132 y del despliegue. Ningún dataset
programado estaba sin `programacion`; DS-001 sigue semanal (próxima ejecución el domingo 27/12, 09:00).
