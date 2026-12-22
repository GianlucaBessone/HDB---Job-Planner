# Migración: planes de acción desde el desvío

Fase 10 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §13). Un plan de acción de un indicador sigue siendo
una `Tarea` con `kpiId` (decisión P31): se ve en "Mis tareas", con sus comentarios y recordatorios.

- **`Tarea.kpiRegistroId`**: el registro del indicador (el valor de un período que no cumplió) que originó el plan.
  Si se borra el registro, queda vacío. Una corrección no lo borra: el valor anterior queda "reemplazado".

El resto ya existía en `Tarea` y ahora se usa: `prioridad`, `porcentajeAvance` (el avance, con cada actualización
como `TareaComentario`), `fechaCompletada` y `evidencia` (cierre y resultado) y `eficacia` (con su
`VerificacionEficacia`).

**Aditiva: primero la base, después el código.** El código anterior no lee la columna nueva.

```bash
psql "$DATABASE_URL" -f prisma/sql/20261226_bi_planes_accion/up.sql
```

Aplicada en producción el 22/12/2026, antes de publicar el código.

Vuelta atrás: `down.sql` (después de volver el código).
