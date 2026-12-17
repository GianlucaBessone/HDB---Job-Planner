# Desempeño del personal

Pestaña **Desempeño** de la ficha de la persona (`/personas/[id]?tab=desempeno`; la propia, en *Mi ficha*). Junta el
historial de desempeño de cada persona:

| Tipo | Quién lo ve | Contenido |
|---|---|---|
| Informe de desempeño | Interno o compartido con la persona | Período, datos del sistema, evaluación por criterio, calificación, análisis con IA, plan de mejora y comparación con el informe anterior. Escaneo firmado opcional. |
| Llamado de atención | **Siempre** la persona | Motivo, fecha del hecho, gravedad (leve, moderada, grave) y descripción escrita **o** el escrito firmado escaneado (PDF o imagen). |
| Nota de RRHH | Interna o compartida con la persona | Texto libre y escaneo opcional. |

Los escaneos se ven dentro de la app (visor PDF o imagen) y se pueden abrir aparte.

## Accesos

| Función (`lib/permisos.ts`) | Por defecto | Permite |
|---|---|---|
| `rrhh.desempeno_ver` | admin, supervisor | Ver todo el historial de otras personas, también lo interno |
| `rrhh.desempeno_gestionar` | admin, supervisor | Crear informes (con IA), llamados de atención y notas; editarlos y borrarlos |

- **RRHH:** no hay un rol RRHH; a quien hace RRHH se le dan las dos funciones como permiso especial (Usuarios →
  Accesos y permisos especiales). Para abrir la ficha de otra persona además necesita la vista Usuarios o Legajo.
- **La propia persona** ve solo sus llamados de atención y lo compartido, aunque tenga las funciones: nadie ve lo
  interno de sí mismo ni carga registros propios. Al abrir un registro deja constancia con **Tomé conocimiento**
  (`conocidoAt`); quien gestiona ve si está leído o no.
- Cuando se crea un llamado de atención, o algo se comparte (al crearlo o al pasarlo de interno a compartido), la
  persona recibe un aviso en el centro de actividad que lleva a *Mi ficha → Desempeño*.

## Informe asistido por IA

1. **Período y datos.** Desde, hasta, hora de entrada de referencia (08:00) y tolerancia (15 min). *Recopilar datos*
   trae del sistema (`recopilarMetricas`, `lib/rrhh/desempeno.ts`):
   - Horas trabajadas, horas extra, días trabajados sobre días hábiles (sin vacaciones) y horas por mes (registro de
     horas, sin las filas con causa).
   - Faltas, carpetas médicas y otras causas: días con `TimeEntry.causaRegistro` (la causa que contiene "falta" o
     "ausen" cuenta como falta; "médica" o "carpeta", como carpeta médica; el resto, por nombre).
   - Llegadas tarde: primero, las que marcó quien revisó el control horario (`LlegadaTarde`, ver
     [Control horario](#llegadas-tarde-en-el-control-horario)), con la demora contra el ingreso registrado. Para el resto
     de los días se estima: el primer ingreso supera hora de entrada + tolerancia. Ese ingreso sale del ajuste validado
     del control horario; si no hay, de la primera fichada GPS; si no, del registro de horas. Cada fecha indica si fue
     marcada o estimada, y la IA recibe las dos cantidades por separado.
   - Proyectos en los que participó (horas y días), tareas (completadas, a tiempo, vencidas sin completar),
     capacitaciones y competencias, vacaciones, viajes, sugerencias presentadas, llamados de atención del período y
     fichadas marcadas como sospechosas.
2. **Evaluación.** Puntaje de 1 a 5 por criterio (asistencia, calidad, productividad, seguridad, equipo, iniciativa),
   calificación general y observaciones del evaluador.
3. **Análisis con IA** (`DESEMPENO_ANALISIS`, `lib/ai/prompts.ts`): resumen, fortalezas, aspectos a mejorar, alertas,
   calificación sugerida, **plan de mejora** (objetivo, acciones, indicador medible, plazo, responsable) y
   **comparación con el informe anterior** (tendencia, resumen de cambios, si se cumplió el plan anterior y tabla
   antes/ahora). El anterior es el último informe cuyo período termina antes del actual. Todo es editable antes de
   guardar; también se puede escribir sin IA.
4. **Guardar.** Título, fecha, visibilidad y el informe firmado escaneado (opcional).

Reglas del análisis: a la IA no le llegan nombre, DNI ni fechas de carpetas médicas (solo puesto, categoría,
antigüedad y los números del período). Las carpetas médicas se informan como ausencias justificadas y no bajan la
evaluación. Cada llamada queda en la Auditoría de IA.

Los datos del período se recalculan en el servidor al guardar (no se toman del navegador) y quedan como foto en el
informe: si después se corrigen horas o fichadas, el informe guardado no cambia salvo que se edite el período.

## Llegadas tarde en el control horario

En `/timesheets/control-horario` se marcan para revisión las jornadas cuyo ingreso o egreso GPS difiere 15 minutos o
más del registro (por ejemplo, registró 07:00–15:00 y la fichada GPS dice 07:15–15:05). Cualquier jornada se puede
marcar como llegada tarde desde la columna de ajuste (botón del reloj, o "Marcar llegada tarde" en el diálogo de
ajuste). Si la fichada entra 15 minutos o más después del ingreso registrado, la fila lo sugiere con la etiqueta
"¿Llegada tarde? +N min". Quien revisa confirma a qué hora tenía que entrar y a qué hora llegó (se sugieren el ingreso
de la fichada o del ajuste y, en una jornada cortada, la vuelta de cada corte), agrega una observación si hace falta y
la marca. La jornada queda con la etiqueta "Llegada tarde · +N min"; tocándola se corrige o se quita ("No fue llegada
tarde"). Marcarla no cambia las horas del día: para eso está el ajuste.

En una **jornada cortada** (más de un registro o fichada en el día) cada registro y cada fichada se ven por separado.
Si registro y GPS tienen los mismos tramos también se compara el horario del corte ("Corte difiere"). El ajuste lleva
un ingreso y un egreso por tramo, y sus horas no cuentan el corte (columna `tramos`, `prisma/sql/20261217_ajuste_tramos`).

- La vista **Llegadas tarde** del filtro muestra las marcadas y las posibles sin marcar; el indicador cuenta las
  marcadas y cuántas quedan por revisar. El informe PDF/Excel las incluye.
- API: `PUT /api/control-horario/llegada-tarde` (`operatorId`, `fecha`, `horaEsperada`, `horaLlegada`, `observacion`)
  y `DELETE /api/control-horario/llegada-tarde?operatorId=&fecha=`. Pide `timesheets.control_horario` y queda en la
  auditoría (`LLEGADA_TARDE`). Tabla: `prisma/sql/20261214_llegada_tarde`.

## API

| Ruta | Uso |
|---|---|
| `GET /api/rrhh/desempeno/[operatorId]` | Historial (filtrado para la propia persona) |
| `POST /api/rrhh/desempeno/[operatorId]` | Alta (multipart: `datos` JSON y `archivo` opcional) |
| `POST /api/rrhh/desempeno/[operatorId]/datos` | Datos del período e informe anterior, sin guardar |
| `POST /api/rrhh/desempeno/[operatorId]/analizar` | Datos + análisis con IA, sin guardar |
| `PATCH`, `DELETE /api/rrhh/desempeno/registros/[id]` | Editar (con `parametros` recalcula los datos) o borrar |
| `GET /api/rrhh/desempeno/registros/[id]/archivo` | Escaneo (URL prefirmada, inline) |
| `POST /api/rrhh/desempeno/registros/[id]/conocimiento` | La persona confirma la lectura |

Todo queda en la auditoría (`RegistroDesempeno`). Tabla: `prisma/sql/20261214_desempeno`.
