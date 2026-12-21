# Migración: datasets v2 (categorías, historial de ejecuciones, alertas y baja lógica)

Fase 3 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §4).

- **`DatasetCategoria`** (tabla nueva): categorías configurables desde la pantalla de datasets. Se siembran
  Operativos, Producción, Mantenimiento, Facturación, Administración, Recursos Humanos, Calidad y Otros.
- **`Dataset`**:
  - `categoriaId`: la categoría del dataset (opcional; si se borra la categoría queda "Sin categoría").
  - `fallasConsecutivas` y `alertaEnviadaEn`: controlan los avisos de falla para no repetirlos (se avisa al pasar de
    bien a mal y, si sigue fallando, una vez por día). Los datasets que hoy están en error arrancan con 1: su próxima
    falla avisa que "sigue fallando", no como si fuera la primera.
  - `eliminadoEn`, `eliminadoPorId`, `motivoEliminacion`: baja lógica. Antes, eliminar un dataset sin KPI ni gráficos
    lo borraba con todo su historial; ahora el historial queda siempre.
- **`DatasetEjecucion`**: `origen` (manual, programada, kpi, grafico), `usuarioNombre`, `kpiId`, `fechaFin`,
  `variables` (valores con que se resolvió la consulta), `errorCodigo` (SQLSTATE) y `errorDetalle`. Estados nuevos:
  `EnCurso` (la fila se crea al empezar) e `Interrumpida` (quedó en curso más del doble de su tiempo límite).
  Para el historial existente se completan `origen` (desde `tipo`), `usuarioNombre` y `fechaFin` (desde la duración).
- **`DatasetSuscripcion`** (tabla nueva): quién recibe el aviso de falla de un dataset o de una categoría entera
  (un `CHECK` exige uno de los dos). El responsable de cada dataset queda suscripto.

**Aditiva: primero la base, después el código.** No borra ni reescribe datos existentes; el código nuevo lee las
columnas nuevas, así que la base tiene que estar migrada antes del merge. El código anterior sigue funcionando con
la base migrada.

`down.sql` quita todo lo agregado (primero volver el código). Las ejecuciones no se borran; los datasets dados de baja
vuelven a aparecer, inactivos y deshabilitados.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261221_bi_datasets_v2/up.sql`
2. Mergear el PR.

**Estado:** aplicada en producción el 21/12/2026, antes del merge (8 categorías, 2 suscripciones de responsables,
195 ejecuciones completadas con hora de fin).
