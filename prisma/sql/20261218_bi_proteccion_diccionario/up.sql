-- Borra los valores de ejemplo guardados de tablas y columnas protegidas
-- (lib/datos/protegidos.ts). La sincronización del diccionario ya no los vuelve a guardar.
UPDATE "DiccionarioCampo" AS dc
SET "ejemploValor" = NULL
FROM "DiccionarioTabla" AS dt
WHERE dc."tablaId" = dt.id
  AND dc."ejemploValor" IS NOT NULL
  AND (
    dt."nombreTabla" IN ('_prisma_migrations', 'IdempotencyKey', 'QrTokenHistory', 'TicketAgenteToken', 'AiConversation', 'AiConversationMessage')
    OR (dt."nombreTabla", dc."nombreCampo") IN (
    ('Operator', 'pin'),
    ('Operator', 'dni'),
    ('Operator', 'primaryDeviceId'),
    ('ClientResponsable', 'passwordHash'),
    ('Project', 'publicToken'),
    ('Project', 'qrToken'),
    ('SystemSetting', 'companyQrToken'),
    ('DocumentPrint', 'token'),
    ('EppPublicShare', 'token'),
    ('OrdenServicioFirma', 'dni'),
    ('OrdenServicioFirma', 'firmaImagen'),
    ('MaterialDevolucion', 'firmaDelegacion'),
    ('EppDelivery', 'firmaManuscritaUrl'),
    ('LegajoPersonal', 'cuil'),
    ('LegajoPersonal', 'telefono'),
    ('LegajoPersonal', 'email'),
    ('LegajoPersonal', 'domicilio'),
    ('LegajoPersonal', 'obraSocial'),
    ('LegajoPersonal', 'grupoSanguineo'),
    ('LegajoPersonal', 'contactoEmergenciaNombre'),
    ('LegajoPersonal', 'contactoEmergenciaTelefono'),
    ('LegajoPersonal', 'contactoEmergenciaRelacion'),
    ('LegajoPersonal', 'observaciones'),
    ('DocumentoPersonal', 'archivoKey'),
    ('RegistroDesempeno', 'contenido'),
    ('RegistroDesempeno', 'analisis'),
    ('RegistroDesempeno', 'archivoKey'),
    ('Candidate', 'phone'),
    ('Candidate', 'whatsapp'),
    ('Candidate', 'email'),
    ('CandidateCV', 'fileUrl'),
    ('CandidateCV', 'parsedText'),
    ('CandidateAIAnalysis', 'rawAiResponse'),
    ('DiccionarioCampo', 'ejemploValor')
    )
  );
