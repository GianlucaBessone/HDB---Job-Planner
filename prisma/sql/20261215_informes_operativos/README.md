# Migración: informes operativos

Agrega el historial de **informes operativos semanales y mensuales** (`/informes-operativos`, sección Indicadores).
Crea una tabla nueva:

- `InformeOperativo`: uno por tipo y período (`tipo` + `periodoDesde`, única). Guarda la foto de los datos calculados
  (`datos`, JSON con versión de esquema), los KPI del historial (`resumen`), las observaciones y conclusiones, el
  análisis de IA si se usó, y quién lo creó, generó y validó.
- Un trigger impide modificar o borrar un informe **validado**: sus datos y conclusiones quedan como estaban aunque
  después cambien los registros operativos. Además se guarda un sello SHA-256 (`hashIntegridad`) que la pantalla
  verifica al abrirlo.

- **Aditiva: primero la base, después el código.** No toca tablas existentes ni agrega claves foráneas (los
  responsables se guardan con id y nombre, para que el informe no cambie si se edita o desactiva un usuario).
  Si el código llega antes, la pantalla avisa que falta la tabla: se puede ver la vista previa de cualquier período,
  pero no guardar informes.
- Funciones nuevas en `lib/permisos.ts` (no necesitan migración):
  - `informes_operativos.ver`: admin, supervisor y qa.
  - `informes_operativos.gestionar` (generar, recalcular, editar conclusiones, IA, borrar borradores): admin y supervisor.
  - `informes_operativos.validar`: admin.
- `down.sql` borra el trigger, la función y la tabla (primero volver el código). Borra también los informes validados.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261215_informes_operativos/up.sql`
2. Mergear el PR.
