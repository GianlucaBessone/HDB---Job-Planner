# Migración: vencimiento de certificados externos

Calendario único de vencimientos (pendiente de la auditoría). Agrega `ExternalCertificate.fechaVencimiento`
(YYYY-MM-DD, opcional): la carga quien sube o edita el certificado, o la lee la IA al analizarlo. Los certificados no
rechazados con fecha aparecen en Vencimientos.

- **Aditiva: primero la base, después el código.** Los certificados existentes quedan sin fecha (no vencen).
- `down.sql` quita la columna (primero volver el código).

## Despliegue

> **Estado: aplicada en producción el 02/12/2026**, antes del merge. Columna creada; 4 certificados, todos sin fecha.

1. `psql "$DATABASE_URL" -f prisma/sql/20261202_certificado_vencimiento/up.sql`
2. Mergear el PR.
