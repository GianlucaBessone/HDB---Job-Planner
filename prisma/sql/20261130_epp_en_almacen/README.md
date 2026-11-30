# Migración: stock de EPP dentro del Almacén

Auditoría, P42 / FU16. Agrega `EppItem.productoId` (opcional, único, con clave foránea a `Producto`, `ON DELETE SET NULL`).
Un elemento de EPP vinculado a un producto lleva su stock en el Almacén: las entregas salen del almacén
predeterminado por el kardex general y lo no recibido vuelve. Sin vincular, el EPP sigue con su stock propio.

- **Aditiva: primero la base, después el código.** Ningún elemento queda vinculado: se vincula desde la edición del
  elemento (RRHH → EPP → Stock → Editar). Al vincular, el stock que tenía el EPP entra al almacén.
- `down.sql` quita la columna (primero volver el código y desvincular: el stock que pasó al almacén queda allí).

## Despliegue

> **Estado: aplicada en producción el 30/11/2026**, antes del merge. Columna, índice único y clave foránea creados; 12 elementos, ninguno vinculado.

1. `psql "$DATABASE_URL" -f prisma/sql/20261130_epp_en_almacen/up.sql`
2. Mergear el PR.
