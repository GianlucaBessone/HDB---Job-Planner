# Rediseño de Datos, BI, Objetivos e Indicadores — Etapa 1: auditoría y diagnóstico

Fecha: 18/12/2026. Alcance: Diccionario de datos, Motor de datasets (editor, ejecuciones, programación), Objetivos e
indicadores (OKR, KPI, objetivos de calidad, gráficos, planes de acción, historial, tablero estratégico) y Tablero
general. Sin cambios de código: este documento solo describe lo que hay. La propuesta está en
[02-PROPUESTA.md](02-PROPUESTA.md).

Cómo se hizo: lectura completa de los modelos de Prisma involucrados, las rutas de API de estos módulos, el motor
(`lib/datasetEngine.ts`, `lib/okrKpiEngine.ts`, `lib/diccionarioDatos.ts`), las pantallas, los permisos
(`lib/permisos.ts`, `lib/viewAccess.ts`) y las migraciones `prisma/sql/2026112*`. Además se consultó (solo lectura)
la cuenta de cron-job.org conectada a esta sesión. No se consultó la base de producción: los conteos de datos que se
citan vienen de los README de las migraciones de noviembre.

---

## 1. Resumen ejecutivo

1. **Hay un riesgo de seguridad real que conviene corregir antes que cualquier rediseño.** Las consultas de los
   datasets corren con el usuario de la aplicación, con permisos completos sobre toda la base, y la única barrera
   es una expresión regular que busca palabras como `DELETE`. Cualquiera con `datasets.usar` (por defecto admin,
   supervisor y qa) puede leer `Operator.pin` (hash bcrypt de un PIN de 4 dígitos: se rompe por fuerza bruta en
   segundos), `ClientResponsable.passwordHash`, tokens de QR y de enlaces públicos, legajos, etc. El diccionario,
   además, **guarda un valor de ejemplo real de cada columna**, incluidas esas. Y `/api/dashboard/raw` manda al
   navegador la tabla `Operator` completa cada 60 segundos.
2. **La programación de datasets no funciona como se muestra.** En la cuenta de cron-job.org conectada no hay
   ningún trabajo que llame a `/api/cron/datasets` (hay que confirmarlo, ver §4.3). Aunque lo hubiera, la próxima
   ejecución se calcula en UTC ignorando la zona horaria guardada, "Semanal" siempre cae en domingo y tiene un error
   que, los domingos, re-ejecuta el dataset en cada llamada del cron.
3. **Los KPI "automáticos" no son automáticos.** Solo se actualizan cuando alguien aprieta "Sincronizar". Ninguna
   ejecución programada actualiza KPI.
4. **Los planes de acción de KPI no se pueden crear desde ninguna pantalla.** La API existe, pero no hay botón que la
   llame. La pestaña solo permite editar planes que no hay forma de dar de alta.
5. **El cálculo de cumplimiento asume siempre "más es mejor"** y no usa el mínimo aceptable cargado. Un indicador
   como "reclamos" o "accidentes" da resultados invertidos.
6. **No existe el concepto de período en las mediciones.** No se puede saber qué indicadores faltan registrar en
   noviembre, se pueden cargar dos valores para el mismo mes y el "último valor" depende de la fecha tipeada.
7. **"Gráficos" no aporta valor propio.** Su único consumidor son tres gráficos del Tablero general buscados por un
   código fijo (`GRF-DASH-001..003`) que, además, ignoran los filtros del tablero y ejecutan el dataset (escribiendo
   historial) cada vez que alguien abre la pantalla. Los mismos datos ya se calculan en el tablero. Se puede
   eliminar.
8. **La base visual es buena; las pantallas de BI no la usan.** El sistema de diseño (`components/ui`, tokens) está
   bien resuelto, pero estas vistas tienen modales propios, colores sueltos (un color de marca distinto por pestaña:
   esmeralda, índigo, violeta, naranja), tarjetas grandes y errores que se tragan en silencio.

---

## 2. Arquitectura actual

### 2.1 Mapa de módulos y dependencias

```
                         ┌─────────────────────────┐
                         │ Diccionario de datos    │  DiccionarioTabla, DiccionarioCampo
                         │ /diccionario-datos      │  (sincroniza information_schema)
                         └───────────┬─────────────┘
                                     │ metadatos de tablas y campos
                                     ▼
┌──────────────┐  llama c/ token  ┌─────────────────────────┐
│ cron-job.org │ ───────────────▶ │ Motor de datasets       │  Dataset, DatasetEjecucion
│ (externo)    │ /api/cron/       │ /datasets               │  lib/datasetEngine.ts
└──────────────┘  datasets        └──┬──────────────┬───────┘
                                     │ datasetId    │ datasetId
                                     ▼              ▼
              ┌──────────────────────────┐   ┌───────────────────┐
              │ KPI (Kpi, KpiHistorico)  │   │ Gráficos          │  GraficoConfig
              │ esSgi = objetivo calidad │   │ (pestaña OKR)     │
              └──┬────────────┬──────────┘   └─────────┬─────────┘
                 │ okrId      │ kpiId                  │ código fijo GRF-DASH-00x
                 ▼            ▼                        ▼
           ┌─────────┐  ┌────────────────────┐   ┌───────────────────────────┐
           │ OKR     │  │ Planes de acción = │   │ Tablero general /dashboard│
           │ (Okr)   │  │ Tarea con kpiId    │   │ (+ /api/dashboard/raw)    │
           └─────────┘  │ → "Mis tareas"     │   └───────────────────────────┘
                        └────────────────────┘
```

### 2.2 Modelos de datos

| Modelo | Uso | Observaciones |
|---|---|---|
| `DiccionarioTabla` / `DiccionarioCampo` | Metadatos de la base | PK/FK detectadas, descripción editable, `oculta`, `ejemploValor` (valor real de muestra) |
| `Dataset` | Consulta (SQL o visual), variables, programación, último resultado | `ultimoResultado` guarda hasta 10.000 filas en JSON dentro de la fila. `cronExpresion` no se usa. `frecuencia` + `horaEjecucion` es toda la programación |
| `DatasetEjecucion` | Historial | Sin estado "en ejecución", sin fin, sin origen (KPI, gráfico, manual), `usuarioId` sin nombre |
| `Okr` | Objetivo | `areaResponsable` es texto libre. Sin sector, sin baja lógica |
| `Kpi` | Indicador (y objetivo de calidad con `esSgi`) | `okrId` obligatorio. Sin área, sector, categoría ni sentido (mayor/menor es mejor). `tipoRegistro` Manual/Dataset |
| `KpiHistorico` | Mediciones | Solo `fechaMedicion`: sin período, sin origen, sin corrección. Inmutable (bien) |
| `GraficoConfig` | Configuración de gráficos | Sin vínculo con OKR ni KPI pese a la descripción de la pantalla |
| `Tarea` (`kpiId`, `causa`, `accionCorrectiva`, `porcentajeAvance`, `eficacia`) | Planes de acción de KPI (P31) | Modelo correcto y unificado con CAPA y "Mis tareas". Sin vínculo con la medición que originó el desvío |
| `AuditLog` | Auditoría | Se usa en todas las rutas de escritura |

Migraciones: el repositorio usa SQL manual en `prisma/sql/AAAAMMDD_nombre/{up,down}.sql + README.md`, aplicado por
una persona ("aditiva: primero la base, después el código"; "destructiva: primero el código"). La propuesta sigue
esa convención.

### 2.3 Endpoints

| Ruta | Métodos | Permiso | Observaciones |
|---|---|---|---|
| `/api/diccionario-datos` | GET, POST (sync) | `diccionario.ver` / `.editar` | La sincronización es N+1 (un `COUNT` y un `SELECT` de muestra por columna) |
| `/api/diccionario-datos/[tablaId]` (+ campos) | GET, PUT | ídem | Devuelve `ejemploValor` |
| `/api/datasets` | GET, POST | `datasets.usar` / `.gestionar` | El GET devuelve `ultimoResultado` de **todos** los datasets |
| `/api/datasets/[id]` | GET, PUT, DELETE | ídem | El PUT audita `oldValue`/`newValue` con `ultimoResultado` completo. El DELETE borra en cascada el historial |
| `/api/datasets/[id]/ejecutar` · `preview` · `historial` · `/test` | POST/GET | `datasets.usar` | — |
| `/api/cron/datasets` | GET | `CRON_SECRET` en la URL | Serie, sin bloqueo, sin presupuesto de tiempo |
| `/api/okr-kpi/okr` (+`[id]`) | GET, POST, PUT | `okr.ver` / `okr.gestionar` | Sin DELETE |
| `/api/okr-kpi/kpi` (+`[id]`) | GET, POST, PUT | ídem | El GET incluye `dataset: true` (con su `ultimoResultado`) por cada KPI. Sin DELETE |
| `/api/okr-kpi/kpi/[id]/medicion` | GET, POST | `okr.gestionar` para cargar | No distingue KPI manual de automático |
| `/api/okr-kpi/kpi/[id]/sincronizar` | POST | `okr.gestionar` | Ejecuta el dataset entero y registra la ejecución como "Manual" |
| `/api/okr-kpi/planes-accion` (+`[id]`) | GET, POST, PUT | `okr.ver` / `.gestionar` | El POST no tiene pantalla que lo use |
| `/api/okr-kpi/graficos` (+`[id]`) | GET, POST, PUT | ídem | — |
| `/api/okr-kpi/dashboard` | GET | `okr.ver` | Incluye `dataset: true` por KPI |
| `/api/dashboard/raw` | GET | `dashboard.ver` | `prisma.operator.findMany()` sin `select` (`app/api/dashboard/raw/route.ts:16`) |

### 2.4 Permisos

Funciones (`lib/permisos.ts`): `okr.ver`, `okr.gestionar` (admin, supervisor, qa), `datasets.usar` (admin,
supervisor, qa), `datasets.gestionar` (admin, supervisor), `diccionario.ver`, `diccionario.editar`,
`dashboard.ver`. Vistas (`lib/viewAccess.ts`): `/okr-kpi` y `/dashboard` en "Indicadores"; `/datasets` y
`/diccionario-datos` en "Ajustes". El modelo (rol por defecto + excepciones por persona desde Ajustes → Accesos)
es bueno y alcanza para todo lo pedido; faltan funciones más finas:

- Registrar valores exige `okr.gestionar`, que también permite crear, editar y cambiar metas. Un gerente que solo
  debería cargar sus indicadores necesita el permiso completo. `responsableCargaId` no se usa para autorizar.
- No hay función para eliminar (no hay eliminación).

---

## 3. Cómo funcionan hoy los datasets, sus ejecuciones y programaciones

1. **Definición.** Modo SQL (texto) o Visual (`definicionVisual` JSON que se compila a SQL con
   `construirSQLDesdeVisual`). Variables del sistema `{{FECHA_ACTUAL}}`, `{{INICIO_MES}}`, etc., y personalizadas
   con valor por defecto.
2. **Validación.** `validarSQL` quita comentarios y cadenas, rechaza `;` múltiples y palabras prohibidas, y exige
   que empiece con `SELECT` o `WITH`.
3. **Ejecución.** `ejecutarDataset` resuelve variables, agrega `LIMIT` si el texto no contiene "LIMIT", fija
   `SET statement_timeout`, corre `$queryRawUnsafe`, deduce tipos de la primera fila con datos, guarda el resultado
   en `Dataset.ultimoResultado`, crea un `DatasetEjecucion` y pone el dataset en `Activo` o `Error`.
4. **Programación.** El formulario ofrece Manual o Programada con frecuencia (Cada hora, Diario, Semanal, Mensual) y
   hora. `calcularProximaEjecucion` guarda `proximaEjecucion`. `/api/cron/datasets` ejecuta en serie los vencidos y
   recalcula la próxima.
5. **Consumo.** Un KPI con `tipoRegistro = Dataset` toma `campoValor` (escrito a mano) y una agregación al apretar
   "Sincronizar". Un gráfico ejecuta el dataset desde el navegador cada vez que se muestra.

---

## 4. Problemas detectados

Severidad: **P0** seguridad o datos incorrectos; **P1** funcionalidad rota o engañosa; **P2** usabilidad,
rendimiento o deuda.

### 4.1 Seguridad (P0)

| # | Problema | Dónde | Efecto |
|---|---|---|---|
| S1 | Las consultas de datasets corren con el usuario dueño de la base. La única barrera es una lista de palabras | `lib/datasetEngine.ts` `validarSQL`, `$queryRawUnsafe` | Lectura de cualquier columna: `Operator.pin` (bcrypt de 4 dígitos, 10.000 candidatos), `ClientResponsable.passwordHash`, tokens de QR, de impresión y de enlaces públicos de EPP, `SystemSetting.companyQrToken`, legajos, conversaciones de IA. Funciones con efectos (`pg_sleep`, `set_config`, `pg_advisory_lock`, `nextval`) no se bloquean |
| S2 | El diccionario guarda un **valor real** de cada columna no PK y lo devuelve por API | `lib/diccionarioDatos.ts:151` | Lo anterior, sin escribir SQL: alcanza con `diccionario.ver` |
| S3 | `SET statement_timeout` sobre el pool de conexiones, fuera de una transacción | `lib/datasetEngine.ts:344-348, 436-447` | El `SET`, la consulta y el `RESET` pueden ir por conexiones distintas: el límite puede no aplicarse, o quedar aplicado (o en 0) en otra conexión que usa el resto del sistema |
| S4 | `/api/dashboard/raw` devuelve la tabla `Operator` completa, y todos los proyectos, planificaciones y OS con materiales, cada 60 s | `app/api/dashboard/raw/route.ts:16` | Hashes de PIN, DNI y datos personales en el navegador de cualquier usuario con `dashboard.ver` |

### 4.2 Datos incorrectos o engañosos (P0/P1)

| # | Problema | Dónde |
|---|---|---|
| D1 | Cumplimiento siempre "más es mejor". `valorMinimoAceptable` no se usa (el umbral de riesgo es 90 % fijo) y `valorMaximoEsperado` se usa como divisor del porcentaje: con objetivo 80 y máximo 120, un valor de 80 "cumple" pero muestra 66 % | `lib/okrKpiEngine.ts:28-48` |
| D2 | El avance del OKR promedia sobre todos los KPI activos pero solo suma los que tienen medición: un KPI sin datos cuenta como 0 % | `lib/okrKpiEngine.ts:76-81` |
| D3 | Sin período en `KpiHistorico`: duplicados en el mismo mes, imposible saber qué falta, "último valor" según la fecha tipeada | Modelo |
| D4 | Variables del sistema (`FECHA_ACTUAL`, `AYER`, `INICIO_MES`…) en la hora del servidor (UTC): entre las 21 y las 24 h de Argentina dan el día siguiente; el último día del mes a la noche, el mes siguiente | `lib/datasetEngine.ts:56` |
| D5 | `zonaHoraria` se guarda y se ignora; "06:00" se ejecuta a las 03:00 de Argentina | `calcularProximaEjecucion` |
| D6 | "Semanal" siempre apunta al domingo; si es domingo y ya pasó la hora, devuelve una fecha pasada y **el cron lo re-ejecuta en cada llamada durante todo el domingo** | `lib/datasetEngine.ts:587-588` |
| D7 | `LAST` devuelve la primera fila (comentario: "ya viene ordenado desc") | `lib/datasetEngine.ts:560` |
| D8 | El `LIMIT` se omite si el texto contiene "LIMIT" en cualquier lugar (p. ej. una columna `limiteRegistros`) | `lib/datasetEngine.ts:335, 422` |
| D9 | Gráficos del tablero: si no existen los registros `GRF-DASH-00x` muestran "Cargando…" para siempre | `app/dashboard/page.tsx:62-64` |
| D10 | Al menos 2 de las 5 plantillas SQL del editor usan columnas que no existen (`Fichada.horasNetas`, `OrdenServicio.numeroOS`/`proyectoId`) y fallan al probarlas | `app/datasets/DatasetFormModal.tsx:49, 90` |
| D11 | "Historial" de OKR muestra, sin filtro, solo las últimas 10 mediciones de cada KPI y lo presenta como el historial completo | `HistoricoTab.tsx` |

### 4.3 Funcionalidad incompleta o rota (P1)

| # | Problema |
|---|---|
| F1 | **Programación sin disparador.** En la cuenta de cron-job.org conectada hay 4 trabajos: 3 de "HDB Service" (otra aplicación) y un recordatorio de tarea del SGI que apunta a `https://localhost:3000/...` (creado desde un entorno local; va a fallar siempre). Ninguno llama a `/api/cron/datasets` ni a `/api/cron/reminders`. **A confirmar:** si el SGI de producción usa otra cuenta, el cron puede existir allí. `vercel.json` no declara crons |
| F2 | Ejecuciones programadas sin bloqueo: si una corrida tarda más que el intervalo del cron, se superpone. Todo en serie en una sola función (riesgo de exceder el tiempo máximo de Vercel). Sin reintentos |
| F3 | Fallas no registradas: si el dataset no tiene SQL, el SQL es inválido o la definición visual no compila, se lanza el error **antes** de crear el `DatasetEjecucion`. En una corrida programada, la falla no queda en ningún lado |
| F4 | Sin estado "en ejecución", sin hora de fin, sin origen (manual, programada, KPI, gráfico), sin nombre de quien la inició, sin detalle técnico del error (código de Postgres, posición) |
| F5 | Sin alertas ni suscripciones. No existe infraestructura de correo en el proyecto (ni `nodemailer` ni otro proveedor). Sí existen notificaciones internas (`Activity`) y push (OneSignal) |
| F6 | KPI "automáticos" solo por botón "Sincronizar". Ninguna ejecución programada actualiza KPI. La sincronización registra la ejecución como "Manual" y pisa el último resultado del dataset |
| F7 | Nada impide cargar a mano un valor en un KPI automático (la API de medición no mira `tipoRegistro`) |
| F8 | **Planes de acción: no hay alta.** `PlanesAccionTab` solo edita; `KpiTab` no tiene "Crear plan". El vacío dice "se crean desde KPIs en estado No Cumple", pero no hay tal botón |
| F9 | Sin eliminación de OKR ni KPI (ni lógica ni física). Datasets: borrado físico con historial en cascada, o "Inactivo" si tiene KPI; la auditoría solo registra el borrado físico |
| F10 | Gráficos dice "Definí gráficos para asociar a OKRs y KPIs", pero no hay asociación posible |
| F11 | El diccionario muestra "Última sincronización: Invalid Date" (lee `ultimaSincronizacion`, el campo es `ultimaActualizacion`) y no muestra a qué tabla apunta una clave foránea |
| F12 | El campo de un dataset para un KPI se escribe a mano ("Ej: cantidad_ventas"): un error de tipeo se descubre recién al sincronizar |

### 4.4 Rendimiento (P2)

| # | Problema |
|---|---|
| R1 | `GET /api/datasets`, `GET /api/okr-kpi/kpi` y `/api/okr-kpi/dashboard` devuelven `ultimoResultado` (hasta 10.000 filas) de cada dataset, también por cada KPI vinculado. La pantalla de KPI, además, pide `/api/datasets` solo para llenar un desplegable |
| R2 | La auditoría guarda el dataset completo con `ultimoResultado` en `oldValue` y `newValue` en cada edición (`app/api/datasets/[id]/route.ts:127`), y cada alta o edición de KPI guarda el dataset vinculado con su resultado |
| R3 | Cada vista del Tablero general ejecuta tres datasets (escribe tres `DatasetEjecucion` y tres auditorías) |
| R4 | El tablero general baja todos los proyectos, operadores, planificaciones y OS, y agrega en el navegador; refresca cada 60 s |
| R5 | Códigos `OKR-/KPI-/DS-/GRF-` calculados leyendo todos los códigos y tomando el máximo: dos altas simultáneas pueden chocar. El proyecto ya tiene `siguienteNumero` atómico (`lib/numeracion.ts`) |
| R6 | `lib/datasetEngine.ts` (que importa Prisma) se importa desde componentes de cliente (`DatasetFormModal.tsx:17`, `VisualBuilder.tsx:5`) para compilar el SQL visual |

### 4.5 Usabilidad y diseño (P2)

- **Inconsistencia visual.** Cada pestaña de Objetivos e indicadores tiene su propio color de marca (spinner y
  botón esmeralda en OKR, índigo en KPI, violeta en Gráficos, naranja en Planes). Modales escritos a mano en lugar
  de `Dialog`; colores `slate/indigo/emerald` sueltos; títulos `h2 text-xl` que compiten con el `h1`.
- **Errores silenciosos.** Guardar OKR, KPI, medición, gráfico o plan con error no muestra nada (`console.error`).
  Valor objetivo `0` deshabilita "Crear KPI" (`!form.valorObjetivo`). La fecha por defecto de la medición es la de
  UTC.
- **Tarjetas en lugar de tablas.** OKR en grilla de 3 tarjetas, KPI en lista de tarjetas altas (con un
  mini-gráfico de ECharts por fila), datasets en tarjetas de 2 columnas con un bloque de información interno y
  métricas en 4 tarjetas grandes. Con decenas de elementos no se puede comparar ni ordenar.
- **Filtros mínimos.** KPI: solo por OKR. Datasets: pestañas tipo "pastilla" (SQL/Visual/Activos…) y búsqueda; sin
  categorías ni orden. OKR: ninguno.
- **Editor de datasets.** Modal a pantalla completa de 1.241 líneas más un constructor visual de 715: secciones
  apiladas de formulario (tabla principal, relaciones, campos, filtros, orden). Las uniones se arman a mano aunque el
  diccionario conoce las claves foráneas; no hay campos calculados, ni `HAVING`, ni alias de tabla (no se puede unir
  una tabla consigo misma), ni grupos `Y/O`; si hay una agregación, el `GROUP BY` se arma solo e ignora el manual. El
  editor SQL (`react-simple-code-editor` + Prism) no autocompleta ni marca errores en línea. El modo SQL y el
  visual no se sincronizan.
- **Tablero general.** Paneles `rounded-3xl` con sombra, títulos `text-lg` con ícono de color por panel, `gap-6` y
  `mb-6` en todos lados, globos oscuros de "¿Qué mide? / ¿Para qué sirve?", gráficos de 224–280 px. Es la estética
  que el pedido describe como "generada por IA".

---

## 5. Evaluación por perfil

| Perfil | Hoy | Lo que más le duele |
|---|---|---|
| **Administrador del sistema** | Ve todo, pero no sabe si las programaciones corrieron ni recibe avisos | Riesgo S1–S4; no hay forma de ver fallas de todos los datasets juntas; permisos de OKR "todo o nada" |
| **Responsable de BI / sistemas** | Crea datasets en un modal, prueba, programa | Constructor visual lento y limitado; sin autocompletado; uniones a mano; programación de 4 opciones que además no se cumple; historial dataset por dataset; sin categorías para ordenar decenas de datasets |
| **Gerente de área** | Si tiene `okr.gestionar`, entra a la pestaña KPI | No puede filtrar por su área; abre un formulario por indicador; no sabe cuáles le faltan del mes; para cargar valores necesita el permiso de editar metas; no puede crear un plan de acción |
| **Responsable de calidad** | Objetivos de calidad = KPI marcados `esSgi` (decisión P30, correcta) | Mismo formulario que un KPI común, sin los datos que pide ISO 9001 §6.2.2 (recursos, cuándo, cómo se evalúa); campo del dataset a mano; planes sin alta ni verificación de eficacia; historial incompleto |
| **Usuario operativo** | No ve estos módulos (correcto) | Si le asignan un plan, lo ve en "Mis tareas" (bien). Si fuera responsable de cargar un indicador, hoy no podría sin acceso a toda la vista |

---

## 6. Conservar, mejorar, reemplazar, eliminar

| Decisión | Qué |
|---|---|
| **Conservar** | Diccionario de datos (sincronización, descripciones, tablas ocultas). Modelo `Dataset` + `DatasetEjecucion` (se extiende). Variables del sistema (se corrigen y amplían). Jerarquía OKR → KPI → mediciones inmutables. Objetivo de calidad como KPI `esSgi` (P30). Planes de acción como `Tarea` con origen (P31): ya aparecen en "Mis tareas", tienen recordatorios y comentarios. Modelo de permisos por función. ECharts. Sistema de diseño y `components/ui` |
| **Mejorar** | Ejecución de datasets (segura, trazable, con bloqueo). Historial. Listado de datasets. Cálculo de cumplimiento. Formularios de OKR, KPI y objetivos de calidad. Diccionario (selección de campos y SQL, navegación por relaciones) |
| **Reemplazar** | Constructor visual → editor por pasos con sugerencias de uniones. Editor SQL → CodeMirror 6 con autocompletado del diccionario. Modal del editor → página propia. Programación → modelo de programación completo con zona horaria. Tablero estratégico → "Resumen" compacto. Tarjetas de OKR, KPI y datasets → tablas. `/api/dashboard/raw` → endpoint de resumen agregado en el servidor |
| **Eliminar** | Pestaña y API de Gráficos, `DynamicChart` y (en una segunda etapa, con la base verificada) `GraficoConfig`. Las plantillas SQL rotas. La pestaña "Historial" tal como está (pasa a "Registros", con filtros reales). `cronExpresion` (nunca se usó) |

---

## 7. Dependencias técnicas que condicionan el orden

1. **Seguridad primero.** El editor nuevo va a facilitar escribir consultas; antes hay que cerrar S1–S3.
2. **Gráficos ↔ Tablero general.** Gráficos no se puede borrar hasta que el tablero deje de usar `GRF-DASH-00x`.
   Los datos ya existen en `useDashboardAggregation` (TPI por proyecto, clasificación, balance de horas).
3. **Período de KPI ↔ carga masiva, pendientes, KPI automáticos y planes.** Las cuatro cosas necesitan saber "a qué
   período corresponde un valor". Es el cambio de modelo más importante del lado de indicadores.
4. **Catálogo de áreas y sectores.** No existe en el sistema (solo textos libres en `Okr.areaResponsable`,
   `ControlledDocument.area`, `ClientDelay.area`). Los filtros por área y sector lo necesitan.
5. **Disparador del cron.** Toda la programación (datasets y KPI automáticos) depende de que algo llame a
   `/api/cron/datasets` con regularidad.
6. **Correo.** Las alertas por e-mail necesitan elegir un proveedor y de dónde salen las direcciones (`Operator` no
   tiene e-mail; `LegajoPersonal` sí).
7. **Sin ejecutor de pruebas unitarias.** Solo hay Playwright. Node 22 del entorno permite `node --test` con
   `--experimental-strip-types` para probar la lógica pura (programación, cumplimiento, compilador SQL) sin agregar
   dependencias.
