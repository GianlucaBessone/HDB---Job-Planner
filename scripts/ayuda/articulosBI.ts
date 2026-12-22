/**
 * Artículos del Centro de ayuda de los módulos de datos e indicadores (rediseño de BI, fase 12).
 * Los usan `scripts/seedHelpCenterAll.ts` (carga completa) y `scripts/ayudaBI.ts` (actualiza solo estos, sin borrar
 * el resto). Cada pantalla abre el suyo desde el ícono de ayuda del encabezado (`helpSlug` de `ModuleHeader`).
 */

export interface ArticuloAyuda {
    slug: string;
    /** Slug de la categoría del Centro de ayuda. */
    categoria: 'gestion' | 'calidad' | 'administracion';
    title: string;
    description: string;
    content: string;
    objetivo: string;
    comoAcceder: string;
    buenasPracticas: string;
    roles: string[];
    relatedModules: string[];
    order: number;
    faqs: { question: string; answer: string; order: number }[];
}

const GESTION = ['admin', 'supervisor', 'qa'];

export const ARTICULOS_BI: ArticuloAyuda[] = [
    {
        slug: 'panel-analisis',
        categoria: 'gestion',
        title: 'Tablero general',
        description: 'Rendimiento de proyectos, órdenes de servicio, servicio al cliente y personas, con filtros por período.',
        content: `El **Tablero general** reúne en una pantalla los números de la operación. Cada pestaña responde a una pregunta:

### Pestañas
- **Proyectos**: TPI por proyecto y su tendencia, clasificación, estado de los proyectos, consumo crítico de horas, clientes con más proyectos, demoras por área del cliente y el consumo de horas de cada proyecto.
- **Órdenes de servicio**: facturación por mes, horas de mano de obra por orden y tiempos de cobro (de la firma al cobro y del cobro al pago).
- **Servicio al cliente**: NPS, su distribución y su evolución, a partir de las encuestas de servicio.
- **Personas**: el puntaje de cada persona en el mes (competencias, opinión del cliente, presentismo y cumplimiento de fichaje, con penalidades y bonos que se pueden activar) y su nivel.

### Cómo leerlo
- Arriba de cada pestaña están los indicadores principales del período; debajo, los gráficos. Pasá el mouse por una barra o un punto para ver el valor exacto.
- Los colores tienen significado: verde está dentro de lo esperado, ámbar pide atención y rojo está fuera de objetivo. El gris es información sin juicio.
- **Desde** y **Hasta** cambian el período de toda la pestaña. La marca "Actualizado" indica cuándo se calcularon los datos; el botón de actualizar los vuelve a pedir.
- Cada gráfico se puede descargar como imagen desde su menú.`,
        objetivo: 'Ver de un vistazo cómo viene la operación y detectar dónde hace falta actuar.',
        comoAcceder: 'Menú lateral -> Indicadores -> Tablero general.',
        buenasPracticas: '- Revisá el tablero con un período cerrado (el mes anterior) para comparar con los objetivos.\n- Cuando un número llame la atención, seguí el análisis en el módulo de origen (proyectos, órdenes, encuestas).',
        roles: GESTION,
        relatedModules: ['/dashboard'],
        order: 1,
        faqs: [
            {
                question: '¿Por qué no veo el tablero?',
                answer: 'Hace falta la función «Ver panel de análisis». Viene con los roles de administrador, supervisor y calidad, y un administrador puede darla como permiso especial desde Configuración.',
                order: 1,
            },
            {
                question: '¿Qué es el TPI?',
                answer: 'Es el índice de rendimiento de horas de un proyecto: horas estimadas sobre horas consumidas. Cerca de 1 está en lo previsto; por debajo de 0,95 el proyecto consume más horas de las estimadas.',
                order: 2,
            },
        ],
    },
    {
        slug: 'objetivos-indicadores',
        categoria: 'gestion',
        title: 'Objetivos e indicadores',
        description: 'Objetivos (OKR), indicadores (KPI), objetivos de calidad y planes de acción en un solo módulo.',
        content: `**Objetivos e indicadores** es donde cada área sigue lo que se propuso lograr y cómo lo mide.

### Pestañas
- **Resumen**: cómo vienen los objetivos y los indicadores, qué está atrasado y qué desvíos no tienen plan.
- **Objetivos**: los OKR con su avance, área, sector y responsable. Filtrá por tipo, área o estado, o mostrá solo los que piden atención.
- **Indicadores**: los KPI en una grilla compacta con el último valor, la meta, el cumplimiento y si falta registrar el período. Clic en una fila abre el detalle con la evolución y los registros.
- **Objetivos de calidad**: los indicadores marcados como objetivos del sistema de gestión (ISO 9001), con su política y su seguimiento.
- **Planes de acción**: las acciones para corregir desvíos o mejorar, con responsables, fechas, avance y verificación de eficacia.
- **Registros**: todos los valores registrados, con quién y cuándo los cargó.

### Indicadores manuales y automáticos
- Un indicador **manual** lo carga su responsable con **Registrar**, o junto con otros en la planilla **Registrar valores**.
- Un indicador **automático** toma el valor de un dataset (campo y agregación) en cada actualización programada. No acepta cargas manuales, salvo que su configuración lo permita. En el detalle se ve la última actualización y, si falló, el motivo.

### Desvíos y planes de acción
Cuando un valor queda fuera de la meta, el indicador muestra el desvío y ofrece **crear un plan de acción** ya vinculado a ese indicador y período. El plan se cierra cuando se completan sus acciones y se verifica que fue eficaz.`,
        objetivo: 'Administrar los objetivos de cada área y seguir sus indicadores con trazabilidad, de la medición a la acción correctiva.',
        comoAcceder: 'Menú lateral -> Indicadores -> Objetivos e indicadores.',
        buenasPracticas: '- Registrá los valores al cerrar cada período: la grilla marca los pendientes.\n- Todo desvío debería tener un plan de acción o una justificación.\n- Los filtros se recuerdan en cada pestaña: dejá elegida tu área para ver primero lo tuyo.',
        roles: GESTION,
        relatedModules: ['/okr-kpi'],
        order: 7,
        faqs: [
            {
                question: '¿Cómo elimino un objetivo o un indicador?',
                answer: 'Desde el menú de la fila, con la función «Eliminar objetivos e indicadores» (por defecto, solo administradores; se puede dar como permiso especial desde Configuración). La eliminación es lógica: los registros, planes y la auditoría se conservan, queda registrado quién lo eliminó y por qué, y se puede restaurar.',
                order: 1,
            },
            {
                question: '¿Por qué no puedo registrar un valor en un indicador?',
                answer: 'Puede ser automático (el valor lo trae su dataset) o puede que no tengas la función «Gestionar OKR y KPI». En el detalle del indicador se ve de dónde sale el valor.',
                order: 2,
            },
        ],
    },
    {
        slug: 'registrar-valores-indicadores',
        categoria: 'gestion',
        title: 'Registrar valores de indicadores',
        description: 'Carga de los valores del mes de varios indicadores a la vez, en una planilla.',
        content: `La planilla **Registrar valores** sirve para cargar de una vez los indicadores manuales de un período, sin abrir cada uno.

### Cómo se usa
1. Elegí el **mes**. La planilla muestra los indicadores manuales con un período para registrar en ese mes, con el último valor y la meta. Los períodos anteriores que quedaron sin cargar aparecen marcados como atrasados.
2. Filtrá por área, responsable, categoría u objetivo si tenés muchos.
3. Escribí los valores directamente en la columna de valor; **Enter** o la flecha hacia abajo pasan a la fila siguiente, como en una planilla de cálculo. Cada fila se valida mientras escribís.
4. **Guardar** registra todos los valores modificados en una sola operación. Cada fila muestra su resultado: si una tiene un error, esa no se guarda y el resto sí.

### Guardar y continuar más tarde
Mientras no guardes, lo escrito queda como borrador en este navegador, por mes. Si cerrás la pantalla y volvés, se recupera. **Descartar** borra el borrador.

Los indicadores automáticos no aparecen para cargar: su valor viene del dataset.`,
        objetivo: 'Reducir el tiempo de carga del cierre de mes cuando un responsable tiene muchos indicadores.',
        comoAcceder: 'Objetivos e indicadores -> Indicadores -> Registrar valores de indicadores.',
        buenasPracticas: '- Cargá los valores apenas cierre el período, así los desvíos se tratan a tiempo.\n- Agregá una observación cuando el valor tenga una explicación (paradas, cambios de criterio).',
        roles: GESTION,
        relatedModules: ['/okr-kpi/registrar'],
        order: 8,
        faqs: [
            {
                question: '¿Qué pasa si registro un período que ya tenía valor?',
                answer: 'El valor nuevo reemplaza al anterior. El anterior no se borra: queda en Registros marcado como reemplazado, con quién lo había cargado. Si otra persona cargó ese período mientras tenías la planilla abierta, la fila pide confirmar el reemplazo.',
                order: 1,
            },
        ],
    },
    {
        slug: 'motor-datasets',
        categoria: 'administracion',
        title: 'Motor de datasets',
        description: 'Consultas guardadas que alimentan los indicadores automáticos y los objetivos de calidad.',
        content: `Un **dataset** es una consulta a la base de datos que se guarda con un nombre, se ejecuta a pedido o con una programación, y entrega datos a los indicadores automáticos.

### Listado
- Buscá por nombre o código, filtrá por categoría, estado, programación, responsable o los que seguís, y ordená por cualquier columna (por ejemplo, la última ejecución). "Agrupar por categoría" ordena el listado por grupos; el botón **Categorías** las crea y edita.
- Clic en una fila abre su panel con el **historial de ejecuciones** (fecha, duración, estado, filas, quién la inició y, si falló, el error explicado) y los **avisos de falla**.
- La pestaña **Ejecuciones** muestra las de todos los datasets.

### Editor
- **Modo visual**: elegí la tabla principal, uní tablas (el sistema sugiere las relaciones), agregá columnas, filtros, columnas calculadas, resúmenes y orden. El SQL generado se ve en todo momento.
- **Modo SQL**: escribí la consulta con autocompletado de tablas, columnas y variables. Se valida mientras escribís y avisa si la consulta puede ser costosa.
- **Probar** ejecuta la consulta con pocas filas y muestra **Filas**, **Perfil** de cada columna, **Gráfico** (las filas como barras, líneas o torta, sin guardar nada) y el SQL ejecutado.

### Programación
Una vez, cada cierta cantidad de horas, diaria (o de lunes a viernes), semanal con uno o varios días, o mensual (un día fijo, el último día o una regla como "último viernes" o "primer día hábil"), con fecha de inicio y de fin opcionales y zona horaria. La pantalla muestra la programación en palabras y las próximas fechas. Se puede pausar sin perderla.

### Avisos de falla
Seguí un dataset (o una categoría) para recibir un aviso cuando falle, un recordatorio cada 24 horas si sigue fallando y, si lo pedís, cuando se recupere.`,
        objetivo: 'Que los indicadores se actualicen solos con datos del sistema, con control de cada ejecución.',
        comoAcceder: 'Menú lateral -> Ajustes -> Motor de datasets.',
        buenasPracticas: '- Poné nombre y descripción claros: otras personas van a elegir el dataset desde un indicador.\n- Probá la consulta antes de guardar y filtrá por fecha con las variables del sistema (por ejemplo, inicio del mes).\n- Seguí los datasets que alimentan indicadores importantes.',
        roles: GESTION,
        relatedModules: ['/datasets'],
        order: 6,
        faqs: [
            {
                question: '¿Por qué no puedo eliminar un dataset?',
                answer: 'Porque lo usa algún indicador. El sistema lista cuáles: cambiales la fuente o desactivá el dataset. Eliminar es siempre una baja lógica y conserva el historial.',
                order: 1,
            },
            {
                question: '¿Puedo pasar una consulta escrita en SQL al modo visual?',
                answer: 'Sí, si usa lo que el constructor sabe representar. Si no, el sistema avisa qué partes no puede mostrar y la consulta sigue en modo SQL.',
                order: 2,
            },
        ],
    },
    {
        slug: 'diccionario-datos',
        categoria: 'administracion',
        title: 'Diccionario de datos',
        description: 'Tablas y campos de la base con sus tipos, descripciones y relaciones, y generación del SELECT.',
        content: `El **Diccionario de datos** describe la base para quien arma consultas y datasets.

### Qué muestra
- A la izquierda, las tablas. La búsqueda encuentra tablas por nombre o descripción y también por nombre de campo.
- Al abrir una tabla: sus campos con tipo legible (entero, texto, fecha y hora…), descripción, claves primarias y foráneas. Una clave foránea lleva a la tabla relacionada, y "Referenciada por" lista las tablas que apuntan a esta.
- Los campos se filtran por nombre, tipo o clave.

### Generar el SQL
Marcá los campos con las casillas: el contador muestra cuántos elegiste y abajo se arma el \`SELECT\` con la convención de esta base (nombres entre comillas dobles, porque distinguen mayúsculas). **Copiar** lo lleva al portapapeles y **Crear dataset** abre el editor de datasets con esa consulta, sin guardar nada todavía.

Los campos protegidos (contraseñas, datos sensibles) no se pueden seleccionar.`,
        objetivo: 'Encontrar rápido dónde está cada dato y armar consultas sin escribir nombres a mano.',
        comoAcceder: 'Menú lateral -> Ajustes -> Diccionario de datos.',
        buenasPracticas: '- Completá la descripción de las tablas y campos que uses en datasets.\n- Después de cambios en la base, un administrador debe usar Sincronizar.',
        roles: GESTION,
        relatedModules: ['/diccionario-datos'],
        order: 7,
        faqs: [],
    },
];
