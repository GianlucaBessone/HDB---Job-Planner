# Migración: funciones por rol

Auditoría, P18 "Una sola pantalla de accesos". Crea la tabla `RolFuncion`: los cambios hechos en Ajustes → Accesos a
lo que da cada rol. Solo se guardan las diferencias con el catálogo del código (`lib/permisos.ts`); volver un casillero
a su valor original borra la fila.

- **Aditiva: primero la base, después el código.** Vacía, rigen los roles del código como hasta ahora.
- `down.sql` borra la tabla (primero volver el código).

## Despliegue

> **Estado: aplicada en producción el 02/12/2026**, antes del merge. Tabla creada, vacía.

1. `psql "$DATABASE_URL" -f prisma/sql/20261202_funciones_por_rol/up.sql`
2. Mergear el PR.
