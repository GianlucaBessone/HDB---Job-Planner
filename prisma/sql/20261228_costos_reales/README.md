# Migración: costos reales de proyectos

Fase 2 de costos por proyecto (`docs/costos/`). Agrega cuatro tablas:

| Tabla | Uso |
|---|---|
| `RecursoCosto` | Vehículos y equipos, propios o alquilados |
| `RecursoCostoVigencia` | Su costo por km, hora, día, semana o mes, desde una fecha |
| `ProyectoCosto` | Costos cargados a un proyecto |
| `ProyectoMaterialCosto` | Costo de un material corregido a mano en un proyecto |

- **Aditiva**: no cambia tablas ni datos existentes. Las tablas quedan vacías hasta que se cargan costos.
- Requiere la fase 1 (`20261228_costos_mano_obra`), ya aplicada en producción.

| Archivo | Qué hace |
|---|---|
| `up.sql` | Crea todo en una transacción |
| `down.sql` | Lo quita. **Se pierden los vehículos, equipos y costos cargados** |

## Prueba realizada (28/12/2026)

Base local PostgreSQL 16 con el esquema de `main`: ida, vuelta e ida otra vez. `prisma migrate diff` no encontró
diferencias contra el esquema que correspondía en ninguno de los pasos.

## Despliegue

> **Estado: aplicada en producción el 28/12/2026 (entre 14:44 y 14:48 UTC)**, proyecto Neon `HDB-JobPlanner`, rama
> `production`, en una transacción. Estructura idéntica a la probada en local (65 columnas, índices y restricciones, misma
> huella `fcd60b2e…`). Antes y después: 141 proyectos, 28 proveedores, 1008 materiales, 2296 registros de horas y 1 viaje.
> Punto para la restauración puntual de Neon: 14:44 UTC (se conserva 6 horas).
> **No volver a ejecutar `up.sql`.** El código se publicó el mismo día (PR #137).

El orden recomendado es primero la base y después el código. Si el código llega antes, no se rompe nada: los costos de
vehículos y equipos aparecen como no instalados y el resto se calcula igual.

1. **Respaldo**: anotar la hora para la restauración puntual (o rama de Neon desde `production`).
2. **Ida**, con `DATABASE_URL` de producción por la URL directa (sin `-pooler`):
   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/20261228_costos_reales/up.sql
   ```
3. **Verificación**: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma` sin diferencias en estas tablas.
4. **Código**: mergear el PR.

**Vuelta**: primero volver el código, después `down.sql`.
