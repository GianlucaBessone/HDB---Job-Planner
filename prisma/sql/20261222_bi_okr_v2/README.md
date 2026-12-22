# Migración: objetivos v2 (áreas y sectores, tipo de objetivo y baja lógica)

Fase 5 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §7 y §8.5).

- **`AreaOrganizacional`** (tabla nueva): catálogo de áreas y sectores, configurable desde Objetivos e indicadores.
  Un área no tiene padre; un sector tiene por padre un área (un solo nivel). Un índice único por expresión impide
  repetir un nombre entre las áreas o entre los sectores de un área, sin distinguir mayúsculas ni espacios (Prisma
  no lo modela; `prisma migrate diff` contra el esquema da vacío). Se siembra con las áreas ya escritas a mano en
  `Okr.areaResponsable`.
- **`Okr`**:
  - `tipo`: `estrategico` (valor de los existentes), `area` o `calidad` (un `CHECK` lo controla).
  - `areaId`, `sectorId`: área y sector del catálogo. Se completa `areaId` desde `areaResponsable`. Si se borra un
    área queda en blanco; el código no las borra, las desactiva.
  - `eliminadoEn`, `eliminadoPorId`, `motivoEliminacion`: baja lógica.
  - `areaResponsable` queda: el código nuevo lo sigue escribiendo con el nombre del área elegida.
- **`Kpi`**: `eliminadoEn`, `eliminadoPorId`, `motivoEliminacion` (baja lógica).

**Aditiva: primero la base, después el código.** No borra ni reescribe datos existentes; el código nuevo lee las
columnas nuevas, así que la base tiene que estar migrada antes del merge. El código anterior sigue funcionando con
la base migrada (no conoce la baja lógica: hasta el merge no hay bajas).

`down.sql` quita todo lo agregado (primero volver el código). Los objetivos dados de baja vuelven como "Cancelado" y
los indicadores como "Inactivo"; sus registros y planes nunca se borraron.

Probada ida y vuelta en una base local con objetivos con el área escrita de varias maneras (`Operaciones`,
` operaciones `, vacía, nula): quedan dos áreas, y `Okr` vuelve idéntico después de `down.sql`.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261222_bi_okr_v2/up.sql`
2. Mergear el PR.

**Estado: aplicada en producción el 22/12/2026**, antes del merge. Quedó un área ("Operaciones"), con OKR-001
vinculado; OKR-002 tenía el área vacía y quedó sin área. Ningún objetivo ni indicador dado de baja.
