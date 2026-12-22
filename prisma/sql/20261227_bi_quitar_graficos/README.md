# Migración: se quita la sección Gráficos

Fase 12 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §12). La pestaña Gráficos guardaba un nombre, un tipo,
un dataset y los ejes, pero no se podía poner en ningún tablero salvo tres gráficos que el Tablero general buscaba por
código fijo (`GRF-DASH-001..003`). Desde la fase 11 el tablero los dibuja con sus propios datos y filtros, y ver un
dataset como gráfico pasó a la vista previa del editor de datasets (pestaña "Gráfico" del resultado de "Probar").

**Destructiva: primero el código, después la base.** El código de esta fase ya no lee `GraficoConfig`; el anterior
sí, así que la tabla se borra solo con el código nuevo publicado.

Al 22/12/2026 la tabla tenía 4 registros:

| Código | Nombre | Tipo | Dataset |
|---|---|---|---|
| GRF-001 | Encuesta Cliente | Indicador | DS-004 |
| GRF-DASH-001 | TPI por Proyecto | Barra | DS-DASH-001 |
| GRF-DASH-002 | Clasificación de Performance | Torta | DS-DASH-002 |
| GRF-DASH-003 | Balance de Horas por Proyecto | Barra | DS-DASH-003 |

`down.sql` los recrea tal cual. `up.sql` se detiene sin borrar nada si encuentra un gráfico que no esté en esa lista.
Los datasets `DS-DASH-001..003` quedan: ya nadie los usa y se pueden eliminar desde Datasets (baja lógica) si no
hacen falta.

## Despliegue

1. Mergear el PR y esperar el despliegue.
2. `psql "$DATABASE_URL" -f prisma/sql/20261227_bi_quitar_graficos/up.sql`

Vuelta atrás: volver el código y correr `down.sql`.

**Estado: aplicada en producción el 22/12/2026**, después del merge de #132 y del despliegue. Antes de borrar se
comprobó que la tabla tuviera solo los 4 registros de arriba; `GraficoConfig` ya no existe.
