# Migración: vacaciones en la Agenda del equipo

Agrega la pestaña **Vacaciones** en la Agenda del equipo (`/planning`):

- Tabla `VacacionPeriodo`: un período por persona (`desde`/`hasta`, YYYY-MM-DD, inclusive). Mientras dura, la persona
  no se puede asignar en la agenda (ni en pantalla ni al guardar).
- `SystemSetting.diasAvisoVacaciones` (por defecto 3): días antes del inicio en que se avisa a los supervisores
  quién sale de vacaciones. 0 = sin aviso. Se configura en Configuración → Alertas y fichaje en la base.

- **Aditiva: primero la base, después el código. Obligatorio:** Prisma lee todas las columnas de `SystemSetting`, así
  que si el código llega antes fallan el fichado, Configuración y el proceso diario hasta correr `up.sql`.
- El aviso sale en el proceso diario `/api/cron/reminders` (cron-job.org), desde las 08:00 de Argentina, aunque el
  recordatorio de horas esté apagado. Cada período se avisa una sola vez (`avisadoAt`); uno cargado dentro del plazo
  se avisa en la siguiente corrida. Destinatarios: usuarios activos con rol supervisor.
- `down.sql` quita la tabla y la columna (primero volver el código). Se pierden los períodos cargados.

## Despliegue

> **Estado: aplicada en producción el 04/12/2026**, antes del merge. Tabla creada (vacía) y `diasAvisoVacaciones` = 3.

1. `psql "$DATABASE_URL" -f prisma/sql/20261204_vacaciones/up.sql`
2. Mergear el PR.
