# Migración: costos de mano de obra

Fase 1 de costos reales por proyecto (`docs/costos/`). Agrega cinco tablas y la posición Supervisor:

| Cambio | Uso |
|---|---|
| `CostoHoraCategoria` | Lo que cuesta la hora de una posición, desde una fecha |
| `OperadorCondicion` | Posición y costo propio de cada persona, desde una fecha |
| `RecargoCostoHora` | % que suma al costo trabajar para un cliente o en un proyecto (uno de los dos), desde una fecha |
| `FactorCostoExtra` | Cuántas veces cuesta una hora extra, desde una fecha. Sin filas: × 2 |
| `ProyectoTarifa` | Valor hora que se cobra en un proyecto, por posición o por persona (uno de los dos) |
| Fila `mo_supervisor` en `ManoObraCategoria` | Solo si no hay una posición "Supervisor". Entra sin valor |

- **Aditiva**: no cambia columnas ni datos existentes. Las tablas quedan vacías hasta que se cargan los costos.

| Archivo | Qué hace |
|---|---|
| `up.sql` | Crea todo en una transacción |
| `down.sql` | Lo quita. **Se pierden los costos, recargos y valores por proyecto cargados** |

## Prueba realizada (28/12/2026)

Base local PostgreSQL 16 con el esquema de `main`: ida, vuelta e ida otra vez. En cada paso
`prisma migrate diff --exit-code` dio 0 diferencias contra el esquema que correspondía.

## Despliegue

> **Estado: aplicada en producción el 28/12/2026 (entre 13:42 y 13:48 UTC)**, proyecto Neon `HDB-JobPlanner`, rama
> `production`, en una transacción. Estructura idéntica a la probada en local (66 columnas, índices y restricciones, misma
> huella). Antes y después: 28 personas con la misma huella de `Operator` (`ab27f987…`), 141 proyectos, 45 clientes y
> 2296 registros de horas. Punto para la restauración puntual de Neon: 13:42 UTC (se conserva 6 horas).
> **No volver a ejecutar `up.sql`**: falta solo desplegar el código (paso 4).

El orden recomendado es primero la base y después el código. Si el código llega antes, no se rompe nada: los costos
aparecen como no instalados y la venta se calcula como siempre.

1. **Respaldo**: anotar la hora para la restauración puntual (o rama de Neon desde `production`).
2. **Ida**, con `DATABASE_URL` de producción por la URL directa (sin `-pooler`):
   ```bash
   psql "$DATABASE_URL" -f prisma/sql/20261228_costos_mano_obra/up.sql
   ```
3. **Verificación**: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma` sin diferencias en estas tablas.
4. **Código**: mergear el PR.

**Vuelta**: primero volver el código, después `down.sql`.
