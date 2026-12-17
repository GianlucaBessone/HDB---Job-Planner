# Migración: ajuste por tramos (jornada cortada) en el control horario

Permite que el ajuste de una jornada en `/timesheets/control-horario` tenga más de un tramo (por ejemplo
08:00–12:00 y 14:00–18:00), para que las horas ajustadas no cuenten el corte.

- Agrega a `ControlHorarioAjuste` la columna `tramos` (JSONB, opcional): `[{ "ingreso": "HH:mm", "egreso": "HH:mm" }]`.
  `horaIngreso` y `horaEgreso` siguen guardando el primer ingreso y el último egreso, y `horas` la suma de los tramos,
  así que el informe de desempeño y los informes impresos no cambian.
- **Aditiva: primero la base, después el código.** Si el código llega antes, el control horario sigue mostrando los
  registros y fichadas por separado y permite ajustes de un solo tramo; al guardar uno de varios tramos avisa que
  falta la columna.
- `down.sql` borra la columna (primero volver el código). Los ajustes cortados quedan con el primer ingreso, el último
  egreso y las horas que ya tenían.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261217_ajuste_tramos/up.sql`
2. Mergear el PR.
