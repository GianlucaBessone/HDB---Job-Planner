# Migración: llegadas tarde en el control horario

Permite marcar una jornada como **llegada tarde** al revisar el control horario (`/timesheets/control-horario`).
Crea una tabla nueva:

- `LlegadaTarde`: una por operador y día (`operatorId` + `fecha`, única). Guarda el ingreso registrado
  (`horaEsperada`), la hora real de llegada (`horaLlegada`, por defecto la de la fichada GPS), la demora en minutos,
  una observación opcional y quién la marcó. El informe de desempeño la usa para contar llegadas tarde.

- **Aditiva: primero la base, después el código.** No toca tablas existentes (solo una clave foránea a `Operator`,
  con borrado en cascada). Si el código llega antes, el control horario avisa que falta la tabla y no muestra el botón
  "Llegada tarde"; el cruce, los ajustes y el informe funcionan igual. El informe de desempeño sigue con la estimación.
- Sin funciones nuevas: marcar usa `timesheets.control_horario` (admin y supervisor por defecto).
- `down.sql` borra la tabla (primero volver el código).

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261214_llegada_tarde/up.sql`
2. Mergear el PR.
