# Feriados y días hábiles

Un **día hábil** es de lunes a viernes, sin los feriados nacionales. Los feriados salen de
[ArgentinaDatos](https://argentinadatos.com/docs/operations/get-feriados) y se guardan en la tabla `Feriado`.

- **Actualización**: una vez por semana, desde `/api/cron/reminders` (cron-job.org lo llama cada hora). Trae el año
  anterior, el actual y el próximo. Si el servicio falla, siguen valiendo los guardados y se reintenta a la hora.
- **Puentes turísticos y otros días no laborables** (tipos `puente` y `nolaborable`): se trabajan. Se muestran como "No
  laborable", pero cuentan como hábiles. En 2026 los tres puentes tuvieron la misma carga de horas que un día común.
  Para cambiarlo: `SE_TRABAJAN` en `lib/feriados.ts`.
- Sin feriados cargados, todo sigue contando de lunes a viernes.

## Dónde se usan

| Sección | Efecto |
|---|---|
| Recordatorio diario de horas | Sale solo los días hábiles. La alerta de ausentismo cuenta días hábiles sin horas |
| Agenda del equipo | Muestra el feriado. En Semana no cuenta como día disponible y "Repetir en toda la semana" lo saltea. Se puede asignar gente igual |
| Proyectos nuevos y presupuestos | Fecha de fin sugerida, días hábiles del plazo y disponibilidad del equipo |
| Control horario | "Días hábiles sin datos" no los cuenta; el día aparece marcado. No cambia las horas pagables |
| Informes operativos y desempeño | Días hábiles, capacidad, ocupación y horas esperadas |
| Datasets programados | "Primer / último día hábil". "De lunes a viernes" corre también los feriados |

Las vacaciones siguen contándose en días corridos.

## Código

`lib/feriados.ts` (cálculos), `lib/feriadosServidor.ts` (`cargarFeriados()` antes de calcular en el servidor y
`sincronizarFeriados()`), `lib/store/useFeriadosStore.ts` (`useFeriados()` en las pantallas), `GET /api/feriados`.
