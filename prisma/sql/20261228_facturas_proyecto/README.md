# Migración: facturas por proyecto

Fase 5 de costos por proyecto (`docs/costos/`). Agrega una tabla, `FacturaAsignacion`: qué parte de cada factura de
proveedor corresponde a un proyecto y si suma al costo, respalda algo ya cargado o es un gasto general.

- **Aditiva**: no cambia tablas ni datos existentes. La tabla queda vacía hasta que se asigna una factura.
- Requiere la fase 2 (`20261228_costos_reales`), ya aplicada en producción.
- Impide borrar en la base una factura asignada. Al borrar un proyecto, un costo o un viaje, su asignación se borra y la
  factura vuelve a figurar pendiente.

| Archivo | Qué hace |
|---|---|
| `up.sql` | Crea todo en una transacción |
| `down.sql` | Lo quita. **Se pierde el reparto de las facturas**; las facturas y los costos cargados no cambian |

## Prueba realizada (28/12/2026)

Base local PostgreSQL 16 con el esquema de `main`: ida, vuelta e ida otra vez. `prisma migrate diff` no encontró
diferencias contra el esquema que correspondía en ninguno de los pasos.

## Despliegue

> **Estado: pendiente.** Todavía no se aplicó en producción.

El orden recomendado es primero la base y después el código. Si el código llega antes, los costos y las facturas
funcionan igual y lo nuevo avisa que falta actualizar la base.

1. **Respaldo**: anotar la hora para la restauración puntual (o rama de Neon desde `production`).
2. **Ida**, con `DATABASE_URL` de producción por la URL directa (sin `-pooler`):
   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/20261228_facturas_proyecto/up.sql
   ```
3. **Verificación**: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma` sin diferencias en esta tabla.
4. **Código**: mergear el PR.

**Vuelta**: primero volver el código, después `down.sql`.
