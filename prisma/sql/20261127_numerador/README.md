# Migración: numerador común de documentos

Auditoría, P41 "Numeración común de documentos". Crea la tabla `Numerador` (una fila por serie y año) que usa
`lib/numeracion.ts` para todos los documentos: OT, proyectos, OS, informes técnicos, presupuestos, pliegos, ventas,
remitos, cotizaciones, comprobantes de cuenta corriente, movimientos y operaciones de stock, conteos, órdenes de
compra, recepciones, actas de EPP, tickets, viajes, acciones de mejora, no conformidades, riesgos y oportunidades.

- **Aditiva: primero la base, después el código.** No toca tablas existentes.
- La tabla arranca vacía. La primera vez que el código pide un número de una serie en un año, la fila se crea con lo
  ya emitido: el mayor número guardado en los documentos de esa serie y año, y el valor del contador anterior
  (`OtCounter`, `VentaCounter`, `InventarioCounter`…). La secuencia sigue sin saltos ni choques.
- Los contadores anteriores (`OtCounter`, `InventarioCounter`, `VentaCounter`, `RemitoEntregaCounter`,
  `CuentaCorrienteCounter`, `CotizacionCounter`, `TicketCounter`, `ViajeCounter`, `PresupuestoServicioCounter`) dejan
  de usarse; se pueden borrar en una limpieza posterior.
- `down.sql` borra la tabla (primero volver el código).

## Despliegue

> **Estado: aplicada en producción el 30/11/2026**, antes del merge. Tabla creada (vacía). Verificado antes: en las 24 series, el contador anterior coincide con el mayor número emitido.


1. `psql "$DATABASE_URL" -f prisma/sql/20261127_numerador/up.sql`
2. Mergear el PR.
