# Rediseño de Datos, BI, Objetivos e Indicadores — Etapa 2: propuesta

Base: el diagnóstico de [01-AUDITORIA.md](01-AUDITORIA.md). Los códigos entre corchetes (S1, D3, F8…) remiten a sus
hallazgos. Lo ya implementado se indica al final de cada sección ("Implementado (fase N)"), con lo que cambió
respecto del boceto. Hechas: fases 0 a 12, con todas sus migraciones aplicadas en producción (las dos destructivas de
la fase 12, el 22/12/2026, después de publicar el código; ver §12).

---

## 0. Principios

1. **Una tabla antes que diez tarjetas.** Toda lista que pueda pasar de 20 elementos (datasets, KPI, OKR, planes,
   ejecuciones, registros) es una tabla compacta con filtros, orden y agrupación. Las tarjetas quedan para los
   indicadores de cabecera de un tablero.
2. **Un solo lenguaje visual.** Todas las pantallas usan `components/ui`, tokens semánticos y el mismo tema de
   gráficos. Nada de color de marca por pestaña; el color solo comunica estado (cumple, en riesgo, no cumple, error).
3. **Lo que se muestra, funciona.** Una programación se ejecuta, un KPI automático se actualiza solo, una alerta
   llega. Si algo depende de una configuración externa (cron, correo), la pantalla lo dice.
4. **Trazabilidad sin borrar historia.** Las mediciones no se pisan: se reemplazan con registro. OKR y KPI se dan de
   baja lógica. Toda operación crítica deja auditoría con usuario y motivo.
5. **El servidor decide.** Permisos, validaciones y cálculos (cumplimiento, período, próxima ejecución) viven en
   `lib/` y se usan desde la API; la pantalla solo los muestra.

---

## 1. Sistema de diseño y componentes compartidos (fase 1)

Se agregan a `components/ui` (y se documentan en `docs/DESIGN_SYSTEM.md`). Todos con tokens; ninguno con colores
sueltos.

| Componente | Para qué | Base |
|---|---|---|
| `DataTable` | Tablas de todo el módulo: orden por columna, columnas visibles (reusa `ColumnPicker`), agrupación con filas plegables, selección (reusa `BarraSeleccion`), encabezado fijo, estados de carga, vacío y error, exportar CSV. Filas de 36 px (regla 2.13) | `@tanstack/react-table` (ver §18) |
| `FilterBar` + `FilterSelect` | Fila de filtros con búsqueda, selectores múltiples con contador, chips de filtros activos y "Limpiar filtros". Persiste en `useViewState` | Propio, sobre `SearchableCombobox` |
| `EstadoCumplimiento` | Punto + texto: Cumple / En riesgo / No cumple / Sin datos / Pendiente. Un único mapeo estado → tono | `Badge` |
| `Sparkline` | Tendencia de 6–12 valores en 64×20 px, con línea de objetivo. SVG puro (hoy cada fila monta una instancia de ECharts) | Propio, ~60 líneas |
| `BarraAvance` | Barra de 4 px con % y tono por estado | Propio |
| `IndicadorCabecera` | Indicador de tablero: rótulo, valor, variación contra el período anterior, sparkline opcional. 64 px de alto | Extiende `Stat` |
| `PanelGrafico` + `lib/graficos/tema.ts` | Panel con título de 13 px, ayuda en `Tooltip`, menú (exportar, ver detalle) y alturas fijas (S 180, M 240, L 320 px). Tema de ECharts registrado una vez, con claro y oscuro desde los tokens | `Panel` + ECharts |
| `ConfirmarEliminacion` | Confirmación destructiva que nombra el elemento, lista lo que se afecta, pide motivo y, si hay datos históricos, que se escriba el código | `ConfirmDialogBase` |
| `EditorProgramacion` + `describirProgramacion()` | Ver §5 | Propio |
| `EditorSQL` | Ver §6 | CodeMirror 6 |
| `SelectorFuenteDatos` | Dataset → columna (con tipo) → agregación compatible → vista previa del valor. Se usa en KPI automáticos y objetivos de calidad (§10) | Propio |

Las pantallas de este módulo dejan de tener modales propios: todo formulario usa `Dialog` (o `Drawer` para
detalles), toda eliminación `ConfirmarEliminacion`, todo aviso `showToast` y todo error de API se muestra.

---

## 2. Seguridad del motor de datasets (fase 0)

Correcciones previas al rediseño. Tocan datos sensibles: requieren aprobación explícita.

| Hallazgo | Cambio |
|---|---|
| S1, S3 | Toda consulta de dataset (probar, vista previa, ejecutar, EXPLAIN) corre dentro de `prisma.$transaction` con `SET TRANSACTION READ ONLY`, `SET LOCAL statement_timeout` y `SET LOCAL lock_timeout`. El tiempo límite queda atado a esa transacción y no contamina el pool. Ninguna escritura es posible aunque la validación falle |
| S1 | Lista central de **columnas y tablas protegidas** en `lib/datos/protegidos.ts` (`Operator.pin`, `ClientResponsable.passwordHash`, `TicketAgenteToken.tokenHash`, tokens de QR, impresión y enlaces públicos, `SystemSetting.companyQrToken`, tablas de IA con conversaciones, `IdempotencyKey`, `_prisma_migrations`…). La consulta se analiza con `node-sql-parser`: si referencia una columna o tabla protegida (incluido `SELECT *` o `t.*` sobre una tabla con columnas protegidas), se rechaza con un mensaje claro. Si la consulta no se puede analizar, se rechaza ("esta sintaxis no se puede validar"), para que la lista no se pueda esquivar. Funciones con efectos (`pg_sleep`, `set_config`, `pg_advisory_*`, `nextval`, `lo_*`, `dblink*`, `pg_terminate_backend`…) se rechazan por nombre |
| S1 (refuerzo, opcional) | Rol de Postgres `sgi_datasets` de solo lectura, con `REVOKE SELECT` sobre las columnas protegidas, y una segunda conexión de Prisma para datasets. Es la barrera definitiva, pero necesita que una persona cree el rol en Neon y cargue una variable de entorno: queda como decisión |
| S2 | El diccionario no guarda valor de ejemplo de columnas protegidas ni de tipo texto largo; la migración limpia los que ya están guardados. Las columnas protegidas aparecen marcadas "Protegida: no disponible en datasets" |
| S4 | `/api/dashboard/raw` pasa a `select` explícito de los campos que el tablero usa (nombre, rol, activo, etiquetas, posición). En la fase 11 se reemplaza por un endpoint agregado |
| R1, R2 | `ultimoResultado` deja de salir en listados, en KPI y en la auditoría (la auditoría guarda solo los campos de definición) |
| D4–D6 | Variables del sistema y próxima ejecución calculadas en la zona horaria del dataset (`date-fns-tz`, ya instalado). Se corrige el error de "Semanal" |

---

## 3. Diccionario de datos (fase 2)

Se conserva la pantalla (lista de tablas a la izquierda, detalle a la derecha). Se agrega:

```
 Diccionario de datos                                              [Sincronizar]
┌──────────────────────┬─────────────────────────────────────────────────────────────────┐
│ 🔍 Buscar tabla o    │ Project                         1.284 filas · sincronizado 17/12 │
│    campo…            │ Proyectos de obra y servicio (descripción editable)              │
│                      │ ───────────────────────────────────────────────────────────────  │
│ Project        1.284 │ 🔍 Filtrar campos…   Tipo ▾   ☐ Solo claves      3 seleccionados │
│ ProjectLog    14.020 │ ┌───┬────┬──────────────────┬──────────┬───────────────────────┐ │
│ HdbClient        212 │ │ ☑ │ PK │ id               │ texto    │                       │ │
│ …                    │ │ ☑ │    │ nombre           │ texto    │ Nombre del proyecto   │ │
│                      │ │ ☐ │ FK │ clientId         │ texto    │ → HdbClient.id        │ │
│                      │ │ ☑ │    │ horasEstimadas   │ entero   │                       │ │
│                      │ └───┴────┴──────────────────┴──────────┴───────────────────────┘ │
│                      │ Referenciada por: TimeEntry.projectId · OrdenServicio.projectId… │
│                      │ ┌─ SQL ───────────────────────────────── [Copiar] [Abrir en editor]┐│
│                      │ │ SELECT                                                       ││
│                      │ │     "id",                                                    ││
│                      │ │     "nombre",                                                ││
│                      │ │     "horasEstimadas"                                         ││
│                      │ │ FROM "Project";                                              ││
│                      │ └──────────────────────────────────────────────────────────────┘│
└──────────────────────┴─────────────────────────────────────────────────────────────────┘
```

- **Selección de campos y SQL.** Casillas por fila, "seleccionar todos" en el encabezado, contador. El SQL sale con
  la convención real de esta base: Prisma crea tablas y columnas en camelCase, así que **los identificadores van
  siempre entre comillas dobles** (`"Project"`, `"horasEstimadas"`); el ejemplo del pedido (`FROM produccion`) no
  funcionaría en PostgreSQL con estos nombres. El orden de las columnas sigue el de la tabla. Copiar al
  portapapeles con toast "SQL copiado". Las columnas protegidas no se pueden seleccionar.
- **Abrir en editor.** Crea un borrador de dataset con esa tabla y esos campos (va al editor del §6, sin guardar).
- **Filtro de campos** por nombre o descripción y por tipo; búsqueda de la izquierda también por nombre de campo
  ("¿qué tabla tiene `fechaVencimiento`?").
- **Relaciones navegables.** La FK muestra `→ Tabla.campo` como enlace; debajo, "Referenciada por" (consulta
  inversa sobre `DiccionarioCampo`, sin cambios de base).
- **Tipos legibles.** `int4` → "entero", `timestamp` → "fecha y hora", `jsonb` → "JSON", con el tipo SQL en un
  tooltip.
- Se corrige "Invalid Date" [F11]. Se descarta agregar más (perfilado de datos, diagramas): el editor ya muestra
  datos reales al probar.

**Implementado (fase 2).** Diferencias con el boceto:

- "Solo claves" quedó como filtro **Clave** (primaria, foránea, sin clave), igual que el de **Tipo**: mismo
  componente, con cantidades.
- "Abrir en editor" se llama **Crear dataset** (solo con `datasets.gestionar`) y abre el formulario actual de
  Datasets completado con un borrador en `sessionStorage` (`lib/datos/borradorDataset.ts`); no guarda nada hasta
  confirmar. En la fase 4a apunta al editor en página.
- La búsqueda de la izquierda ordena primero por nombre de tabla (exacto, empieza, contiene), después descripción y
  al final las tablas que solo tienen un campo que coincide, con esos campos debajo del nombre. Al abrir una tabla
  encontrada por un campo, el campo queda filtrado.
- La columna **Ejemplo** está oculta por defecto ("Columnas" la muestra). El CSV exporta los campos visibles.
- Solo `diccionario.editar` ve Sincronizar, Ocultar y la edición de descripciones; `diccionario.ver` consulta y copia.
- Backend: `PUT /api/diccionario-datos/[id]` valida con Zod y solo toca campos de esa tabla (antes aceptaba ids de
  cualquier tabla); la sincronización ya no vuelve a mostrar una tabla ocultada a mano; `GET` devuelve
  `referenciaTablaId` por campo y `referenciadaPor`.
- `useViewState` devuelve un setter estable entre renders (antes cambiaba en cada render y un efecto que lo usara
  como dependencia se repetía sin fin).

---

## 4. Datasets: listado, categorías, historial y alertas (fase 3)

### 4.1 Listado

```
 Motor de datasets                                          [Ejecuciones]  [+ Nuevo dataset]
 48 datasets · 3 con error · 12 programados · próxima ejecución hoy 14:00
 🔍 Buscar…  Categoría ▾  Estado ▾  Programación ▾  Responsable ▾  ☐ Solo los que sigo   Agrupar: Categoría ▾
┌───┬────────┬──────────────────────────────┬────────────────────┬─────────────────┬───────┬──────┬─────┬────┐
│   │ Código │ Nombre                       │ Programación       │ Última ejecución│ Durac.│ Filas│ Usos│    │
├───┴────────┴──────────────────────────────┴────────────────────┴─────────────────┴───────┴──────┴─────┴────┤
│ ▾ Producción (8)                                                                                           │
│ ●  DS-012  Producción diaria por sector    Lun, mié y vie 06:00  ✓ hace 2 h        1,2 s    842   3 KPI  ⏵ ⋯ │
│ ●  DS-019  Horas por obra del mes          Lun a vie 23:00       ✗ hace 40 min      —        —    1 KPI  ⏵ ⋯ │
│ ▾ Facturación (5)                                                                                          │
│ ○  DS-031  Facturación mensual             Manual                 sin ejecutar       —        —    —      ⏵ ⋯ │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- `DataTable` con agrupación opcional por categoría, orden por cualquier columna (nombre, última ejecución, estado,
  próxima ejecución, duración), filtros persistentes. Fila: ejecutar (⏵), y menú con Historial, Editar, Duplicar,
  Seguir / Dejar de seguir, Desactivar, Eliminar. Clic en la fila abre el historial.
- Una línea de resumen reemplaza las 4 tarjetas de métricas.
- **Categorías configurables**: tabla nueva `DatasetCategoria` (nombre, orden, activa), con alta, edición y orden
  desde la propia pantalla (botón "Categorías", con `datasets.gestionar`). Se siembran Operativos, Producción,
  Mantenimiento, Facturación, Administración, Recursos Humanos, Calidad y Otros. Un dataset sin categoría cae en
  "Sin categoría". Se eligió tabla propia en lugar de `ConfigOption` porque necesita relación con integridad y
  orden propio.
- Eliminar: si tiene ejecuciones o consumidores, baja lógica (`eliminadoEn`); el historial no se borra nunca [F9].

### 4.2 Historial de ejecuciones

- **Por dataset**: `Drawer` lateral con tabla (fecha y hora, origen, iniciado por, estado, duración, filas) y
  filtro por estado, paginada. Clic en una ejecución abre su detalle: SQL ejecutado con las variables ya resueltas,
  valores de las variables, mensaje de error en lenguaje llano y, plegado, el detalle técnico (código SQLSTATE,
  posición en la consulta marcada en el SQL, sugerencia de Postgres).
- **Global** (botón "Ejecuciones"): todas las ejecuciones de todos los datasets, con filtros por estado, origen,
  categoría y rango de fechas. Es la vista del responsable de BI para "¿qué falló esta noche?".
- Origen: `manual` (botón), `programada` (cron), `kpi` (actualización de un KPI automático), `prueba` (no se
  registra: la vista previa y "Probar" no ensucian el historial).
- Estados: `en_curso` → `exitosa` | `error` | `timeout` | `interrumpida`. La fila se crea **al empezar** y se
  completa al terminar; una ejecución que queda `en_curso` más del doble de su tiempo límite la marca
  `interrumpida` el siguiente cron. Toda falla queda registrada, también las previas a ejecutar (sin SQL, SQL
  inválido, definición visual que no compila) [F3, F4].

### 4.3 Suscripciones y alertas

- **Seguir un dataset**: cualquiera con `datasets.usar` se suscribe a sí mismo (menú de fila o "Solo los que sigo").
  Con `datasets.gestionar` se pueden agregar otras personas a un dataset o a una categoría entera.
- **Cuándo se avisa**: al **pasar** de bien a mal (primera falla) y, si la suscripción lo pide, al recuperarse. Si
  sigue fallando, no se repite el aviso; un dataset que lleva 24 h fallando genera un único recordatorio diario. Se
  agrupa por corrida del cron: si fallan 5 datasets a la vez, cada suscriptor recibe un solo aviso con los 5.
  Control con `Dataset.fallasConsecutivas` y `Dataset.alertaEnviadaEn`.
- **Canales**: aviso interno (`Activity`, ya existe, con enlace al detalle de la ejecución) y push (OneSignal, ya
  existe). **Correo**: no hay infraestructura; se deja la interfaz de canal lista y se habilita cuando se decida
  proveedor y origen de las direcciones (ver §20). La pantalla no ofrece "correo" hasta que funcione.
- El responsable del dataset queda suscripto por defecto.

**Implementado (fase 3).** Migración `prisma/sql/20261221_bi_datasets_v2` (aditiva). Diferencias con el boceto:

- **Ejecuciones** es una pestaña del encabezado, no un botón. "Solo los que sigo" quedó como filtro **Seguimiento**
  y "Agrupar" como un interruptor "Agrupar por categoría" (la única agrupación que pidió alguien).
- Clic en la fila abre un panel lateral con dos pestañas: **Ejecuciones** (Todas / Exitosas / Con error, 50 por
  página) y **Avisos de falla** (seguir o dejar de seguir; con `datasets.gestionar`, quién más recibe los avisos y
  agregar personas). El detalle de una ejecución abre dentro del mismo panel.
- Detalle: mensaje en lenguaje llano con sugerencia (columna o tabla inexistente, sintaxis, tipos, división por
  cero, tiempo agotado, columna protegida…), variables usadas, SQL ejecutado con "Copiar" y, plegado, el detalle
  técnico (código, mensaje de PostgreSQL, límites del dataset). **No se marca la posición del error en el SQL**:
  Prisma no la expone en los errores de consultas crudas.
- Origen `grafico` además de `manual`, `programada` y `kpi`: los gráficos que ejecutan un dataset también quedan en
  el historial. La vista previa y "Probar" no se registran.
- Una ejecución en curso hace más del doble de su tiempo límite + 60 s (como mucho 11 min) pasa a `Interrumpida` en el
  siguiente cron. El cron **reclama** cada dataset de forma atómica antes de ejecutarlo: dos llamadas superpuestas
  no lo ejecutan dos veces.
- Avisos: primera falla, un recordatorio cada 24 h mientras siga fallando, y recuperación si la suscripción lo pide.
  Una corrida del cron manda un único aviso por persona con todo lo que falló. Quien ejecutó a mano no recibe el
  aviso de su propia ejecución (ya vio el error). Solo reciben quienes siguen activos y con acceso a datasets.
  "Mis avisos" (encabezado) muestra y edita las suscripciones propias, a datasets y a categorías. Sin correo (§20).
- Eliminar es **siempre** baja lógica, con motivo en la auditoría y, si tiene historial, escribiendo el código. Si
  un KPI o gráfico usa el dataset, no se puede eliminar: se listan los usos y se ofrece desactivarlo.
- Se suma a los componentes compartidos `MenuAcciones` (menú "⋯" de fila) y la columna fija a la derecha de
  `DataTable` (`fija: 'fin'`), para que las acciones no queden fuera de la vista en 1280 px.
- El editor del dataset solo suma el campo **Categoría**; su rediseño es la fase 4a.

---

## 5. Programación de ejecuciones (fase 4a)

### 5.1 Modelo

Una programación por dataset, guardada como JSON validado con Zod en `Dataset.programacion`, más
`programacionActiva`. Las columnas viejas (`frecuencia`, `horaEjecucion`, `cronExpresion`) se migran y se retiran en
la limpieza.

```ts
type Dia = 'lun' | 'mar' | 'mie' | 'jue' | 'vie' | 'sab' | 'dom';
type Hora = `${number}:${number}`;                       // "06:00", local de la zona

type Programacion = {
  zonaHoraria: string;            // IANA; por defecto America/Argentina/Buenos_Aires
  inicio: string;                 // AAAA-MM-DD (local)
  fin?: string;                   // AAAA-MM-DD, opcional
} & (
  | { tipo: 'una_vez'; fechaHora: string }                                   // "2026-12-20T08:00"
  | { tipo: 'cada_horas'; cadaHoras: number; desde: Hora; hasta?: Hora; dias: Dia[] }
  | { tipo: 'diaria'; horas: Hora[]; soloHabiles: boolean }                  // todos los días o lun–vie
  | { tipo: 'semanal'; dias: Dia[]; horas: Hora[] }                          // uno o varios días
  | { tipo: 'mensual'; regla: { modo: 'dia'; dia: number | 'ultimo' }
                           | { modo: 'ordinal'; ordinal: 1 | 2 | 3 | 4 | 'ultimo'; dia: Dia | 'habil' };
      horas: Hora[] }
);
```

Cubre los ejemplos del pedido: producción = `semanal`, `[lun, mie, vie]`, `["06:00"]`; facturación = `diaria`,
`soloHabiles: true`, `["23:00"]`. También "el primer lunes", "el último día hábil", "el día 5", "cada 3 horas de
07:00 a 19:00 de lunes a viernes" y "una sola vez el 20/12 a las 08:00". "Día hábil" es lunes a viernes; los
feriados quedan fuera de alcance (se puede agregar un calendario después).

### 5.2 Motor

- `lib/datos/programacion.ts`: `proximaEjecucion(prog, desde: Date): Date | null` y
  `describirProgramacion(prog): string`. Cálculo en la zona de la programación con `date-fns-tz`, devolviendo un
  instante UTC. Sin dependencias nuevas (se evaluaron `rrule` —sin publicaciones desde 2023 y descripción solo en
  inglés— y `cron-parser` —cron no expresa "una vez", inicio, fin ni "cada N horas desde las 07:00"—).
- Pruebas unitarias con `node --test` (Node 22, `--experimental-strip-types`): cambios de mes, 29/2, "último",
  "ordinal", días sin coincidencia, fin de vigencia, zonas con y sin horario de verano.
- Descripción legible siempre visible bajo el editor y en el listado: "Lunes, miércoles y viernes a las 06:00 (hora
  de Argentina). Desde el 01/01/2027, sin fecha de fin. Próximas: lun 21/12 06:00, mié 23/12 06:00, vie 25/12 06:00".

### 5.3 Disparador y ejecución (lo que hace que funcione de verdad)

`/api/cron/datasets` se reescribe:

1. Autenticación por encabezado `Authorization: Bearer CRON_SECRET` (se mantiene `?token=` por compatibilidad), para
   que el secreto no quede en los registros de URL.
2. Marca como `interrumpida` lo que quedó `en_curso`.
3. **Toma** los vencidos con una sola sentencia atómica (`UPDATE … SET "ejecucionTomadaEn" = now() WHERE
   "proximaEjecucion" <= now() AND (tomado IS NULL OR vencido) … RETURNING id`): dos llamadas simultáneas no ejecutan
   lo mismo.
4. Antes de ejecutar, calcula y guarda la **próxima** ejecución (una falla o un corte no provocan re-ejecuciones).
   `una_vez` se desactiva sola.
5. Ejecuta con paralelismo limitado (2) y un presupuesto de tiempo por llamada (`maxDuration` de la ruta menos un
   margen); lo que no entra queda para el próximo tick.
6. Después de cada ejecución exitosa, actualiza los KPI automáticos que dependen de ese dataset (§10).
7. Al final, envía las alertas agrupadas (§4.3).

**Disparador**: un trabajo de cron-job.org (el servicio que el proyecto ya usa para recordatorios) que llame cada 5
minutos. La interfaz advierte que la ejecución puede demorar hasta 5 minutos respecto de la hora programada. Crear
ese trabajo es una acción externa: se hace con aprobación (§20). Si el último llamado del cron tiene más de 15
minutos, el listado de datasets muestra un aviso: "Las programaciones no se están ejecutando: el disparador
automático no responde".

### 5.4 Editor de programación

```
 Programación                                                     [● Activa]
 Repetir:  ( ) Una vez  ( ) Cada N horas  ( ) Diaria  (•) Semanal  ( ) Mensual
 Días:     [Lun] [Mar] [Mié] [Jue] [Vie] [Sáb] [Dom]        (atajo: Lun a vie)
 Horario:  [06:00] [+ otra hora]
 Vigencia: desde [01/01/2027]  hasta [          ] (opcional)    Zona: Argentina (GMT-3) ▾
 ────────────────────────────────────────────────────────────────────────────────────
 Lunes, miércoles y viernes a las 06:00 (hora de Argentina).
 Próximas: lun 21/12 06:00 · mié 23/12 06:00 · vie 25/12 06:00
```

Las próximas fechas las calcula el servidor (`POST /api/datasets/programacion/previsualizar`): lo que se ve es lo que
va a pasar.

**Implementado (fase 4a).** Migración `prisma/sql/20261221_bi_programacion` (aditiva). Diferencias con el boceto:

- La zona horaria no va en el JSON: sigue siendo `Dataset.zonaHoraria` (la misma que usan las variables de fecha).
  `inicio` es opcional (sin él, rige desde ahora). `una_vez` guarda `fecha` y `hora` por separado.
- Las próximas fechas del editor las calcula el navegador con el **mismo** motor puro (`lib/datos/programacion.ts`)
  que usa el servidor, sin un endpoint aparte. Al guardar, el servidor recalcula la próxima ejecución y rechaza una
  programación activa que ya no tiene fechas futuras.
- La toma atómica no usa una columna `ejecucionTomadaEn`: el cron reclama cada dataset con
  `UPDATE … WHERE "proximaEjecucion" = <valor leído>` y en la misma sentencia escribe la siguiente. Probado con dos
  llamadas simultáneas: ninguna ejecución doble. `una_vez` queda pausada al ejecutarse.
- El cron responde enseguida y ejecuta después de responder (`after()` de Next), para que el tiempo límite del
  servicio que lo llama no lo corte; `?esperar=1` espera el resultado. Presupuesto de 240 s, 2 en paralelo; lo que
  no entra queda para el próximo llamado. Un dataset atrasado se ejecuta **una vez**, no se recuperan las corridas
  perdidas.
- El paso 6 (actualizar los KPI automáticos) queda para la fase 8.
- Disparador: en Datasets, quien tiene `datasets.gestionar` usa **Configurar disparador**, que crea o actualiza por
  API el trabajo de cron-job.org (con el secreto en un encabezado) y queda en la auditoría. Necesita
  `CRON_SECRET` y `CRONJOB_ORG_API_KEY` en el servidor de producción; en las vistas previas y en local no se ofrece.
  La tabla `CronLatido` guarda el último llamado y su resultado; el aviso aparece si hay una ejecución
  vencida hace más de 150 minutos (o si nunca llamó). **Desde el 30/12/2026 llama solo a las horas en que hay algo
  programado** (al minuto 2, todos los días; sin nada programado, una vez por día), no cada 5 minutos: cada 5
  mantenía la base encendida todo el día y agotó el cupo mensual de Neon. El horario del trabajo se actualiza solo al
  guardar o eliminar un dataset y después de cada llamado (`lib/datos/horarioDisparador.ts`, `sincronizarDisparador`).
  Una hora con minutos (09:30) se toma en el llamado de la hora siguiente. Si un llamado falla, lo pendiente se
  ejecuta en el siguiente, que puede ser al otro día.
- Las columnas viejas (`frecuencia`, `horaEjecucion`, `cronExpresion`) ya no se escriben; se retiran en la limpieza.

---

## 6. Editor de consultas (fases 4a–4c)

### 6.1 Concepto

Se toma de cada referencia lo que mejor resuelve:

| Referencia | Qué se toma |
|---|---|
| Power Query | La consulta como **pasos ordenados** y legibles, cada uno editable |
| Editor de cuaderno de Metabase | Pasos fijos de arriba hacia abajo: datos → uniones → columnas → filtros → resumir → ordenar. Es el patrón más simple que se conoce para no programadores |
| Qlik (modelo asociativo) | Las relaciones salen del modelo de datos: el editor **sugiere** las uniones a partir de las claves foráneas del diccionario |
| Constructores SQL | SQL generado siempre visible y modo SQL equivalente |

Se descarta un lienzo libre de nodos (estilo ETL): para consultas de lectura agrega trabajo de posicionamiento sin
agregar poder, y complica el uso en pantallas chicas.

### 6.2 Pantalla

El editor deja de ser un modal y pasa a ser una página: `/datasets/nuevo` y `/datasets/[id]` (enlace directo,
botón Volver, aviso de cambios sin guardar).

```
 Datasets / DS-012 Producción diaria por sector      [Visual | SQL]   ✓ Válida · 1 advertencia   [Probar ⌃↵] [Guardar]
┌─ Datos ─────────────┬─ Consulta ─────────────────────────────────────────┬─ Propiedades ──────────────┐
│ 🔍 Tabla o campo…    │ 1 Datos       Project  p                           │ Unión: HdbClient           │
│                     │   + Unir   ↳ HdbClient c   todas de p · p.clientId │ ( ) Solo coincidencias     │
│ En la consulta      │                         = c.id               [✎][✕]│ (•) Todas las de Project   │
│ ▸ Project (p)       │   Sugeridas: TimeEntry (projectId) · Planning…     │ Condición                  │
│ ▸ HdbClient (c)     │ 2 Columnas    c.nombre "cliente" · p.nombre ·      │ p.clientId = c.id   [+ y]  │
│                     │               Mes(p.fechaInicio) · + Calculada     │                            │
│ Relacionadas        │ 3 Filtros     p.estado ≠ 'finalizado'  Y           │ ⚠ Asistente                │
│ ＋ TimeEntry         │               p.fechaInicio ≥ {{INICIO_ANIO}} [+]  │ TimeEntry tiene ~250.000   │
│ ＋ OrdenServicio     │ 4 Resumir     Suma de horasConsumidas  por cliente │ filas: sumala filtrando    │
│                     │ 5 Ordenar     Suma ↓   · Límite 50                 │ por período.               │
│ Todas las tablas    │ ────────────────────────────────────────────────── │                            │
│ ▸ Almacen           │ [Resultado: 12 filas · 84 ms] [SQL generado] [Perfil]                          │
│ ▸ …                 │ cliente          horas_consumidas                  │                            │
│ Variables           │ Acme SA                    1.204                   │                            │
│ {{INICIO_MES}} …    │ …                                                  │                            │
└─────────────────────┴────────────────────────────────────────────────────┴────────────────────────────┘
```

- **Izquierda — Datos**: búsqueda de tablas y campos (del diccionario, sin tablas ocultas ni columnas protegidas),
  tablas en uso, **relacionadas** (FK en ambos sentidos con las tablas ya usadas: un clic las une con la condición
  completa) y variables insertables.
- **Centro — Consulta**: los pasos como filas compactas, no tarjetas. Columnas reordenables. Debajo, resultado de
  la prueba (10–100 filas), SQL generado (solo lectura, copiar) y perfil de columnas (ya existe en el editor actual).
- **Derecha — Propiedades** del elemento seleccionado (unión, columna, filtro, medida) y el asistente con
  advertencias. Sin selección: categoría, descripción, responsable, límites y programación.
- En pantallas de menos de 1.280 px los paneles laterales se pliegan; en móvil el editor es de solo lectura (se puede
  ver y probar, no construir).

### 6.3 Capacidades (`definicionVisual` versión 2)

| Paso | Qué permite | SQL |
|---|---|---|
| Datos y uniones | Tabla principal con alias; uniones "solo coincidencias" o "todas de A"; condiciones múltiples; la misma tabla dos veces (alias distintos) | `FROM … [LEFT] JOIN … ON … AND …` |
| Columnas | Columnas con alias; **calculadas** con un editor de expresión acotado: aritmética, `COALESCE`, `ROUND`, `CASE` simple ("si… entonces… si no"), partes de fecha (año, mes, día) | Expresión validada por el analizador |
| Filtros | Grupos anidados Y/O, operadores según el tipo (texto, número, fecha, booleano, lista), valores con selector de valores distintos (máx. 100), variables `{{…}}` | `WHERE` |
| Resumir | Medidas (suma, promedio, conteo, conteo distinto, mín., máx.) por dimensiones, con agrupación de fechas (día, semana, mes, año) | `GROUP BY`, `date_trunc` |
| Filtrar resumen | Condiciones sobre medidas | `HAVING` |
| Ordenar y límite | Por columna o medida | `ORDER BY`, `LIMIT` |

Las definiciones v1 existentes se convierten a v2 al leerlas (función pura con pruebas que comparan el SQL que
genera cada una antes y después). El compilador pasa a `lib/datos/compilador.ts`, sin Prisma, usable en cliente y
servidor [R6].

### 6.4 Modo SQL y sincronización

- **Visual → SQL**: el SQL siempre se deriva de la definición visual y se muestra. "Editar como SQL" pasa a modo SQL
  con ese texto.
- **SQL → Visual**: al volver a Visual se analiza el SQL (`node-sql-parser`). Si cabe en lo que el editor representa
  (un `SELECT` con uniones por igualdad, filtros, agrupación, `HAVING`, orden y límite), se reconstruyen los pasos.
  Si no, se explica qué lo impide —"Usa `WITH` (CTE) y una función de ventana: no se puede editar en modo visual.
  Sigue funcionando en modo SQL"— y se queda en SQL. Mientras se edita SQL, un indicador dice si la consulta sigue
  siendo representable.
- Fuente de verdad: en modo SQL, el texto; en modo visual, la definición.

### 6.5 Asistencia (sin IA)

- **Autocompletado** de tablas, columnas (con comillas), variables y palabras clave en el editor SQL, desde el
  diccionario (CodeMirror con dialecto PostgreSQL).
- **Validación en línea**: `POST /api/datasets/validar` devuelve errores de sintaxis con posición, tablas o columnas
  inexistentes, columnas protegidas y advertencias; el editor los marca en el texto.
- **Costo**: `EXPLAIN (FORMAT JSON)` (sin `ANALYZE`, dentro de la transacción de solo lectura) al probar; se advierte
  si el plan estima un recorrido completo de una tabla de más de 100.000 filas, más filas que el límite del dataset,
  o una unión sin condición (producto cartesiano).
- **Ayuda contextual** en lenguaje llano ("Todas las de Project: aparecen todos los proyectos aunque no tengan
  cliente").
- Plantillas: se quitan las rotas [D10] y las que quedan se validan contra el diccionario en una prueba.

No se propone IA: el problema es de descubrimiento (qué tablas, cómo se unen) y lo resuelven el diccionario y las
claves foráneas de forma exacta.

**Implementado (fase 4a, modo SQL).** El formulario modal se reemplazó por una página (`/datasets/nuevo`,
`/datasets/[id]`) con dos pestañas, **Consulta** y **Programación**, y tres columnas: tablas y variables, SQL con el
resultado de la prueba debajo, y propiedades.

- Editor: CodeMirror 6 (`@uiw/react-codemirror` y paquetes `@codemirror/*`, MIT). Reemplaza a
  `react-simple-code-editor` y `prismjs`, que se quitaron.
- Autocompletado de tablas, de columnas (también sin escribir la tabla delante, para las tablas del `FROM`/`JOIN`) y
  de variables, con las comillas que exige PostgreSQL.
- Validación mientras se escribe (`POST /api/datasets/validar`):
  - **Errores**, que impiden guardar: sintaxis con línea y columna, variables no definidas, reglas de seguridad.
  - **Avisos**, que no lo impiden: tablas fuera del diccionario, columnas que no existen (con sugerencia, y el caso
    típico de un nombre con mayúsculas sin comillas), `SELECT *`, tabla grande sin filtro. Las columnas son aviso y
    no error porque el diccionario puede estar desactualizado.
- Probar con 10, 50 o 100 filas (Ctrl+Enter) y ver 5 filas de cualquier tabla desde el panel. El resultado tiene
  Filas, Perfil y el SQL ejecutado. Ctrl+S guarda; con cambios sin guardar, salir pide confirmación.
- Quien solo tiene `datasets.usar` abre la consulta en solo lectura ("Ver consulta") y puede probarla.
- Las plantillas del formulario viejo se quitaron; para empezar quedan "Crear dataset" desde el diccionario y
  Duplicar.
- Pendiente: el constructor visual nuevo (4b; mientras tanto, el modo Visual usa el constructor anterior), la
  sincronización SQL ↔ visual y el costo con `EXPLAIN` (4c).

**Implementado (fase 4b, constructor visual).** Reemplaza al constructor anterior (`VisualBuilder.tsx` y
`lib/datos/consultaVisual.ts`, que se quitaron). Sin cambios de esquema: `definicionVisual` sigue siendo JSON.

- **Pasos fijos**: 1 Datos (tabla principal y uniones), 2 Columnas, 3 Filtros, 4 Resumir, 5 Ordenar y límite. Cada
  elemento es una ficha compacta; al elegirla, sus propiedades se editan en el panel derecho (desde 1.280 px) o en un
  panel deslizable (debajo de 1.280 px). En el celular el constructor es de solo lectura, como estaba previsto.
- **Uniones**: las sugiere el diccionario a partir de las claves foráneas, en los dos sentidos ("HdbClient
  (clientId)", "ChecklistItem (id = projectId)"); un clic agrega la unión con la condición completa. Tipos: solo
  coincidencias, todas las de A, todas las de B y todas las de ambas, cada uno con su explicación. Varias condiciones
  por unión y la misma tabla dos veces con alias distintos. Quitar una unión avisa qué columnas, filtros y uniones
  dependen de ella y los quita con ella.
- **Panel de datos**: en modo visual, un clic en una tabla la usa en la consulta (principal o unida) y un clic en una
  columna la agrega al resultado. Las tablas en uso muestran su alias.
- **Columnas**: se agregan desde un selector con búsqueda (tipo y claves a la vista), de a una o todas las de una
  tabla; se reordenan arrastrando o con "Mover antes / después" en las propiedades (accesible con teclado). Se quedó
  con arrastre nativo del navegador: `@hello-pangea/dnd` no maneja listas que ocupan varias líneas.
- **Filtros**: grupos anidados Y/O (entre paréntesis), operadores según el tipo de la columna, "contiene" sin
  distinguir mayúsculas (`ILIKE`, con `%` y `_` escapados). El valor ofrece hasta 100 **valores distintos** de la
  columna (`POST /api/datasets/valores`, permiso `datasets.usar`, mismas reglas de tablas ocultas y columnas
  protegidas que la consulta) y las **variables del sistema** según el tipo. Las variables personalizadas no se
  ofrecen porque se insertan como SQL sin comillas.
- **Resumir**: cantidad de filas, cantidad de valores, valores distintos, suma, promedio, mínimo y máximo, agrupadas
  por columnas; las fechas se agrupan por día, semana, mes, trimestre o año **en la zona horaria del dataset**
  (`timezone(zona, …)`: `AT TIME ZONE` da el mismo resultado pero el validador de consultas no lo reconoce).
- **SQL generado** a la vista (copiar) y estado de la consulta en la barra: "Falta(n) N dato(s)" mientras la
  definición está incompleta. Probar y guardar compilan la definición; si está incompleta, el servidor responde 400
  con la lista de lo que falta. El servidor siempre recompila: el SQL que se guarda nunca viene del navegador.
- **Definiciones v1**: se convierten a v2 al abrirlas, sin marcar cambios. Como v1 no guardaba el tipo de cada
  columna, el editor lo toma del diccionario y lo escribe en la definición en la primera edición.
- **Cambiar de modo**: Visual → SQL pasa el SQL armado al editor; SQL → Visual pide confirmación si el SQL escrito no
  coincide con el armado, porque el constructor todavía no lo lee. Quien no tiene `datasets.gestionar` ve el modo
  como etiqueta, sin poder cambiarlo.
- **Librerías**: no se agregaron. Se evaluó `react-querybuilder` para los filtros y se descartó: resuelve solo el
  árbol de condiciones; la elección de columnas del diccionario, los operadores de PostgreSQL, las variables, el
  escape de `ILIKE` y las zonas horarias había que escribirlos igual.
- Pruebas (`tests-unit/compiladorVisual.test.ts`, `tests-unit/edicionVisual.test.ts`): conversión v1 → v2 con el
  mismo SQL, cada operación de edición, y una prueba que arma una consulta con tres tablas, todos los operadores,
  todas las agrupaciones de fecha y todas las medidas, y la pasa por el validador de consultas.
- Pendiente (4c): columnas calculadas, filtros sobre el resumen (`HAVING`), leer SQL escrito a mano en el
  constructor y el costo con `EXPLAIN`.

**Implementado (fase 4c, calculados, resumen, SQL → visual y costo).** Sin cambios de esquema: los campos calculados
y las condiciones del resumen viven en `definicionVisual`.

- **Campos calculados** (paso 1, "Campo calculado"; paso 2, "Calculada" lo agrega también como columna). Se escriben
  como en una planilla: columnas `p.horas`, textos entre comillas simples, operadores `+ - * / & = <> < > <= >=` y 22
  funciones en español (`lib/datos/formulas.ts`):
  - Lógica: `SI`, `Y`, `O`, `NO`, `ESVACIO`, `SI_VACIO`.
  - Números: `REDONDEAR`, `ENTERO`, `ABS`, `MAYOR`, `MENOR`.
  - Texto: `CONCATENAR`, `LARGO`, `MAYUSCULAS`, `MINUSCULAS`, `TEXTO`.
  - Fechas: `HOY`, `FECHA`, `ANIO`, `MES`, `DIA`, `DIAS_ENTRE`, en la zona horaria del dataset.

  El editor de la fórmula (CodeMirror) resalta, autocompleta funciones, columnas y variables, y marca el error en el
  lugar con un mensaje en llano ("Falta cerrar el paréntesis de REDONDEAR("). Muestra el tipo que da la fórmula y el
  SQL que arma. Una división por cero da vacío (`NULLIF`). El calculado se elige en todos los selectores (columnas,
  filtros, medidas, agrupación, orden) en el grupo "Campos calculados"; quitarlo avisa dónde se usa. Al cambiar su
  fórmula se actualiza el tipo en todos los usos.
- **Por qué un lenguaje propio y no SQL libre**: una expresión SQL escrita a mano habría que analizarla igual para
  saber su tipo, qué columnas usa y si es segura. Un lenguaje chico, con funciones conocidas, se compila siempre a SQL
  válido, da errores en español con posición, y es lo que conoce un gerente (planilla). Lo que no entra en él sigue
  disponible en modo SQL.
- **Condiciones del resumen** (paso 4, "Solo los grupos con"): sobre una medida, con `=`, `≠`, `>`, `≥`, `<`, `≤` o
  "entre", un número o una variable numérica. Se compilan a `HAVING`.
- **SQL → visual**: `POST /api/datasets/validar` con `aVisual` lee el SQL escrito (`lib/datos/desdeSQL.ts`, sobre el
  árbol de `node-sql-parser`) y devuelve la definición visual o el motivo por el que no se puede. En modo SQL, junto
  al estado aparece **"Se puede pasar a visual"** (un clic pasa) o **"Solo SQL"** con el motivo. Al pasar, el
  constructor arranca con esa consulta; si hubo cambios de forma (`LIKE` → `ILIKE`, `||` → `&`, fechas que se leían en
  UTC) los lista antes de confirmar. Las expresiones que no son una columna se convierten en campos calculados; los
  que ya existían conservan su nombre y su fórmula.
  - Se lee: uniones por igualdad (`JOIN`, `LEFT`, `RIGHT`, `FULL`), filtros con `AND`/`OR`/`NOT`, `IN`, `BETWEEN`,
    `LIKE`/`ILIKE`, `IS NULL`, variables del sistema, `CASE`, `COALESCE`, funciones del catálogo, `GROUP BY` con
    agrupación de fechas, `SELECT DISTINCT` (como agrupación), `HAVING`, `ORDER BY` y `LIMIT`.
  - No se lee, con el motivo a la vista: `WITH`, subconsultas, `UNION`, funciones de ventana, `DISTINCT ON`, `OFFSET`,
    uniones por coma o `CROSS JOIN`, `USING`, columnas sin tabla cuando hay varias, variables personalizadas,
    agrupaciones que no coinciden con las columnas y medidas combinadas (`SUM(a) / COUNT(*)`).
- **Costo al probar**: con el máximo de filas del dataset, el servidor corre `EXPLAIN (FORMAT JSON)` sin `ANALYZE`,
  en la transacción de solo lectura y con 3 segundos de tope (`lib/datos/planConsulta.ts`). Avisa, encima del
  resultado, si lee entera una tabla de más de 100.000 filas, si una unión combina todo con todo, o si el resultado
  superaría el máximo de filas del dataset. Si el plan falla, no avisa nada: nunca impide probar.
- **Corrección de 4b**: un filtro "contiene" con una variable generaba `ILIKE '%' || {{V}} || '%'`, que el validador
  no podía leer; ahora va entre paréntesis.
- Pruebas: `tests-unit/formulas.test.ts` (cada función, tipos, errores con posición), `tests-unit/desdeSQL.test.ts`
  (ida y vuelta visual → SQL → visual con el mismo SQL, todas las agrupaciones de fecha, conversiones de SQL escrito
  a mano y 20 casos que no se pueden leer, cada uno con su motivo) y `tests-unit/planConsulta.test.ts` (planes reales
  de PostgreSQL 16).

---

## 7. Objetivos (OKR) (fase 5)

```
 Objetivos e indicadores
 [Resumen] [Objetivos] [Indicadores] [Objetivos de calidad] [Planes de acción] [Registros]       [Registrar valores] [+ Nuevo objetivo]
 🔍 Buscar…  Área ▾  Sector ▾  Tipo ▾  Estado ▾  Responsable ▾  ☐ Requieren atención
┌──────────┬───────────────────────────────────┬──────────────┬─────────────┬─────────┬────────────────────┬────────┬────┐
│ Código   │ Objetivo                          │ Área / sector│ Responsable │ Vigencia│ Avance             │ KPI    │    │
├──────────┼───────────────────────────────────┼──────────────┼─────────────┼─────────┼────────────────────┼────────┼────┤
│ ▸ OKR-004│ Reducir reclamos de clientes      │ Calidad      │ M. López    │ 2026    │ ▬▬▬▬▬▬▭▭ 72 % ● En riesgo│ 3 · 1 ✗│ ⋯  │
│ ▾ OKR-007│ Mejorar productividad de obra     │ Operaciones  │ J. Pérez    │ T4 2026 │ ▬▬▬▬▬▬▬▬ 96 % ● Cumple   │ 4      │ ⋯  │
│    KPI-021  Horas por m² ……………… 1,8 h (≤ 2,0) ● Cumple · KPI-022 TPI ……… 1,02 (≥ 1,0) ● Cumple …            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Tabla con filas expandibles (sus KPI en una línea cada uno), agrupable por área. Filtros por **tipo** (estratégico,
  de área, de calidad: `Okr.tipo`), área, sector, estado y responsable. "Requieren atención" = avance en rojo, algún
  KPI que no cumple, KPI sin registro del período vencido o planes vencidos.
- El avance se calcula **solo con los KPI con datos** y se muestra cuántos no tienen datos ("3 de 4 con datos")
  [D2].
- Formulario en `Dialog` de dos columnas: nombre, tipo, área y sector (del catálogo), responsable, vigencia (desde,
  hasta), frecuencia de revisión, meta global, descripción.
- Eliminación: ver §8.5.

**Implementado (fase 5).** Migración `prisma/sql/20261222_bi_okr_v2` (aditiva). Diferencias con el boceto:

- La migración se llama `bi_okr_v2` y trae solo lo de los objetivos: tabla `AreaOrganizacional` (rellenada con los
  `Okr.areaResponsable` distintos, sin repetir por mayúsculas ni espacios), `Okr.tipo`, `areaId`, `sectorId` y baja
  lógica en `Okr` y `Kpi`. Lo de los KPI (área, categoría, sentido, período del registro…) llega con `bi_kpi_v2` en
  la fase 6. `Okr.areaResponsable` se sigue escribiendo con el nombre del área, para lo que todavía lo lee.
- El catálogo de áreas vive en el módulo (`/api/okr-kpi/areas`, botón "Áreas y sectores" de la pestaña OKR, con
  `okr.gestionar`) y no en `/api/config/areas`; Configuración tiene un acceso directo. Un área o sector en uso no se
  borra: se desactiva, deja de ofrecerse y los objetivos que lo tienen lo conservan.
- "Pendiente de registrar" se calcula, hasta la fase 6, con la fecha del registro: un KPI mensual está pendiente si no
  tiene un registro con fecha en o después del último mes cerrado (el valor de noviembre cargado a principios de
  diciembre cuenta). No se le pide un período que terminó antes de su alta o del inicio de la vigencia del objetivo.
- "Requieren atención" suma un motivo: la vigencia del objetivo terminó y sigue activo.
- El indicador se elimina desde la fila desplegada de su objetivo (el rediseño de la pestaña Indicadores es la fase
  6). Al eliminar un objetivo, sus indicadores se dan de baja con él (con la misma hora, y se restauran juntos); un
  indicador eliminado por separado no se restaura si su objetivo sigue dado de baja.
- "Dados de baja" (con `okr.eliminar`) lista objetivos e indicadores con fecha, quién, motivo y "Restaurar".
- `DataTable` ganó filas desplegables (`detalle`), y `BarraAvance` ya no muestra "100 %" para un avance que no llegó
  (99,7 % se ve como 99 %).

---

## 8. Indicadores (KPI) (fase 6)

### 8.1 Modelo (lo que cambia)

| Campo nuevo o cambio | Para qué |
|---|---|
| `okrId` opcional | Indicadores operativos de un área sin objetivo estratégico. Hoy hay que inventar un OKR para cada uno (a decidir, §20) |
| `areaId`, `sectorId` → `AreaOrganizacional` | Filtros por área y sector. Catálogo nuevo, jerárquico (sector dentro de área), editable en Configuración |
| `categoriaId` → `KpiCategoria` | Categoría configurable (Calidad, Productividad, Seguridad, Clientes, Finanzas…) |
| `sentido`: `mayor` · `menor` · `rango` | Qué es "bueno" [D1]. Los KPI existentes quedan en `mayor` (el comportamiento actual) |
| `tipoValor`: `numero` · `porcentaje` · `entero` · `moneda` · `horas` | Adapta el campo de carga (sufijo, decimales, rango 0–100 para porcentaje) y el formato en tablas |
| Umbral: se usa `valorMinimoAceptable` (sentido mayor) o `valorMaximoEsperado` (sentido menor); en rango, ambos son los límites | Reemplaza el 90 % fijo; si no hay umbral, se mantiene el 90 % / 110 % como valor por defecto |
| `permiteCargaManual` (solo automáticos) | Excepción explícita para cargar a mano un KPI automático [F7] |
| `periodoCalculo`, `ultimaActualizacion`, `estadoActualizacion`, `errorActualizacion` | KPI automáticos (§10) |
| `eliminadoEn`, `eliminadoPorId`, `eliminadoPorNombre`, `motivoEliminacion` | Baja lógica |

Cumplimiento (en `lib/okrKpiEngine.ts`, una sola función usada por API y pantalla):

| Sentido | Cumple | En riesgo | % de cumplimiento |
|---|---|---|---|
| mayor | valor ≥ objetivo | valor ≥ umbral | valor / objetivo |
| menor | valor ≤ objetivo | valor ≤ umbral | objetivo / valor (si valor = 0: 100 %) |
| rango | mín. ≤ valor ≤ máx. | fuera del rango por menos del 10 % de su ancho | 100 % dentro, proporcional a la distancia fuera |

### 8.2 Período de los registros

`KpiHistorico` (en pantalla: "registros") suma `periodo` (texto normalizado según la frecuencia del KPI: `2026-11`,
`2026-S47`, `2026-T4`, `2026-H2`, `2026`, `2026-11-18`), `periodoInicio`, `periodoFin`, `origen` (`manual`,
`automatico`, `importacion`), `estado` (`vigente`, `reemplazado`), `reemplazadoPorId` y `ejecucionId` (para los
automáticos). Un índice único parcial garantiza **un solo registro vigente por KPI y período**. Corregir un valor no
lo pisa: crea un registro nuevo y deja el anterior como `reemplazado`, con quién y cuándo. La migración calcula el
período de los registros existentes a partir de `fechaMedicion` y la frecuencia del KPI (mensual si no tiene); si hay
dos en el mismo período, el más reciente queda vigente.

"Pendiente de registrar" = el período anterior al actual (según la frecuencia) ya terminó y no tiene registro
vigente. Ejemplo: un KPI mensual está pendiente de noviembre desde el 1/12.

### 8.3 Vista principal

```
 🔍 Buscar indicador…  Área ▾  Sector ▾  Categoría ▾  Responsable ▾  Tipo ▾  Estado ▾  ☐ Pendientes  ☑ Mis indicadores   Agrupar: Área ▾
┌───┬──────────┬────────────────────────────────┬────────────┬──────┬──────────┬───────────┬──────────┬───────────┬────────┬──────────────┐
│ ● │ Código   │ Indicador                      │ Área       │ Tipo │ Período  │ Valor     │ Objetivo │ Cumplim.  │ Tend.  │              │
├───┴──────────┴────────────────────────────────┴────────────┴──────┴──────────┴───────────┴──────────┴───────────┴────────┴──────────────┤
│ ▾ Calidad (6)                                                                                                                       │
│ ●  KPI-012  Índice de reclamos                  Calidad      Man.   Oct 2026   2,4 %       ≤ 2,0 %    ▬▬▬▭ 83 %   ╱╲_╱    Pendiente nov │
│    OKR-004 · Clientes · M. López                                                                                     [Registrar] ⋯ │
│ ●  KPI-015  Satisfacción (encuesta OS)          Calidad      Auto   Nov 2026   4,6         ≥ 4,5      ▬▬▬▬ 102 %  ‾╱‾‾    act. hace 3 h ⋯│
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- `DataTable` con dos líneas por fila (nombre arriba; objetivo padre, categoría y responsable abajo en gris). Valores
  con unidad, alineados a la derecha, cifras tabulares. Objetivo con su sentido (≥, ≤, entre).
- Tipo **Manual** o **Automático** con ícono y texto, nunca solo color. Los automáticos muestran cuándo se
  actualizaron y, si falló, "Falló hace 2 h" en rojo con el motivo en el tooltip.
- Acciones por fila: **Registrar** (manuales) o **Actualizar ahora** (automáticos); menú con Ver detalle, Editar,
  Crear plan de acción, Eliminar (si tiene permiso).
- "Mis indicadores" activo por defecto para quien es responsable de carga de alguno.
- Clic en la fila abre el **detalle** (`Drawer`): gráfico de los últimos 12–24 períodos con la línea de objetivo y
  la banda de riesgo, tabla de registros (período, valor, estado, quién, cuándo, origen, observaciones, correcciones),
  planes de acción del KPI con "Crear plan", y la configuración (para automáticos: fuente, última actualización,
  último error y "Reintentar").

API: `GET /api/okr-kpi/kpi` devuelve filas livianas (sin dataset completo; últimos 6 registros vigentes en una sola
consulta) y acepta los mismos filtros en la URL; la pantalla filtra en el cliente mientras sean menos de ~500.

### 8.4 Registrar (un indicador)

El botón "Medir" pasa a **"Registrar"**.

```
 Registrar valor                                                         ✕
 KPI-012 · Índice de reclamos · Calidad
 Objetivo ≤ 2,0 %   ·   Anterior: 2,4 % (oct 2026)   ·   Responsable: M. López
 ─────────────────────────────────────────────────────────────────────────
 Período        [Noviembre 2026 ▾]        (el primero pendiente)
 Valor          [ 1,9          ] %
                ● Cumple — 1,9 % es menor o igual al objetivo (2,0 %)
 Observaciones  [                                                     ]
 Registra: Juan Pérez · 18/12/2026 10:42
                                                   [Cancelar] [Registrar]
```

- El campo se adapta al tipo de valor (sufijo, decimales, 0–100 en porcentaje, sin decimales en enteros).
- Si el período ya tiene valor: "Ya hay un valor de 2,1 % registrado por María el 02/12. Si continuás, se reemplaza
  y queda el registro anterior". El botón pasa a "Reemplazar valor".
- Si el resultado es "No cumple", aparece "Explicá el desvío" en observaciones y la opción "Crear plan de acción al
  guardar".
- Quien registra es el usuario de la sesión (no editable); la fecha de registro la pone el servidor.
- Un KPI automático no muestra "Registrar". Si tiene `permiteCargaManual`, el menú ofrece "Cargar valor manual", con
  observación obligatoria y origen `manual` visible en el historial.

**Implementado (fase 6).** Migración `prisma/sql/20261223_bi_kpi_v2` (aditiva; `relleno.sql` se corre después del
merge para los registros cargados con el código anterior). Diferencias con el boceto:

- El cumplimiento vive en `lib/okr/indicadores.ts` (`calcularCumplimiento`, el mismo en API, pantalla y vista
  previa del formulario); `lib/okrKpiEngine.ts` solo lo guarda. Sin umbral, el riesgo llega hasta el objetivo ∓ 10 %.
  En rango, "en riesgo" es fuera del rango por hasta el 10 % de su ancho, y un rango sin valor ideal usa el centro.
- Claves de período: `2026-11`, `2026-W47` (semana ISO), `2026-T4`, `2026-S2` (semestre), `2026`, `2026-11-18`.
- Los campos de estado de los automáticos (`periodoCalculo`, `ultimaActualizacion`, `estadoActualizacion`,
  `errorActualizacion`) quedan para la fase 8. Hoy "Actualizar" ejecuta el dataset y registra el valor del período
  en curso con `origen = automatico` y la ejecución (`ejecucionId`); un fallo queda en el historial del dataset.
- `GET /api/okr-kpi/kpi` devuelve filas con los últimos 12 registros vigentes (una consulta con `row_number`), el
  período pendiente, cuántos faltan y la tendencia; los filtros se aplican en el cliente.
- "Pendiente" (manuales) = el último período cerrado sin registro vigente, desde el alta del indicador o el inicio
  del objetivo. En los automáticos se muestra "Sin actualizar" en vez de "Falta".
- "Mis indicadores" es un filtro que se recuerda por usuario, no un valor por defecto: así nadie pierde de vista el
  resto sin saberlo. El resumen sobre la tabla ("N sin cargar en su último período", "N no cumplen") lleva al filtro.
- Registrar: el período se elige entre los últimos 12 (con su estado); un valor "No cumple" exige observaciones y
  ofrece abrir un plan de acción en el mismo paso. Corregir un período pide confirmar el valor vigente que se vio
  (`reemplazaId`): si otra persona lo cambió mientras tanto, el servidor responde 409 con el valor nuevo y el
  formulario lo muestra antes de reemplazar. Un registro de un período cerrado queda fechado al final del período.
- El formulario toma el campo del dataset de las columnas de su última ejecución (`/api/okr-kpi/fuentes`), con su
  tipo, y advierte si no es numérico (salvo "Cantidad de filas"). Si el dataset nunca se ejecutó, se escribe.
- Categorías: catálogo propio del módulo (botón "Categorías"), como las áreas. Una en uso no se borra: se desactiva.
- Pestañas: "OKRs" → "Objetivos", "KPIs" → "Indicadores", "Historial" → "Registros" (todos los registros, con
  "Ver correcciones" para los reemplazados). "Ver sus indicadores" en un objetivo abre Indicadores filtrado.
  "Objetivos de calidad" es la misma grilla con los indicadores marcados como SGI.
- El tablero estratégico todavía cuenta solo los indicadores con objetivo; se rehace en la fase 11.

### 8.5 Eliminación de OKR y KPI

- Función nueva **`okr.eliminar`** ("Eliminar objetivos e indicadores"), por defecto solo `admin`; se otorga por rol
  o por persona desde Ajustes → Accesos, como el resto.
- **Baja lógica siempre** (se recomienda sobre el borrado físico): el elemento desaparece de listas, tableros y
  cálculos; sus registros, planes y auditoría quedan. El código no se reutiliza.
- Reglas: un KPI con planes de acción abiertos no se puede eliminar hasta cerrarlos o cancelarlos (se listan con
  enlace). Eliminar un OKR exige que no tenga KPI activos, o da la opción explícita de eliminar también sus KPI
  (listados en la confirmación).
- Confirmación con `ConfirmarEliminacion`: nombra el elemento, muestra "Tiene 14 registros históricos y 2 planes
  cerrados: se conservan", pide motivo y, si tiene registros, que se escriba el código.
- Auditoría `DELETE` con usuario, motivo y conteos. Un administrador puede restaurar desde el detalle (en un listado
  "Eliminados" con filtro).

**Implementado (fase 5).** Como se describe, con estos detalles: la consulta previa (`GET …/impacto`) decide qué se
muestra; con planes abiertos la confirmación se reemplaza por un aviso con la lista de planes. El servidor repite
todas las reglas (planes abiertos, código escrito, `incluirKpis`) dentro de la transacción de la baja. La
restauración también queda en la auditoría (`UPDATE` con `restaurado: true`).

---

## 9. Carga masiva (fase 7)

Ruta `/okr-kpi/registrar`, a la que se llega con el botón "Registrar valores" y desde el aviso de Inicio "Tenés 12
indicadores para registrar de noviembre".

```
 Registrar valores                                                                         ✕ Salir
 Período: [Noviembre 2026 ▾]   Área: [Calidad ▾]   Responsable: [Yo ▾]   ☑ Solo pendientes
 12 indicadores · 7 completos · 1 con error · 4 sin completar                [Guardar 7 registros]
┌──────────┬─────────────────────────────┬──────┬───────────┬───────────┬───────────┬──────────────┬──────────────────┬────────────┐
│ Código   │ Indicador                   │ Per. │ Objetivo  │ Anterior  │ Valor     │ Estado       │ Observaciones    │            │
├──────────┼─────────────────────────────┼──────┼───────────┼───────────┼───────────┼──────────────┼──────────────────┼────────────┤
│ KPI-012  │ Índice de reclamos          │ Nov  │ ≤ 2,0 %   │ 2,4 %     │ [1,9    ] │ ● Cumple     │ [              ] │ Modificado │
│ KPI-013  │ Entregas a tiempo           │ Nov  │ ≥ 95 %    │ 93 %      │ [101    ] │ ⚠ 0 a 100    │ [              ] │ Error      │
│ KPI-018  │ No conformidades abiertas   │ T3 ⚠ │ ≤ 5       │ 7         │ [       ] │              │ [              ] │ Atrasado   │
│ KPI-015  │ Satisfacción (encuesta OS)  │ Nov  │ ≥ 4,5     │ 4,4       │ Automático · 4,6 ✓ (no editable)       │            │
└──────────┴─────────────────────────────┴──────┴───────────┴───────────┴───────────┴──────────────┴──────────────────┴────────────┘
```

- **Período de referencia** (mes). Cada KPI aparece con el período suyo que termina en ese mes: los mensuales,
  noviembre; los trimestrales, solo cuando el mes cierra su trimestre (T4 en diciembre); los anuales, en diciembre.
  Además aparece cualquier período anterior sin registrar, marcado "Atrasado" (en el ejemplo, el T3 de un
  trimestral). Los diarios y semanales no entran en la carga mensual: se registran desde su detalle o deberían ser
  automáticos (la pantalla lo explica).
- Funciona como planilla: Enter o ↓ baja a la fila siguiente, Tab pasa a observaciones, Esc deshace la celda,
  **pegar una columna desde Excel** completa las filas consecutivas. Validación por celda en el momento; estado
  calculado en vivo.
- Muestra objetivo, valor del período anterior y, si ya hay valor del período, lo muestra como valor actual (editar
  ahí es reemplazarlo, marcado como tal).
- **Guardar en una operación**: `POST /api/okr-kpi/registros/lote` con todas las filas completas y válidas. El
  servidor valida todo (permiso por KPI, KPI manual, período válido, rango por tipo de valor), guarda en **una
  transacción** y recalcula cada KPI y cada OKR una sola vez. Devuelve el resultado por fila.
- **Concurrencia**: cada fila envía el id del registro vigente que vio al cargar la planilla. Si otra persona
  registró ese período en el medio, esa fila vuelve como conflicto ("María registró 2,3 a las 10:32. ¿Reemplazar?")
  y el resto se guarda. Clave de idempotencia (`lib/idempotency.ts`, ya existe) para que un doble clic o un
  reintento no duplique.
- **Guardar parcialmente y seguir después**: cada fila guardada es definitiva (y corregible), así que guardar lo que
  está completo y volver mañana es el flujo natural: la planilla vuelve a mostrar solo los pendientes. Además, lo
  tipeado y no guardado se conserva en el navegador (por usuario y período) para no perderlo si se cierra la pestaña.
  No se propone un borrador en la base: agrega un estado intermedio ("cargado pero no publicado") que confunde en un
  sistema de calidad, y el guardado por filas ya resuelve el caso.

**Implementado (fase 7).** Sin cambios en la base. Pantalla `app/okr-kpi/registrar`, lógica pura en
`lib/okr/planilla.ts` (con pruebas) y servidor en `lib/okr/planillaServidor.ts`. Diferencias con el boceto:

- Las reglas de un registro son las mismas que al registrar uno solo (`validarRegistro` en `lib/okr/kpiServidor.ts`):
  indicador activo, período válido y no futuro, valor válido para su tipo y observación si no cumple. El permiso es
  `okr.gestionar`, como en el registro individual (no hay permiso por indicador).
- `GET /api/okr-kpi/registros/planilla?mes=AAAA-MM` (sin mes, el último que terminó; se puede elegir el mes en curso
  y los 12 anteriores). Por fila: el valor vigente (con quién y cuándo), el último valor anterior y la meta. Los
  automáticos se muestran sin editar, solo en el período del mes; en la planilla no se cargan aunque permitan carga
  manual (eso se hace desde el indicador, con su motivo).
- `POST /api/okr-kpi/registros/lote` (hasta 500 filas, con `X-Idempotency-Key`): una transacción con lecturas y
  escrituras en bloque (`createManyAndReturn`); cada indicador y cada objetivo se recalculan una vez. Una fila con
  error o en conflicto vuelve con su motivo y las demás se guardan. Si otra carga toca los mismos períodos a la vez
  (índice único o reemplazo ya hecho), el lote se reintenta hasta tres veces y lo que cambió vuelve como conflicto.
  Auditoría `KPI_MEDICION` por fila con `metadata.lote = true`.
- En la pantalla: filas agrupadas por área, primera columna fija al desplazar, Enter/↓/↑ entre filas, Esc deshace la
  fila, pegar desde Excel una columna (o valor + observación) llena las filas siguientes, Ctrl+S guarda. Si hay
  filas con error, se confirma antes de guardar las demás. El conflicto se resuelve en la fila: "Reemplazar" o
  "Dejar el suyo". Lo escrito y no guardado queda en `localStorage` por usuario y mes, con el registro que se veía:
  si al volver otra persona cargó el período, la fila aparece en conflicto.
- Filtros: área, responsable, categoría, objetivo, "Sin cargar" (lo guardado en la sesión sigue a la vista) y
  "Mis indicadores". Se llega desde el botón "Registrar valores" de Indicadores, el buscador (Ctrl+K, con la pestaña
  abierta) y el aviso de Inicio "Indicadores para registrar", que cuenta los valores sin cargar de los indicadores a
  cargo de la persona en el último mes cerrado y abre la planilla filtrada por ellos.

---

## 10. KPI automáticos (fase 8)

- **Configuración** con `SelectorFuenteDatos`:
  1. Dataset (combobox con búsqueda, categoría y estado de la última ejecución).
  2. Columna: desplegable con las columnas del dataset y su tipo (del último esquema; si el dataset nunca corrió,
     "Probar dataset para ver sus columnas"). Nada se escribe a mano [F12].
  3. Agregación compatible con el tipo: números → suma, promedio, mín., máx., primer valor, último valor, conteo;
     texto o fecha → conteo y conteo distinto. Lo incompatible no se ofrece y el servidor lo rechaza.
  4. Período de cálculo: el período en curso o el anterior (lo normal: "el mes anterior, cerrado").
  5. Vista previa: "Con el último resultado (17/12 06:00), el valor sería 4,6".
- **Variables de período**: al ejecutar un dataset para un KPI se pasan `{{INICIO_PERIODO}}` y `{{FIN_PERIODO}}` del
  período que se calcula. Un mismo dataset sirve para cualquier mes y permite **recalcular períodos pasados**
  (botón "Recalcular período…" en el detalle).
- **Actualización**: después de cada ejecución programada del dataset (§5.3, paso 6), y con "Actualizar ahora". Si el
  dataset usa variables de período, se ejecuta una vez por período pendiente (origen `kpi` en el historial del
  dataset). El valor queda como registro `automatico` del período, con la ejecución vinculada. Si el valor no
  cambió, no se crea un registro nuevo.
- **Errores**: `estadoActualizacion = error` con el motivo, el último valor válido se conserva, aviso al responsable
  del KPI (una vez por falla, como en §4.3) y marca roja en la grilla.
- Manual y automático se distinguen siempre (ícono + texto en grilla, detalle y tablero). La API de registro
  rechaza valores manuales en automáticos salvo `permiteCargaManual` [F7].

**Implementado (fase 8).** Migración aditiva `prisma/sql/20261224_bi_kpi_automaticos` (aplicada en producción): en
`Kpi`, `periodoCalculo` (`anterior` | `en_curso`) y el estado de la actualización (`ultimaActualizacion`,
`ultimoIntento`, `estadoActualizacion`, `errorActualizacion`, `ultimaEjecucionId`). Los automáticos que ya existían
quedan en `en_curso`, que es lo que calculaba "Actualizar" hasta ahora. Lógica pura en `lib/okr/automaticos.ts` (con
pruebas) y servidor en `lib/okr/kpiAutomatico.ts`. Diferencias con el boceto:

- La frecuencia de actualización es la programación del dataset: no hay una programación aparte por indicador. El
  formulario, el detalle y la grilla muestran cuándo se ejecuta el dataset y avisan si no está programado (el
  indicador solo se actualiza con "Actualizar ahora"), con un enlace a Datasets para quien puede verlos.
- Las columnas salen del último esquema del dataset. Si el dataset todavía no se ejecutó, la columna se escribe a
  mano (es el único caso) y la compatibilidad se controla al actualizar. Las columnas `numeric` que antes quedaban
  como `json` (por el tipo `Decimal` de Prisma, corregido en esta fase) aceptan todas las funciones hasta que el
  dataset se vuelve a ejecutar.
- Funciones: primer valor, último valor (ahora sí la última fila), suma, promedio, mínimo, máximo, cantidad y
  cantidad distinta. La función se elige después del campo y solo se ofrecen las que sirven para su tipo.
- `{{INICIO_PERIODO}}` y `{{FIN_PERIODO}}` valen el mes en curso cuando el dataset corre solo. Si el período que
  calcula un indicador es otro, el cron ejecuta el dataset una vez por período distinto (origen `kpi`); si es el mes
  en curso, reusa la ejecución programada. Una ejecución de otro período queda en el historial pero no reemplaza el
  último resultado del dataset. Sin esas variables, el período anterior guardaría datos de hoy: el formulario lo
  advierte y, al elegir un dataset así, propone el período en curso. Recalcular un período pasado exige las variables.
- Si el valor no cambió, no se crea registro ("sin cambios"). Si cambió, reemplaza el vigente del período (también
  uno cargado a mano), con la ejecución vinculada y auditoría `KPI_MEDICION` marcada como automática.
- Aviso al responsable de carga solo al pasar a error (no en cada falla repetida, ni a quien hizo clic en
  "Actualizar ahora"). No hay aviso de recuperación: la marca roja desaparece sola.
- `POST /api/okr-kpi/kpi/[id]/sincronizar` acepta `{ periodo }` opcional y responde 201 (actualizado), 200 (sin
  cambios) o 422 (falló el dataset o el cálculo, con el error guardado en el indicador).
  `GET /api/okr-kpi/fuentes/vista-previa` calcula el valor con el último resultado guardado, sin ejecutar el dataset.

---

## 11. Objetivos de calidad (fase 9)

Siguen siendo KPI con `esSgi` (decisión P30). La pestaña muestra la misma grilla con ese filtro fijo y columnas de
ISO (vigencia, responsable, plan). El formulario se ordena en secciones y cubre ISO 9001 §6.2.2:

| Sección | Campos | ISO 6.2.2 |
|---|---|---|
| Identificación | Nombre, objetivo estratégico (opcional), área y sector, categoría, responsable | Quién es responsable |
| Meta | Sentido, valor objetivo, umbral, tipo de valor y unidad, frecuencia, vigencia (desde, hasta) | Cuándo se finaliza |
| Medición | Manual (responsable de carga) o automática (`SelectorFuenteDatos`), fórmula descriptiva | Cómo se evalúan los resultados |
| Planificación | Qué se va a hacer (descripción), **recursos** (campo nuevo, texto), planes de acción vinculados | Qué se hará y con qué recursos |

Mismo `Dialog` de dos columnas que el KPI común (es la misma entidad): la marca "Objetivo de calidad (SGI)" muestra
la sección Planificación y hace obligatorios responsable y vigencia.

**Implementado (fase 9).** Migración aditiva `prisma/sql/20261225_bi_objetivos_calidad` (aplicada en producción): en
`Kpi`, `responsableId` (quién responde por el objetivo, distinto de quien carga; relación `KpiResponsableObjetivo`),
`vigenciaDesde` y `vigenciaHasta` (fechas, con una restricción de orden), `accionesPrevistas` y `recursos`. Lógica pura
en `lib/okr/calidad.ts` (con pruebas en `tests-unit/okrCalidad.test.ts`): estado de la vigencia (sin plazo, por
empezar, vigente, por vencer a 30 días o menos, vencido) y lo que le falta a la planificación (`faltantesIso`).

- **Validación (Zod, en el formulario y en la API):** un objetivo de calidad exige responsable y vigencia desde y
  hasta; el fin no puede ser anterior al inicio. Las acciones y los recursos no son obligatorios: se marcan como
  planificación incompleta, para no bloquear la carga de un objetivo que se está definiendo. Activar o desactivar
  desde la grilla no exige esos campos (un objetivo viejo sin vigencia se puede desactivar); editarlo, sí.
- **Formulario:** secciones Objetivo de calidad, Organización (con "Objetivo estratégico" y el responsable del
  objetivo), Meta (con la vigencia, que se propone como el año en curso), Medición (frecuencia, manual o desde un
  dataset con el mismo `SelectorFuenteDatos` de los automáticos, y responsable de carga), Planificación (qué se va a
  hacer, recursos y los planes de acción abiertos) y Referencia. Si se desmarca SGI, lo cargado se conserva.
- **Pestaña Objetivos de calidad:** misma grilla con el orden de la norma (meta, último valor, cumplimiento,
  vigencia, planificación, responsable, período; tendencia y área ocultas porque agrupa por área). Filtros por
  vigencia y planificación incompleta; "Míos" incluye los objetivos de los que uno es responsable. El resumen avisa
  los vencidos, los que vencen en 30 días y los incompletos. **Exportar matriz** baja un CSV con todo lo que pide
  6.2 de cada objetivo filtrado, sin depender de las columnas visibles.
- **Detalle:** bloque "Objetivo de calidad · ISO 9001, 6.2.2" con responsable, vigencia, cómo se evalúa, planes de
  acción, qué se va a hacer y recursos, y un aviso con "Completar" si falta algo.

---

## 12. Gráficos (fase 11, junto con el tablero)

**Se elimina.** Evaluación:

| Pregunta | Respuesta |
|---|---|
| ¿Qué ofrece? | Guardar un nombre, un tipo (línea, barra, gauge, indicador, torta), un dataset y ejes, y ver una vista previa |
| ¿Dependencias? | El Tablero general busca tres por código fijo (`GRF-DASH-001..003`); `Dataset.graficosAsociados`; `lib/codeGenerator.ts` (`GRF`); la descripción de `okr.ver` y `okr.gestionar`; `docs/CONTROL_ACCESOS.md` |
| ¿Valor propio? | No: no se asocia a OKR ni KPI, no tiene filtros, no se puede poner en ningún tablero salvo esos tres códigos, y ejecuta el dataset en cada vista |
| ¿Se integra en otra sección? | Lo útil (ver un dataset como gráfico) pasa a la vista previa del dataset: pestaña "Gráfico" en el resultado de "Probar", sin guardar nada |

Pasos (el 1 se hizo en la fase 11; el 2 y el 3, en la fase 12): (1) el tablero dibuja esos tres gráficos con `useDashboardAggregation`, que ya calcula TPI por proyecto,
clasificación y balance de horas, y que además respeta los filtros; (2) se quitan pestaña, API, `DynamicChart` y el
prefijo `GRF`, y se actualizan permisos y documentación; (3) migración destructiva de `GraficoConfig` en dos partes,
como P30/P31: primero el código, después la base, verificando antes cuántos registros hay.

**Implementado (fase 12).**

- **Se quitó Gráficos:** la pestaña, `/api/okr-kpi/graficos` y `[id]`, `DynamicChart`, el prefijo `GRF`,
  `scripts/seedDynamicDashboard.ts` (creaba `GRF-DASH-*` y `DS-DASH-*`), el modelo `GraficoConfig` y
  `Dataset.graficosAsociados`. `?tab=graficos` (enlaces o vistas guardadas) abre el Resumen. "Ejecutar" en Datasets ya
  no acepta `?origen=grafico`: siempre registra una ejecución manual. El origen `grafico` queda solo para leer las
  ejecuciones viejas. Eliminar un dataset revisa solo los indicadores que lo usan.
- **Gráfico en la prueba del dataset:** pestaña **Gráfico** junto a Filas y Perfil. Tipo (barras, barras
  horizontales, líneas, torta), columna de categorías y hasta 4 columnas numéricas (también las `numeric` que llegan
  como texto); la torta agrupa desde la novena porción en "Otros". Usa solo las filas de la prueba y no guarda nada.
  Lógica pura en `lib/datos/graficoPrueba.ts`, con pruebas. Debajo de 1.024 px el resultado de la prueba toma el
  alto de su contenido (antes la columna lo limitaba y quedaba cortado); en escritorio sigue con alto fijo.
- **Migración `prisma/sql/20261227_bi_quitar_graficos`** (destructiva): borra `GraficoConfig`. `up.sql` se detiene si
  aparece un gráfico que no esté en el respaldo; `down.sql` recrea la tabla con los 4 registros que tenía producción
  (GRF-001 y GRF-DASH-001..003). Los datasets `DS-DASH-001..003` quedan sin uso y no se borran.
- **Programación vieja:** `programacionDeDataset` lee solo `Dataset.programacion`; se quitaron
  `programacionDesdeLegado`, las columnas `frecuencia`, `horaEjecucion` y `cronExpresion` del esquema y de las
  consultas, y sus pruebas se reescribieron con programaciones nuevas. Migración
  `prisma/sql/20261227_bi_quitar_programacion_vieja` (destructiva): `up.sql` se detiene si queda un dataset programado
  sin `programacion`; `down.sql` repone las columnas con los valores que tenían DS-001 y DS-004.
- **Ayuda:** artículos del Centro de ayuda para Tablero general, Objetivos e indicadores, Registrar valores, Motor de
  datasets y Diccionario de datos (`scripts/ayuda/articulosBI.ts`). `scripts/ayudaBI.ts` los crea o actualiza sin
  tocar el resto; `seedHelpCenterAll.ts` los incluye. Cada pantalla abre el suyo desde el ícono de ayuda del
  encabezado.
- **Documentación:** `docs/CONTROL_ACCESOS.md` (sin `graficos`), `docs/DESIGN_SYSTEM.md` (`Actualizado`, ayuda de la
  pantalla, tooltip que no ocupa lugar).
- Orden en producción: publicar el código, después `bi_quitar_graficos` y `bi_quitar_programacion_vieja` (en
  cualquier orden), y cargar la ayuda.

---

## 13. Planes de acción (fase 10)

**Diagnóstico**: el modelo (`Tarea` con `kpiId`, causa, acción, responsable, vencimiento, avance, eficacia,
comentarios, recordatorios, visible en "Mis tareas") es correcto y suficiente. Lo que falta es todo el flujo: no se
pueden crear [F8], no se ve el desvío que los originó, no se registra avance, no se ven vencidas, no se verifica la
eficacia.

**Propuesta: el plan nace del desvío.**

1. **Desvío** = registro vigente de un KPI con "No cumple" (o "En riesgo" dos períodos seguidos). Un desvío sin plan
   abierto se marca "Desvío sin tratar" en la grilla, el detalle, el Resumen y el tablero.
2. **Crear plan** desde la fila del KPI, desde su detalle, al registrar un valor que no cumple, o desde "Desvíos sin
   tratar" del Resumen. El formulario llega completo: indicador, período, valor contra objetivo. Se completa causa,
   acción, responsable, fecha de compromiso (obligatoria) y prioridad. Campo nuevo `Tarea.kpiRegistroId` para
   vincular el registro que originó el plan.
3. **Seguimiento** en la pestaña Planes de acción (`DataTable`): estado, KPI, desvío, acción, responsable, vence ("vencido
   hace 5 días" en rojo), avance (`BarraAvance`), eficacia. Filtros por estado, vencidos, área, responsable, KPI.
   **Actualizar avance** desde la fila: porcentaje y comentario (se guarda como `TareaComentario`, queda la historia).
   Los vencidos aparecen en el Resumen, en "Mis tareas" y con recordatorio (`TareaRecordatorio`, ya existe).
4. **Cierre y eficacia**: al cerrar se pide el resultado. La eficacia se propone sola: si en los períodos siguientes
   (configurable, por defecto 2) el KPI vuelve a cumplir, se sugiere "Eficaz"; si no, "No eficaz" y la opción de abrir
   un plan nuevo o escalar a no conformidad (`/calidad/mejora`). Se registra con `VerificacionEficacia`, que ya apunta
   a `Tarea`.

**Implementado (fase 10).** Migración aditiva `prisma/sql/20261226_bi_planes_accion` (aplicada en producción):
`Tarea.kpiRegistroId`, el registro que originó el plan (clave foránea a `KpiHistorico` con `ON DELETE SET NULL`, e
índice). Si ese registro se corrige, el plan sigue apuntando al original, que queda como "reemplazado", y el detalle lo
indica. Lógica pura en `lib/okr/planes.ts` (con pruebas en `tests-unit/okrPlanes.test.ts`): desvío, si está tratado,
vencimiento, eficacia sugerida y texto del avance. Servidor en `lib/okr/planesServidor.ts`; el alta de la tarea es
una sola (`lib/okr/planTarea.ts`), la usan el alta directa y el registro de un valor.

- **Desvío:** el último registro vigente no cumple, o los dos últimos están en riesgo. Está tratado si hay un plan
  abierto, o uno para ese registro o creado después, salvo que se haya verificado como no eficaz (entonces hace falta
  otro). Un indicador inactivo no marca desvíos.
- **Dónde se ve:** grilla de Indicadores (marca "Desvío sin tratar" en el cumplimiento, filtro "Sin plan de acción",
  aviso en el resumen y acción "Abrir plan de acción" en el menú de la fila); detalle del indicador (aviso con "Abrir
  plan de acción" y la lista de sus planes, que abre cada uno); pestaña Planes de acción ("N desvíos sin tratar" abre
  la lista con "Abrir plan" en cada uno). Al registrar un valor que no cumple, el plan se puede abrir en el mismo
  paso: la causa es la observación del registro.
- **Alta (Zod, en el formulario y en la API):** acción, responsable y fecha de compromiso obligatorios (no en el
  pasado); causa y prioridad opcionales (se propone "alta" si el indicador no cumple). El responsable propuesto es el
  del indicador, o quien lo carga. Sin desvío, el plan queda como plan de mejora. El responsable recibe un aviso y lo
  ve en Mis tareas, que ahora abre el plan en esta pestaña.
- **Pestaña Planes de acción:** `DataTable` con indicador y desvío, acción con el último comentario, responsable,
  compromiso ("Vencido hace 5 días" en rojo, "Vence en 3 días" en amarillo), avance, estado y prioridad, eficacia;
  columnas ocultas con área, causa, resultado, cierre y creación. Filtros por estado (por defecto, abiertos),
  compromiso, eficacia, área, responsable, indicador, prioridad y "Míos". El resumen enlaza vencidos, los que vencen
  en 7 días, los que esperan verificación de eficacia y los desvíos sin tratar. Exporta CSV.
- **Seguimiento:** "Registrar avance" (porcentaje y qué se hizo) pasa el plan a En curso y queda en la historia
  como comentario de la tarea; usa control de concurrencia (dos personas a la vez: la segunda recibe un aviso para
  recargar). "Cerrar plan" pide el resultado y la fecha de cierre (no futura) y deja la eficacia por verificar.
  "Reabrir" vuelve a En curso con el avance real. El aviso de vencidos sale con los recordatorios diarios, una vez
  por plan.
- **Eficacia:** se sugiere con los 2 períodos siguientes al cierre que sean posteriores al desvío: todos cumplen,
  eficaz; alguno no, no eficaz; con menos registros, todavía no hay sugerencia. Se registra con
  `VerificacionEficacia`. Un plan no eficaz muestra "Abrir otro plan" y "Registrar no conformidad" (`/calidad/mejora`,
  si se tiene acceso).
- **Permisos:** ver con `okr.ver` u `okr.gestionar`; registrar avance y cerrar, quien gestiona indicadores o el
  responsable del plan; crear, editar, reabrir y verificar la eficacia, `okr.gestionar`. Todo queda en auditoría
  (entidad `PLAN_ACCION_KPI`).

---

## 14. Tablero general y Resumen de indicadores (fase 11)

### 14.1 Criterios visuales (transversales)

- Paneles con borde de 1 px, sin sombra, radio de 10 px (`Panel`), separación de 12–16 px. Sin íconos de color en los
  títulos; títulos de panel de 13 px semibold.
- Indicadores de cabecera de 64 px en una fila (`IndicadorCabecera`): rótulo, valor, variación contra el período
  anterior en verde o rojo según el sentido del dato, y sparkline.
- Grilla de 12 columnas con alturas fijas; nada se estira para llenar.
- Un solo tema de ECharts: paleta del sistema de diseño (§2.14), ejes y grilla tenues, sin degradados ni animación de
  entrada, tooltips del sistema, modo oscuro.
- Rankings de más de 10 elementos como tabla con barra en celda, no como gráfico de barras ilegible.
- Barra de filtros fija arriba (período, cliente, estado, área) con chips; los clics en gráficos agregan filtros
  como hoy (eso funciona bien y se conserva). "Actualizado 10:42 · Actualizar" en lugar del refresco silencioso cada 60 s.
- La ayuda de cada indicador ("qué mide, cómo se calcula") pasa a un `Tooltip` breve del sistema.
- Tipografía: se mantiene IBM Plex Sans y Plex Mono (ya es la del sistema, profesional y con cifras tabulares).

### 14.2 Tablero general

```
 Tablero general                                   Período [Últimos 6 meses ▾] Cliente ▾ Estado ▾ Área ▾   Actualizado 10:42 ↻
┌─────────────┬─────────────┬─────────────┬─────────────┬─────────────┬─────────────┐
│ TPI         │ Horas ahorr.│ Proyectos   │ OS abiertas │ NPS servicio│ Indicadores │
│ 1,04  ▲0,03 │ 312 h ▲12 % │ críticos 4  │ 37   ▼5     │ 62   ▲4     │ 3 no cumplen│
└─────────────┴─────────────┴─────────────┴─────────────┴─────────────┴─────────────┘
┌──────────────────────── TPI por proyecto (M) ───────────┐┌──── Tendencia de TPI (M) ────┐
│ (barras horizontales, ordenadas, línea en 1,0)          ││ (línea, banda 0,95–1,05)     │
└─────────────────────────────────────────────────────────┘└──────────────────────────────┘
┌── Clasificación (S) ──┐┌──────── Balance de horas por proyecto (tabla con barra) ───────────┐
└───────────────────────┘└────────────────────────────────────────────────────────────────────┘
```

- Se conservan las cuatro pestañas (Proyectos, Servicios, Operadores, Órdenes) y sus cálculos; cambia la
  presentación con los componentes del §1.
- El indicador "Indicadores" enlaza al Resumen de Objetivos e indicadores: la dirección ve en un solo lugar si hay
  objetivos fuera de meta.
- **Datos**: `/api/dashboard/raw` se reemplaza por `GET /api/dashboard/resumen?desde&hasta&cliente&estado&area`, que
  agrega en el servidor y devuelve solo números y listas cortas. El cálculo actual de `useDashboardAggregation`
  se mueve a `lib/` y se reutiliza en el servidor sin cambiar fórmulas (con pruebas que comparan resultados antes y
  después).

### 14.3 Resumen de Objetivos e indicadores (reemplaza al Tablero estratégico)

- Cabecera: objetivos (n, avance promedio), indicadores por estado (cumple, en riesgo, no cumple, sin datos),
  **pendientes de registrar del período**, desvíos sin tratar, planes vencidos.
- Matriz área × estado (conteos con enlace a la grilla filtrada).
- Listas cortas con acción: "Desvíos sin tratar" (→ Crear plan), "Pendientes de registrar" (→ Registrar valores),
  "Planes vencidos" (→ Actualizar avance), "Automáticos con error" (→ ver error).
- Sin gauges de 160 px ni árbol de OKR autoexpandido.

**Implementado (fase 11).** Sin cambios de base.

- **Datos del tablero:** `GET /api/dashboard/resumen` (permiso `dashboard.ver`) agrega en el servidor con
  `lib/dashboard/agregacion.ts`, que tiene las fórmulas de los dos hooks que había en el navegador. Recibe estado,
  cliente, desde, hasta, proyecto, clasificación, persona y área de demora; un valor inválido se ignora. Devuelve solo
  números y listas cortas, más la hora del cálculo. Se borraron `/api/dashboard/raw`, `/api/dashboard`,
  `useDashboardAggregation` y `useOrdenesServicioAggregation`. Se compararon los resultados viejos y nuevos con 15
  combinaciones de filtros y coinciden, salvo estos cambios a propósito:
  - "Hasta" incluye todo ese día (antes dejaba afuera lo creado ese día).
  - Los clientes van con su id, para filtrar sin buscarlos por nombre.
  - El TPI por proyecto se calcula con todos los proyectos filtrados, no solo los 10 primeros: el gráfico muestra los 12
    de menor TPI y la tabla, todos.
  - Tiempos de cobro: antes una orden sin pago contaba como pagada a los 5 días, un dato inventado. Ahora el promedio
    es solo de las pagadas, y las que esperan pago se cuentan aparte ("Cobros sin pagar").
- **Tablero general** (`/dashboard`), con las cuatro pestañas conservadas:
  - Barra de filtros con un selector de período (todo, este mes, mes anterior, 3, 6 o 12 meses, este año o
    personalizado) y "Actualizado hh:mm · Actualizar". Ya no se refresca solo cada 60 s.
  - **Proyectos:** seis indicadores de 64 px (TPI con variación y sparkline, balance y desvío de horas, proyectos, en
    riesgo o atrasados, indicadores que no cumplen, que enlaza al Resumen). Gráficos de TPI por proyecto, tendencia
    con banda 0,95–1,05 y clasificación. Estado de los proyectos y consumo crítico como listas con barra. Tabla
    "Balance de horas por proyecto" con barra divergente en la celda, que se puede exportar. Clientes y personas con
    más actividad, y la sección "Demoras del cliente". Los clics en barras, meses, estados, filas y listas agregan el
    filtro correspondiente, como antes.
  - **Órdenes de servicio:** cinco indicadores (órdenes, facturado, cobro promedio, mano de obra promedio, cobros sin
    pagar), facturación mensual apilada, mano de obra por orden y tiempos de cobro.
  - **Servicio al cliente:** antes eran tarjetas dentro de Personas. Tiene su propio período y filtros, NPS, los tres
    promedios contra el objetivo 8, distribución y evolución del NPS, evolución de la satisfacción y una tabla por
    persona.
  - **Personas:** ranking en tabla y detalle de la persona con indicadores compactos. Se quitó el "Diagnóstico IA",
    que simulaba un análisis con una espera fija: ahora es "Lectura del puntaje", armada con reglas fijas, y lo dice.
    Un factor desactivado muestra su valor real con "no cuenta en el puntaje", en lugar de un 100 % o 10/10 ficticio.
    Sin encuestas en el mes, la opinión del cliente muestra "—" y aclara que el puntaje toma 9/10 como base. La matriz
    de competencias y los certificados se ven con `formacion.gestionar`, el mismo permiso que ya pedía su API, y no
    comparando roles.
  - **Gráficos:** el tablero ya no busca los gráficos `GRF-DASH-001..003`; los dibuja con sus propios datos
    filtrados. El tema de ECharts quita el contorno claro de las etiquetas de barras en modo oscuro.
  - **Acceso:** el layout bloquea la vista por rol. Quien la ve sin la función `dashboard.ver` recibe un aviso en
    lugar de la redirección a Registro de horas que se decidía comparando el rol.
- **Resumen de Objetivos e indicadores:** reemplaza al Tablero estratégico (`/okr-kpi?tab=dashboard` abre el
  Resumen). `GET /api/okr-kpi/resumen` (`okr.ver` ∨ `okr.gestionar`) se calcula con `lib/okr/resumen.ts`, que reusa
  las filas de los listados de objetivos, indicadores y planes. Se borró `/api/okr-kpi/dashboard` y `DashboardEstrategicoTab`.
  - Seis indicadores de cabecera, cada uno abre la lista filtrada.
  - Matriz "Indicadores por área": cada número abre Indicadores filtrado por área y estado; se puede exportar.
  - Cuatro listas de hasta 8 filas con su acción: Crear plan, Registrar valores, Actualizar avance y Ver error.
- **Componentes:** `Actualizado` en `@/components/ui`. El `Tooltip` se oculta con `display` en lugar de opacidad,
  porque un globo invisible ensanchaba la página en pantallas chicas.
- **Pruebas:** `tests-unit/tablero.test.ts` cubre la agregación, los períodos rápidos y el resumen. El script
  `scripts/test-regresion-proyectos-sin-presupuesto.ts` usa la ruta nueva.

---

## 15. Cambios de base de datos

Todos con la convención `prisma/sql/AAAAMMDD_nombre/{up,down}.sql + README.md`, probados ida y vuelta en una base
local, aplicados por una persona.

| Migración | Tipo | Contenido |
|---|---|---|
| `bi_proteccion_diccionario` (fase 0) | Datos | `UPDATE "DiccionarioCampo" SET "ejemploValor" = NULL` en columnas protegidas |
| `bi_datasets_v2` (fases 3–4) | Aditiva | Tabla `DatasetCategoria`; `Dataset`: `categoriaId`, `programacion` (jsonb), `programacionActiva`, `ejecucionTomadaEn`, `fallasConsecutivas`, `alertaEnviadaEn`, `eliminadoEn`, `eliminadoPorId`; `DatasetEjecucion`: `fechaFin`, `origen`, `usuarioNombre`, `kpiId`, `variables` (jsonb), `errorCodigo`, `errorDetalle` (jsonb), estado `en_curso`/`interrumpida`; tabla `DatasetSuscripcion` (datasetId o categoriaId, operatorId, canales, avisarRecuperacion, creadoPorId, activa). Relleno: `programacion` desde `frecuencia` + `horaEjecucion` |
| `bi_okr_v2` (fase 5, aplicada) | Aditiva | Tabla `AreaOrganizacional` (nombre, padreId, activa, orden) con relleno desde los `Okr.areaResponsable` existentes; `Okr`: `tipo`, `areaId`, `sectorId`, baja lógica; `Kpi`: baja lógica |
| `bi_kpi_v2` (fase 6, aplicada) | Aditiva | Tabla `KpiCategoria`; `Kpi`: `okrId` opcional, `areaId`, `sectorId`, `categoriaId`, `sentido`, `tipoValor`, `permiteCargaManual`; `KpiHistorico`: `periodo`, `periodoInicio`, `periodoFin`, `origen`, `estado`, `reemplazadoPorId`, `ejecucionId`, índice único parcial `(kpiId, periodo) WHERE estado = 'vigente'`. Relleno de área y sector (los del objetivo), `tipoValor`, `periodo` y vigencia; recalcula el cumplimiento (D1) y el avance (D2). `relleno.sql` después del merge |
| `bi_kpi_auto` (fase 8) | Aditiva | `Kpi`: `periodoCalculo`, `ultimaActualizacion`, `estadoActualizacion`, `errorActualizacion`, `recursos`; `Tarea.kpiRegistroId` |
| `bi_numeradores` | Datos | Series `OKR`, `KPI`, `DS` en `Numerador` para usar `siguienteNumero` [R5] |
| `bi_quitar_graficos` (fase 12) | Destructiva | `DROP TABLE "GraficoConfig"` después del código; `down.sql` la recrea con sus 4 registros |
| `bi_quitar_programacion_vieja` (fase 12) | Destructiva | `frecuencia`, `horaEjecucion`, `cronExpresion` de `Dataset` |

`ultimoResultado` se mantiene (es el caché que usan KPI y vista previa) pero se limita a las filas necesarias y
nunca sale en listados.

---

## 16. Cambios de API

Todas con Zod y `NextResponse.json` (regla de `AGENTS.md`), permisos con `exigirAcceso`/`puede`.

| Ruta | Cambio |
|---|---|
| `POST /api/datasets/validar` | Nueva: análisis, columnas protegidas, advertencias, EXPLAIN opcional |
| `POST /api/datasets/test`, `[id]/preview`, `[id]/ejecutar` | Transacción de solo lectura; ejecución con registro `en_curso` |
| `GET /api/datasets` | Filas livianas + categoría, programación descrita, última ejecución, suscripción propia |
| `GET /api/datasets/ejecuciones`, `GET /api/datasets/[id]/ejecuciones/[ejecucionId]` | Nuevas: historial global y detalle |
| `/api/datasets/categorias` (+`[id]`) | Nuevas: CRUD de categorías |
| `/api/datasets/[id]/suscripciones` | Nueva: seguir, dejar de seguir, agregar personas (con `datasets.gestionar`) |
| `POST /api/datasets/programacion/previsualizar` | Nueva: descripción y próximas 5 fechas |
| `GET /api/datasets/[id]/valores?columna=` | Nueva: valores distintos (máx. 100) para filtros del editor |
| `/api/cron/datasets` | Reescrita (§5.3) |
| `DELETE /api/okr-kpi/okr/[id]`, `DELETE /api/okr-kpi/kpi/[id]` (+ `POST …/restaurar`) | Nuevas, con `okr.eliminar` y motivo |
| `GET /api/okr-kpi/kpi` | Filas livianas, filtros por área, sector, categoría, responsable, tipo, estado, pendientes |
| `POST /api/okr-kpi/kpi/[id]/registros` | Reemplaza a `…/medicion` (que queda como alias): período, reemplazo explícito, rechazo de automáticos |
| `POST /api/okr-kpi/registros/lote` | Nueva: carga masiva transaccional con conflictos por fila e idempotencia |
| `GET /api/okr-kpi/registros` | Nueva: registros con filtros reales y paginación (reemplaza a la pestaña Historial) |
| `POST /api/okr-kpi/kpi/[id]/actualizar` | Reemplaza a `…/sincronizar`: actualiza un KPI automático, opcionalmente un período pasado |
| `GET /api/okr-kpi/resumen` | Reemplaza a `/api/okr-kpi/dashboard` |
| `/api/okr-kpi/planes-accion` | Alta desde desvío (`kpiRegistroId`), avance, cierre, eficacia |
| `/api/config/areas` | Nueva: catálogo de áreas y sectores. **Implementada en `/api/okr-kpi/areas` (fase 5)** |
| `GET /api/dashboard/resumen` | Reemplaza a `/api/dashboard/raw` |
| `/api/okr-kpi/graficos` | Se elimina (fase 12) |

---

## 17. Permisos

| Función | Nueva o cambio | Roles por defecto | Alcance |
|---|---|---|---|
| `okr.registrar` | Nueva: "Registrar valores de indicadores" | admin, supervisor, qa | Solo los KPI donde es responsable de carga. Con `okr.gestionar`, cualquiera |
| `okr.eliminar` | Nueva: "Eliminar objetivos e indicadores" | admin | Baja lógica y restauración |
| `okr.gestionar` | Se aclara: crear y editar objetivos, KPI, metas y planes; registrar cualquier KPI | sin cambios | — |
| `datasets.usar` | Se suma: seguirse a uno mismo | sin cambios | — |
| `datasets.gestionar` | Se suma: categorías, suscribir a otros, programación | sin cambios | — |

Una persona que solo es responsable de cargar indicadores (por ejemplo, un encargado con rol `operador`) puede
recibir, por excepción individual, la vista `/okr-kpi` y `okr.registrar`: verá "Mis indicadores" y la carga, sin
poder cambiar metas. Se actualiza `docs/CONTROL_ACCESOS.md`.

---

## 18. Librerías

Criterios del pedido: madurez, mantenimiento, documentación, compatibilidad con Next 15 / React 19, licencia,
rendimiento, accesibilidad, personalización. Datos del registro de npm al 18/12/2026.

| Necesidad | Recomendación | Última versión | Licencia | Por qué | Descartadas |
|---|---|---|---|---|---|
| Tablas | **`@tanstack/react-table`** | 9.3.1 (oct 2026) | MIT | Sin estilos propios (usa nuestros tokens), orden, agrupación, visibilidad, selección; ~15 kB. Se usa en 6 pantallas | AG Grid Community (pegar rangos y portapapeles son de la versión paga; estilos propios), Handsontable (licencia no comercial), Glide Data Grid (sin publicaciones desde feb 2024, sin React 19) |
| Editor SQL | **`@uiw/react-codemirror` + `@codemirror/lang-sql`** | 4.25.14 / 6.10.0 | MIT | Dialecto PostgreSQL, autocompletado con el esquema del diccionario, marcas de error en línea, liviano y usable en móvil. Reemplaza `react-simple-code-editor` + `prismjs` | Monaco (varios MB, workers a configurar en Next, mala experiencia móvil) |
| Análisis de SQL | **`node-sql-parser`** | 5.4.0 (ene 2026) | Apache-2.0 | SQL → árbol y árbol → SQL en cliente y servidor; lista de tablas y columnas para la protección (§2) y para pasar de SQL a visual (§6.4) | `libpg-query` (el analizador real de Postgres, pero WASM y solo servidor: se puede sumar luego si `node-sql-parser` rechaza sintaxis válida), `pgsql-ast-parser` (menos adopción) |
| Filtros del editor | ~~`react-querybuilder`~~ **Ninguna** (descartada en la fase 4b) | 8.29.3 (dic 2026) | MIT | Se recomendó por los grupos Y/O y la importación desde un `WHERE`. Al implementar se vio que solo resuelve el árbol de condiciones: la elección de columnas, los operadores de PostgreSQL, las variables y las zonas horarias había que escribirlos igual. El árbol propio está en `lib/datos/edicionVisual.ts` | `@react-awesome-query-builder` (última estable 2025, más pesado) |
| Programación | **Ninguna** (propio + `date-fns-tz`, ya instalado) | — | — | Ver §5.2 | `rrule`, `cron-parser` |
| Gráficos | **ECharts** (ya instalado) + tema propio | 6.1 | Apache-2.0 | Ya está, es completo; el problema era de estilo, no de librería | Recharts, Tremor (sin publicaciones desde ene 2025, React 18) |
| Diagrama de relaciones | **Ninguna por ahora** | — | — | El editor por pasos y las uniones sugeridas resuelven el problema. Si más adelante se quiere ver el modelo de datos como diagrama, `@xyflow/react` (MIT, 13.1, dic 2026) es la opción | — |
| Correo | **A decidir** (§20) | — | — | No hay nada instalado. Opciones: `resend` (API HTTP, MIT, requiere dominio verificado) o `nodemailer` con el SMTP de la empresa (MIT-0) | — |

Cuatro dependencias nuevas en total (más una de correo si se decide). `AGENTS.md` pide no agregarlas si se puede con
lo instalado: en los cuatro casos lo instalado no lo resuelve sin reescribir algo grande y frágil.

---

## 19. Plan de implementación (Etapa 3) y verificación (Etapa 4)

Orden ajustado por dependencias (ver auditoría §7). Cada fase termina con `npx tsc --noEmit`, el codemod del sistema
de diseño en 0, pruebas unitarias de la lógica pura y una prueba en navegador (Playwright) de los flujos de la fase.

| Fase | Contenido | Tamaño | Depende de |
|---|---|---|---|
| 0 | Seguridad y correcciones críticas (§2) | S | — |
| 1 | Componentes compartidos y tema de gráficos (§1) + dependencia de tablas | M | — |
| 2 | Diccionario (§3) | S | 0, 1 |
| 3 | Datasets: categorías, listado, historial, alertas internas y push (§4) + migración `bi_datasets_v2` | M | 0, 1 |
| 4a | Programación y nuevo cron (§5) + editor en página con CodeMirror y validación | M | 3 |
| 4b | Editor visual por pasos (§6.2–6.3) | L | 4a |
| 4c | Sincronización SQL → visual, campos calculados, HAVING, EXPLAIN (§6.4–6.5) | M | 4b |
| 5 | Catálogo de áreas, OKR en tabla, filtros, eliminación (§7, §8.5) + migración `bi_okr_v2` | M | 1 |
| 6 | KPI: cumplimiento por sentido, período, grilla, registrar, detalle, eliminación (§8) | L | 5 |
| 7 | Carga masiva (§9) | M | 6 |
| 8 | KPI automáticos (§10) | M | 4a, 6 |
| 9 | Objetivos de calidad (§11) | S | 6, 8 |
| 10 | Planes de acción (§13) | M | 6 |
| 11 | Tablero general, Resumen, reemplazo de los tres gráficos (§12, §14) | L | 1, 6, 10 |
| 12 | Limpieza: Gráficos, columnas viejas, ayuda (`scripts/seedHelpCenterAll.ts`), `CONTROL_ACCESOS.md`, `DESIGN_SYSTEM.md` | S | 11 |

Verificaciones por tema (Etapa 4):

| Tema | Cómo |
|---|---|
| Seguridad | Pruebas que intentan leer columnas protegidas (directo, `*`, alias, subconsulta, CTE), escribir, cambiar el `statement_timeout` y llamar funciones con efectos: todas rechazadas |
| Programaciones | Pruebas unitarias del motor (§5.2) y prueba del cron con dos llamadas simultáneas (no hay doble ejecución) |
| Ejecuciones e historial | Falla previa a ejecutar queda registrada; `en_curso` → `interrumpida` |
| Alertas | Una falla avisa una vez; la segunda corrida fallida no avisa; la recuperación avisa si se pidió |
| Cumplimiento | Tabla de casos por sentido y umbral; avance de OKR sin KPI con datos |
| Carga masiva | 30 filas en una transacción; conflicto simulado entre dos usuarios; reintento con la misma clave de idempotencia no duplica |
| KPI automáticos | Ejecución programada actualiza el KPI; carga manual rechazada; falla conserva el último valor |
| Permisos | Matriz de funciones nuevas por rol y por excepción individual, en API y pantalla |
| Integridad | Migraciones ida y vuelta con `prisma migrate diff` sin diferencias; relleno de períodos sobre una copia de los datos |
| Responsive | Capturas a 375, 768, 1280 y 1600 px de cada pantalla |
| Rendimiento | Tamaño de respuesta de `/api/datasets`, `/api/okr-kpi/kpi` y del tablero antes y después |

---

## 20. Decisiones que necesito

1. **Aprobar la fase 0** (toca datos sensibles y la ejecución de consultas). Y si se crea además el rol de solo
   lectura en Neon (lo tiene que hacer una persona con acceso al proyecto).
2. **Disparador del cron**: ¿hay un trabajo que llame a `/api/cron/datasets` en otra cuenta de cron-job.org? Si no,
   autorizar crearlo (cada 5 minutos) en la cuenta conectada. Aparte: el recordatorio que apunta a `localhost:3000`
   debería borrarse.
3. **Correo para alertas**: proveedor (Resend o SMTP propio) y de dónde salen las direcciones (`LegajoPersonal.email`
   o un campo nuevo en el usuario). Hasta entonces: avisos internos y push.
4. **KPI sin objetivo estratégico** (`okrId` opcional): ¿sí o no?
5. **Dependencias nuevas**: `@tanstack/react-table`, `@uiw/react-codemirror` + `@codemirror/lang-sql`,
   `node-sql-parser` (`react-querybuilder` se descartó en la fase 4b).
6. **Eliminación**: baja lógica siempre, con bloqueo si hay planes abiertos y función `okr.eliminar` solo para
   admin por defecto.
