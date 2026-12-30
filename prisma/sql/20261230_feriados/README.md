# Migración: feriados

Crea la tabla `Feriado` (una fila por fecha) para calcular días hábiles. Ver `docs/FERIADOS.md`.

- **Aditiva**: no toca otras tablas. Conviene primero la base y después el código; si el código llega antes, los días
  hábiles siguen siendo de lunes a viernes hasta correr `up.sql`.
- Se completa sola en la primera llamada a `/api/cron/reminders` (cada hora).
- `down.sql` borra la tabla. Los datos se pueden volver a bajar.

## Despliegue

> **Estado: pendiente en producción.**

1. `psql "$DATABASE_URL" -f prisma/sql/20261230_feriados/up.sql`
2. Mergear el PR.
