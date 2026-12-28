# Migración: carga única de horas

Une cada registro de horas con su orden de trabajo (`docs/costos/CARGA-UNICA-HORAS.md`).

| Tabla | Columnas nuevas |
|---|---|
| `TimeEntry` | `ordenTrabajoId`, `sinOrdenTrabajo`, `otCicloId` (ciclo firmado que ya la cobró) |
| `OtCicloOperador` | `horasRegistradas`, `motivoAjuste` |

- **Aditiva**: columnas opcionales o con valor por defecto, dos índices y un control. No cambia ninguna hora ni importe.
- El código anterior funciona igual con la base migrada.
- **El código nuevo no funciona sin la migración**: el registro de horas y las órdenes de trabajo fallarían. Primero la base, después el código.

| Archivo | Qué hace |
|---|---|
| `up.sql` | Agrega todo en una transacción |
| `down.sql` | Lo quita. **Se pierde en qué orden se hizo cada hora y el motivo de los ajustes**; las horas y los importes quedan como están |

## Prueba realizada (28/12/2026)

Base local PostgreSQL 16 con el esquema de `main`: ida, vuelta e ida otra vez. `prisma migrate diff` no encontró
diferencias contra el esquema que correspondía en ninguno de los pasos.

## Despliegue

> **Estado: sin aplicar en producción.** Requiere autorización del responsable.

1. **Respaldo**: anotar la hora para la restauración puntual (o rama de Neon desde `production`).
2. **Ida**, con `DATABASE_URL` de producción por la URL directa (sin `-pooler`):
   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/20261228_ot_horas_registro/up.sql
   ```
3. **Verificación**: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma` sin diferencias en estas tablas.
4. **Código**: mergear el PR.

**Vuelta**: primero volver el código, después `down.sql`.
