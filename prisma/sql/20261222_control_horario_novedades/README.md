# Migración: horas extra controladas y novedades en el control horario

Rediseño del control horario (`/timesheets/control-horario`) para liquidar quincenas: cada jornada queda
**controlada** con sus horas normales, sus horas extra y, si corresponde, una novedad.

- `ControlHorarioAjuste.horasExtra` (DOUBLE PRECISION, opcional): cuántas de las horas controladas son extra.
  Los ajustes existentes quedan en `null` y siguen tomando las extra del registro del operario.
- Tabla nueva `ControlHorarioNovedad`: una por operador y día (`operatorId` + `fecha`, única). `tipo` es `falta`,
  `permiso`, `carpeta_medica`, `vacaciones` o `licencia_paga`; `horasPagables` es 0 en falta y permiso y las horas a
  pagar en el resto (por defecto la jornada de 9 h). Clave foránea a `Operator` con borrado en cascada.

- **Aditiva: primero la base, después el código.** No modifica datos existentes. Si el código llega antes, el control
  horario se puede consultar e imprimir, pero no guardar controles hasta aplicar la migración (la pantalla avisa).
- Sin funciones nuevas: usa `timesheets.control_horario` (admin y supervisor por defecto).
- `down.sql` borra la tabla y la columna (primero volver el código). Se pierden las novedades y las extra controladas.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261222_control_horario_novedades/up.sql`
2. Mergear el PR.
