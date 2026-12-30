# Control horario

Pantalla completa en `/timesheets/control-horario` para revisar las horas de cada persona y liquidar la quincena.
Pide `timesheets.control_horario`.

## Vistas

- **Persona:** se elige a alguien y se ve cada día del período con tres grupos: **registro** (lo que cargó el operario),
  **fichada GPS** y **controlado**. También aparecen los días sin datos, para poder marcar una falta.
- **Equipo:** horas a pagar por persona, novedades y cuántos días faltan controlar.
- **Proyectos:** horas registradas y controladas por cliente y proyecto.

## Controlar un día

Al tocar un día se abre el formulario. Se guarda todo junto:

| Dato | Regla |
|---|---|
| Horario | Uno o varios tramos (jornada cortada), o "No trabajó". Se puede copiar del registro o de la fichada |
| Horas extra | Cuántas de las horas trabajadas son extra. Se proponen las que el operario marcó como extra |
| Novedad | Falta y permiso: 0 h. Carpeta médica, vacaciones y licencia paga: 9 h por defecto, editables |
| Llegada tarde | A qué hora tenía que entrar y a qué hora llegó. No cambia las horas |

- **Sin controlar** valen las horas del registro. Si fichó pero no cargó el registro, cuentan 0 h.
- La novedad sin controlar sale de la causa del registro (Falta, Permiso, Carpeta Médica) o de los períodos de
  vacaciones cargados. Si ese día además trabajó, solo se propone lo que falta para completar las 9 h.
- **Controlar días sin diferencias** guarda juntos los días en que el registro coincide con la fichada y los de
  vacaciones. No incluye días con diferencias, sin fichada o cuyas horas no salen de su propio horario.
- "Días hábiles sin datos" cuenta de lunes a viernes, sin los feriados nacionales (`docs/FERIADOS.md`). Los feriados se
  marcan en el día, pero no cambian las horas pagables: una novedad en feriado sigue proponiendo la jornada.

## Horas por proyecto

Las registradas van tal cual. Las controladas de cada día se reparten según lo que cada proyecto tuvo en el registro,
con normales y extra por separado; sin registro, según la fichada. Las novedades no se asignan a proyectos.

## Informe

PDF y Excel, de todo el equipo o de una persona. El Excel trae cuatro hojas: **Liquidación**, **Detalle por día**,
**Novedades** y **Proyectos y clientes**. Cada grupo de columnas tiene su color y las horas a pagar van en verde. Si
quedan días sin controlar, el informe lo avisa arriba. Los estilos los escribe `lib/excelEstilos.ts`, porque la
edición libre de `xlsx` no los admite.

## API y datos

| Ruta | Uso |
|---|---|
| `GET /api/control-horario?from=&to=` | Días con registro, fichada, control, novedad y llegada tarde |
| `PUT /api/control-horario/dia` | Guarda el control completo de un día |
| `DELETE /api/control-horario/dia?operatorId=&fecha=` | Quita el control: vuelve a valer el registro |

Cálculos en `lib/controlHorario.ts` (pruebas en `tests-unit/controlHorario.test.ts`). Tablas: `ControlHorarioAjuste`
(horario y horas extra), `ControlHorarioNovedad` y `LlegadaTarde`. Migración:
`prisma/sql/20261222_control_horario_novedades`. Queda en la auditoría como `CONTROL_HORARIO`.
