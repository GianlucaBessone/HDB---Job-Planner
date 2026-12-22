# Migración: indicadores automáticos (período de cálculo y estado de la actualización)

Fase 8 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §10).

- **`Kpi.periodoCalculo`**: qué período calcula la actualización automática, `anterior` (el último cerrado: en
  diciembre, noviembre) o `en_curso`. Los automáticos existentes quedan en `en_curso`, que es lo que hacía
  "Actualizar" hasta ahora; el resto y los nuevos, en `anterior`.
- **`Kpi.ultimaActualizacion`** (última que terminó bien), **`ultimoIntento`**, **`estadoActualizacion`** (`ok` o
  `error`), **`errorActualizacion`** (el motivo, en lenguaje llano) y **`ultimaEjecucionId`** (la ejecución del
  dataset del último intento, sin clave foránea, como `DatasetEjecucion.kpiId`).
- Los automáticos que ya tenían registros automáticos toman de ahí su última actualización, con estado `ok`.

**Aditiva: primero la base, después el código.** El código anterior no lee las columnas nuevas.

```bash
psql "$DATABASE_URL" -f prisma/sql/20261224_bi_kpi_automaticos/up.sql
```

Vuelta atrás: `down.sql` (después de volver el código).
