/**
 * Datos que los datasets no pueden leer.
 *
 * Los datasets ejecutan SQL escrito por usuarios con `datasets.usar`. Esta lista
 * marca credenciales, tokens, firmas y datos personales que no deben salir por
 * ahí aunque la consulta sea de solo lectura. La usan:
 * - `lib/datos/analizarSQL.ts`: rechaza consultas que los lean.
 * - `lib/diccionarioDatos.ts`: no guarda valores de ejemplo de estas columnas.
 * - El diccionario y el constructor visual: las muestran como protegidas.
 *
 * Los nombres son los de PostgreSQL (los modelos de Prisma no usan @@map).
 * Al agregar una columna con un secreto o un dato personal, sumala acá.
 */

/** Tablas que no se pueden consultar en ningún caso. */
export const TABLAS_PROTEGIDAS: Record<string, string> = {
    _prisma_migrations: 'tabla interna de migraciones',
    IdempotencyKey: 'tabla interna',
    QrTokenHistory: 'historial de tokens QR',
    TicketAgenteToken: 'tokens de agentes',
    CostoHoraCategoria: 'costo de mano de obra (información de sueldos)',
    OperadorCondicion: 'costo de mano de obra (información de sueldos)',
    AiConversation: 'conversaciones privadas con el asistente',
    AiConversationMessage: 'conversaciones privadas con el asistente',
};

/** Columnas protegidas por tabla, con el motivo que se le muestra al usuario. */
export const COLUMNAS_PROTEGIDAS: Record<string, Record<string, string>> = {
    Operator: {
        pin: 'credencial de acceso',
        dni: 'dato personal',
        primaryDeviceId: 'identificador del dispositivo de fichaje',
    },
    ClientResponsable: {
        passwordHash: 'credencial del portal de clientes',
    },
    Project: {
        publicToken: 'token de acceso público',
        qrToken: 'token de validación QR',
    },
    SystemSetting: {
        companyQrToken: 'token QR de la empresa',
    },
    DocumentPrint: {
        token: 'token de validación de copia impresa',
    },
    EppPublicShare: {
        token: 'token de acceso público',
    },
    OrdenServicioFirma: {
        dni: 'dato personal',
        firmaImagen: 'firma manuscrita',
    },
    MaterialDevolucion: {
        firmaDelegacion: 'firma manuscrita',
    },
    EppDelivery: {
        firmaManuscritaUrl: 'firma manuscrita',
    },
    LegajoPersonal: {
        cuil: 'dato personal',
        telefono: 'dato personal',
        email: 'dato personal',
        domicilio: 'dato personal',
        obraSocial: 'dato de salud',
        grupoSanguineo: 'dato de salud',
        contactoEmergenciaNombre: 'dato personal',
        contactoEmergenciaTelefono: 'dato personal',
        contactoEmergenciaRelacion: 'dato personal',
        observaciones: 'nota de RRHH',
    },
    DocumentoPersonal: {
        archivoKey: 'archivo del legajo',
    },
    RegistroDesempeno: {
        contenido: 'contenido de un informe de desempeño',
        analisis: 'análisis de desempeño',
        archivoKey: 'archivo del legajo',
    },
    Candidate: {
        phone: 'dato personal',
        whatsapp: 'dato personal',
        email: 'dato personal',
    },
    CandidateCV: {
        fileUrl: 'archivo de CV',
        parsedText: 'contenido de CV',
    },
    CandidateAIAnalysis: {
        rawAiResponse: 'respuesta completa del análisis',
    },
    // Puede guardar valores de ejemplo anteriores a esta protección.
    DiccionarioCampo: {
        ejemploValor: 'valor de ejemplo del diccionario',
    },
};

/**
 * Funciones que no se pueden llamar desde un dataset: ejecutan SQL arbitrario
 * desde un texto, leen archivos o el estado del servidor, cambian la sesión
 * (por ejemplo, el límite de tiempo) o tienen efectos.
 */
export const FUNCIONES_BLOQUEADAS = new Set([
    'set_config',
    'current_query',
    'nextval', 'setval', 'currval', 'lastval',
    'ts_stat', 'ts_rewrite',
    'query_to_xml', 'query_to_xmlschema', 'query_to_xml_and_xmlschema',
    'table_to_xml', 'table_to_xmlschema', 'table_to_xml_and_xmlschema',
    'cursor_to_xml', 'cursor_to_xmlschema',
    'schema_to_xml', 'schema_to_xmlschema', 'schema_to_xml_and_xmlschema',
    'database_to_xml', 'database_to_xmlschema', 'database_to_xml_and_xmlschema',
    'txid_current', 'txid_current_if_assigned',
]);

/** Prefijos de funciones bloqueadas (administración, archivos, objetos grandes, extensiones). */
export const PREFIJOS_FUNCIONES_BLOQUEADAS = ['pg_', 'lo_', 'dblink', 'brin_', 'gin_', 'binary_upgrade_'];

/** Funciones con prefijo bloqueado que son inofensivas y útiles en consultas. */
export const FUNCIONES_PERMITIDAS = new Set(['pg_typeof']);

export function motivoTablaProtegida(tabla: string): string | null {
    return TABLAS_PROTEGIDAS[tabla] ?? null;
}

export function columnasProtegidasDe(tabla: string): Record<string, string> | null {
    return COLUMNAS_PROTEGIDAS[tabla] ?? null;
}

export function esColumnaProtegida(tabla: string, columna: string): boolean {
    return !!COLUMNAS_PROTEGIDAS[tabla]?.[columna];
}

export function motivoColumnaProtegida(tabla: string, columna: string): string | null {
    return COLUMNAS_PROTEGIDAS[tabla]?.[columna] ?? null;
}

export function esFuncionBloqueada(nombre: string): boolean {
    const n = nombre.toLowerCase();
    if (FUNCIONES_PERMITIDAS.has(n)) return false;
    if (FUNCIONES_BLOQUEADAS.has(n)) return true;
    return PREFIJOS_FUNCIONES_BLOQUEADAS.some(p => n.startsWith(p));
}
