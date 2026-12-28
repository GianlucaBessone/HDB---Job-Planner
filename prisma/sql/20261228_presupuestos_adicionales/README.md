# Migración: presupuestos completos

Fase 3 de costos por proyecto (`docs/costos/`). Agrega una tabla, `PresupuestoServicioAdicional`: vehículos, equipos,
subcontratos, viáticos y otros rubros cotizados en cada versión de un presupuesto, con su costo previsto.

- **Aditiva**: no cambia tablas ni datos existentes. La tabla queda vacía hasta que se cotiza un adicional.
- Requiere la fase 2 (`20261228_costos_reales`), ya aplicada en producción.

| Archivo | Qué hace |
|---|---|
| `up.sql` | Crea todo en una transacción |
| `down.sql` | Lo quita. **Se pierden los adicionales cotizados**; las copias congeladas de presupuestos aceptados no cambian |

## Prueba realizada (28/12/2026)

Base local PostgreSQL 16 con el esquema de `main`: ida, vuelta e ida otra vez. `prisma migrate diff` no encontró
diferencias contra el esquema que correspondía en ninguno de los pasos.

## Despliegue

> **Estado: aplicada en producción el 28/12/2026 (entre 17:10 y 17:11 UTC)**, proyecto Neon `HDB-JobPlanner`, rama
> `production`, en una transacción. Estructura idéntica a la probada en local (12 columnas, índices y restricciones, misma
> huella `58fad373…`). Antes y después: 1 presupuesto, 1 versión y 141 proyectos.
> Punto para la restauración puntual de Neon: 17:10 UTC (se conserva 6 horas).
> **No volver a ejecutar `up.sql`**: ya está aplicado y el código está publicado.

El orden recomendado es primero la base y después el código. Si el código llega antes, los presupuestos sin adicionales
funcionan igual y agregar uno avisa que todavía no está instalado.

1. **Respaldo**: anotar la hora para la restauración puntual (o rama de Neon desde `production`).
2. **Ida**, con `DATABASE_URL` de producción por la URL directa (sin `-pooler`):
   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/20261228_presupuestos_adicionales/up.sql
   ```
3. **Verificación**: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma` sin diferencias en esta tabla.
4. **Código**: mergear el PR.

**Vuelta**: primero volver el código, después `down.sql`.
