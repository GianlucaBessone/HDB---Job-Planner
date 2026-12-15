# Informes operativos — análisis y diseño

Módulo `/informes-operativos` (sección **Indicadores**). Informes semanales y mensuales calculados desde los
registros que ya existen en el sistema, con historial, revisión, validación y exportación a PDF.

Código: `lib/informesOperativos/` (cálculo, tipos, servicio, IA), `app/api/informes-operativos/**`,
`components/informesOperativos/`, `app/informes-operativos/**`. Migración: `prisma/sql/20261215_informes_operativos/`.

---

## 1. Mapa de fuentes de datos

| Dato | Fuente (tabla / módulo) | Relación | Notas |
|---|---|---|---|
| Horas trabajadas | `TimeEntry` (Registro de horas) | `operatorId`, `projectId`, `proyectoTareaId` | `fecha` es texto `YYYY-MM-DD`. `isExtra` = extra; `isDevolucion` = devolución (no consume horas de obra). Los registros con `causaRegistro` son ausencias o causas (falta, licencia, permiso), no trabajo. |
| Obras | `Project` | `clientId` → `Client`, `responsableId` → `Operator` | `estado`: por_hacer, planificado, activo, finalizado, archivado. `tipo`: obra, servicio, contrato, interno (interno no cuenta como obra). `horasEstimadas`, `fechaInicio`, `fechaFin`. |
| Estado / salud de la obra | `lib/proyectos/salud.ts` | `ProjectLog` (último Bloqueante) | Se reutiliza `saludProyecto()`: atrasado, en riesgo, normal… |
| Fin previsto vs. real | `AuditLog` (acción `finalizar`) | `entityId` = proyecto | Al finalizar, `Project.fechaFin` se pisa con la fecha real; la prevista queda en `oldValue` de la auditoría. |
| Inicio real | Primer `TimeEntry` de la obra | `groupBy projectId → min(fecha)` | No hay campo de inicio real. |
| Tareas de obra | `ProyectoTarea` | `projectId`, `completadaPorId`, `TimeEntry.proyectoTareaId` | `horasEstimadas`, `completada`, `completadaEn`, `etiqueta` (tipo de trabajo). Base del rendimiento. |
| Personal asignado | `ProyectoAsignacion`, `Planning.blocks` (agenda) | `operatorId`, `projectId` | La agenda es JSON por día con `operatorIds`, `projectId`, `startTime`, `endTime`. |
| Órdenes de trabajo | `OrdenTrabajo`, `OtCiclo` (firma), `OtCicloOperador` (horas certificadas), `OtCicloMaterial` | `projectId` | OT ejecutada = cerrada o con un ciclo firmado en el período. Las horas certificadas son una fuente distinta del registro de horas: se muestran aparte, nunca se suman. |
| Órdenes de servicio | `OrdenServicio` (+ operadores, materiales con `costoUnitario`) | `projectId` | Marca de retrabajo usada como inconveniente. |
| Materiales de obra | `MaterialProyecto`, `MaterialUso` | `proyectoId` | `cantidadSolicitada`, `cantidadEntregada`, `unidad`, `precioVenta`. |
| Presupuesto de la obra | `PresupuestoServicio` + snapshot, `lib/presupuestosServicio/reporte.ts` | `projectId` | Se reutiliza `presupuestadoVsReal()` para horas, materiales y costos de las obras cerradas con presupuesto. |
| Inconvenientes | `ProjectLog` (categoría Bloqueante), `ClientDelay`, OT incompletas/parciales, OS de retrabajo | `projectId` | Base de la clasificación "con inconvenientes". |
| Ausencias y disponibilidad | `VacacionPeriodo`, `TimeEntry.causaRegistro`, `lib/proyectos/disponibilidad.ts` | `operatorId` | `calcularDisponibilidad()` cruza agenda, asignaciones, viajes y vacaciones. |
| Cumplimiento de tareas | `Tarea` + `TareaInvolucrado` (módulo Tareas) | `operatorId` | Tareas con vencimiento en el período. |
| Puntualidad | `LlegadaTarde` | `operatorId` | Solo informativo. |
| Personas | `Operator` | — | Personal operativo = `activo` con rol operador o supervisor. |

### Indicadores existentes revisados (no se duplican)

- **Tablero general** (`/dashboard`): foto actual de proyectos, órdenes y personas. No guarda períodos ni historial.
- **OKR / KPI** (`/okr-kpi`): objetivos y metas cargados a mano.
- **Desempeño RRHH** (`lib/rrhh/desempeno.ts`): evaluación individual con fines de RRHH (asistencia, puntualidad).
  El informe operativo no evalúa personas: muestra su actividad operativa.
- **Presupuestado vs. real** (`lib/presupuestosServicio/reporte.ts`): se reutiliza para las obras cerradas.

---

## 2. Indicadores que se calculan con los datos actuales

Producción (semana / mes y serie de 8 semanas o 6 meses): obras activas, con actividad, iniciadas, finalizadas,
que continúan; OT ejecutadas, OS emitidas, tareas de obra completadas; horas totales, en obras, extra, devolución,
sin obra; horas por tipo de proyecto; distribución por cliente y por obra; horas certificadas en OT.

Obras: cliente, código, estado, responsable, personal con horas, asignados, actividades (tareas, OT, OS, bitácora),
horas del período y acumuladas, horas estimadas y consumo, avance por tareas (actual y anterior), materiales usados,
demoras del cliente, bloqueantes y clasificación.

Personal: total disponible, activo, asignado, sin asignación, horas por persona y por obra, días trabajados,
vacaciones, licencias, faltas, llegadas tarde, horas disponibles y utilización.

Desempeño: horas, OT, OS, tareas completadas, obras, cumplimiento de tareas con vencimiento, rendimiento por tipo de
trabajo (etiqueta) y cobertura de la medición.

Obras cerradas (mensual): fechas, duración, horas estimadas vs. reales, materiales previstos vs. usados, costos
(solo con presupuesto), plazo previsto vs. real, responsable y personal.

Proyección: obras que continúan, tareas pendientes con sus horas, OT abiertas, agenda y asignaciones confirmadas,
obras a comenzar y a finalizar, horas requeridas estimadas, capacidad estimada, conflictos de asignación.

---

## 3. Indicadores que requieren datos nuevos (propuestas)

Ninguno de estos cambios se hizo: afectan a otros módulos y conviene decidirlos aparte.

| Falta | Impacto hoy | Propuesta |
|---|---|---|
| Historial de estados de la obra | El estado de un período pasado se aproxima con el estado actual (el informe lo avisa). | Tabla `ProyectoEstadoHistorial` (projectId, estado, desde, usuario) escrita al cambiar el estado; o leer `AuditLog` si se registra cada cambio. |
| Fecha de fin comprometida separada de la real | Al finalizar se pisa `fechaFin`; el plazo previsto se recupera de la auditoría, y no existe para obras viejas. | Campo `Project.fechaFinPrevista` que no se sobrescribe al finalizar. |
| Fecha de inicio real | Se toma el primer registro de horas. | Campo `Project.fechaInicioReal`, o mantener la regla actual y documentarla. |
| Horas del registro vinculadas a la OT | Las horas certificadas en OT y las del registro no se pueden cruzar. | `TimeEntry.ordenTrabajoId` opcional al registrar horas de una OT. |
| Tareas con horas estimadas y etiqueta | Sin estimación no hay rendimiento: el informe muestra "información insuficiente" y la cobertura. | Exigir horas estimadas y etiqueta al crear tareas de obra; catálogo de etiquetas (tipos de trabajo). |
| Registrar la tarea al cargar horas | Si más de la mitad de las horas de obra no tienen tarea, el rendimiento cubre poco (aviso automático). | Sugerir la tarea en el formulario de horas. |
| Costo de materiales de obra | `MaterialProyecto` solo tiene precio de venta: no hay desvío de costo sin presupuesto. | Campo `precioCosto` o tomarlo del catálogo de productos al solicitar. |
| Unidades en materiales de OT | `OtCicloMaterial` no tiene unidad (solo `cantidad` y `metros`): sus cantidades no se comparan con los materiales previstos de la obra. | Campo de unidad normalizado, tomado del producto de inventario. |
| Criterios configurables desde pantalla | Hoy son valores por defecto en código (`criteriosPorDefecto`) y quedan guardados en cada informe. | Tabla de configuración o entrada en `ConfiguracionSistema` editable por admin. |
| Jornada por persona | Se usa una jornada de 8 h para todos. | Tomar la jornada del legajo de RRHH si se carga. |

---

## 4. Fórmulas

Período semanal: lunes a domingo (semana ISO). Mensual: mes calendario. Período anterior: el inmediato anterior.

- **Horas totales** = Σ `TimeEntry.horasTrabajadas` del período sin `causaRegistro`. Incluye extras y devoluciones (se muestran aparte).
- **Horas en obras** = horas totales con `projectId` de un proyecto que no es interno.
- **Obra activa en el período**: creada antes del fin, no archivada y no finalizada antes del inicio.
- **Obra con actividad**: horas, OT ejecutada, OS, tarea completada, uso de material o entrada de bitácora en el período.
- **Obra iniciada**: su primer registro de horas cae en el período.
- **Obra finalizada**: estado finalizado y `fechaFin` dentro del período.
- **OT ejecutada**: cerrada en el período o con un ciclo firmado en el período (se cuenta una vez).
- **Avance de la obra** = horas estimadas de tareas completadas hasta el cierre ÷ horas estimadas de todas sus tareas. Sin tareas estimadas: sin dato.
- **Consumo de horas** = horas acumuladas ÷ horas estimadas de la obra (o suma de tareas si la obra no tiene).
- **Clasificación de la obra** (en orden): *finalizada* → *con inconvenientes* (salud atrasado o en riesgo, bloqueante, demora del cliente, OT incompleta o parcial, OS de retrabajo) → *próxima a finalizar* (fin previsto dentro de 14 días —30 en el mensual— o avance ≥ 85 %) → *sin actividad* → *normal*. Una obra sin actividad **no** se marca demorada por eso.
- **Horas disponibles** (persona) = (días hábiles − días de vacaciones − días de licencia) × jornada.
- **Utilización** = horas en obras ÷ horas disponibles.
- **Rendimiento** = horas estimadas de las tareas completadas en el período ÷ horas reales registradas en esas tareas.
  Por persona: a cada una se le acredita la parte de la estimación proporcional a sus horas en la tarea.
  Se informa solo con un mínimo de horas medidas (8 h semanal, 24 h mensual); si no, "información insuficiente".
  Se muestra por tipo de trabajo (etiqueta) y con su **cobertura** = horas medidas ÷ horas en obras.
  Colores: ≥ 95 % verde, ≥ 75 % amarillo, menor rojo.
- **Cumplimiento de tareas** = tareas completadas a tiempo ÷ tareas con vencimiento en el período (mínimo 3).
- **Participación en la producción** = horas ganadas de la persona ÷ horas ganadas totales.
- **Desvío de horas / materiales / costos** = (real − previsto) ÷ previsto. ≤ 10 % verde, ≤ 25 % amarillo, más rojo. Las cantidades se comparan solo dentro de la misma unidad.
- **Cumplimiento de plazo** = fin real − fin previsto (días), con fin previsto tomado de la auditoría al finalizar.
- **Horas requeridas (estimación)** = horas pendientes de tareas repartidas en los días hábiles hasta el fin previsto, dentro del horizonte (2 o 4 semanas).
- **Capacidad (estimación)** = días hábiles del horizonte sin vacaciones × jornada, por persona operativa.
- **Conflicto de asignación**: la misma persona en más de un lugar el mismo día por encima de la jornada, o asignada estando de vacaciones (de `calcularDisponibilidad`).

No hay ranking ni calificación automática: la tabla de desempeño se ordena por nombre y cada valor se acompaña de su base de medición.

---

## 5. Estructura de base de datos

Una tabla nueva, `InformeOperativo` (sin claves foráneas, sin cambios en tablas existentes):

- `tipo` + `periodoDesde` únicos; `periodoHasta`, `etiqueta`.
- `estado`: borrador → generado → validado.
- `datos` (JSON versionado): foto completa de lo calculado. `resumen` (JSON): KPI para historial y comparación.
- `observaciones`, `resumenEjecutivo`, `conclusiones`, `puntosAtencion`, `analisisIa`, `conclusionesConIa`.
- Responsables (`creadoPor*`, `generadoPor*`, `validadoPor*`) con id y nombre, y sus fechas.
- `hashIntegridad`: SHA-256 de datos y textos al validar. Un trigger impide modificar o borrar un informe validado.

Datos originales (registros del sistema), datos consolidados (`datos` y `resumen` del informe) y conclusiones (textos)
quedan separados. El informe mensual se calcula desde los registros originales; de las semanas del mes solo toma, como
referencia, el estado y las conclusiones de los informes semanales guardados.

Permisos (`lib/permisos.ts`): `informes_operativos.ver`, `.gestionar`, `.validar`. Vista en `lib/viewAccess.ts`.

---

## 6. Interfaz

- **Historial** (`/informes-operativos`): pestañas Semanales / Mensuales / Comparar períodos. Selector de período
  (anterior, siguiente, calendario). Tabla del historial con estado, KPI y variación. "Vista previa" calcula sin
  guardar; "Generar informe" crea el borrador.
- **Informe** (`/informes-operativos/[id]`): pestañas Resumen, Producción, Obras, Personal, Desempeño, Obras cerradas
  (mensual), Proyección y Conclusiones. Acciones según estado y permiso: Recalcular, Generar, Volver a borrador,
  Validar, Borrar, Exportar PDF.
- KPI con variación contra el período anterior y fuente del dato; gráficos de evolución con navegación al período;
  drill-down de horas (por persona, por obra, por OT); detalle individual con historial de 12 períodos; filtros de
  obras por clasificación, cliente y búsqueda; previsto vs. real en obras cerradas.
- Rótulos que separan **datos del sistema**, **consolidado**, **estimación**, **alertas** y **conclusiones**.
- Colores: verde favorable, amarillo atención, rojo desvío o crítico, gris sin información.
- PDF: documento A4 para impresión (`window.print()`), con resumen, secciones, conclusiones, avisos de calidad de
  datos y criterios usados.

### Asistencia con IA

"Redactar con IA" (prompt `INFORME_OPERATIVO`, `lib/ai/prompts.ts`) recibe solo los datos del informe, con las
personas codificadas (sin nombres). Devuelve resumen ejecutivo, cambios relevantes, obras con desvío, asignación de
personal, desempeño, puntos de atención e información insuficiente. La propuesta se carga en los campos para
revisarla y editarla; no se guarda sola y no se puede usar en un informe validado.

---

## 7. Plan por etapas

1. **Hecho** — Tabla, permisos, cálculo semanal y mensual desde los registros, historial, vista previa, flujo
   borrador → generado → validado con sello, conclusiones editables, IA, comparación de períodos y PDF.
2. **Validar con datos reales** — Generar informes de las últimas semanas, revisar con gerencia la clasificación de
   obras y los avisos de calidad de datos; ajustar criterios por defecto.
3. **Mejorar la calidad de los datos** — Tareas con estimación y etiqueta, tarea al registrar horas, fecha de fin
   prevista separada (ver punto 3).
4. **Configuración** — Criterios editables por admin; jornada por persona.
5. **Automatización opcional** — Crear el borrador de la semana anterior cada lunes (tarea programada) y avisar al
   responsable para revisarlo.
