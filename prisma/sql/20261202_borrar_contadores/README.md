# Migración: borrar los contadores viejos

Limpieza de P41. Los nueve contadores por documento (`OtCounter`, `InventarioCounter`, `VentaCounter`,
`RemitoEntregaCounter`, `CuentaCorrienteCounter`, `CotizacionCounter`, `TicketCounter`, `ViajeCounter`,
`PresupuestoServicioCounter`) quedaron sin uso desde el numerador común (`Numerador`, `lib/numeracion.ts`).

`up.sql`:
1. Pasa al numerador lo que tenía cada contador, sin bajar ningún valor que el numerador ya esté usando
   (`GREATEST`). Las recepciones de compra (`InventarioCounter` "REC") no pasan: usan el prefijo RCP desde P41.
2. Borra las nueve tablas.

`down.sql` las vuelve a crear y recupera los valores desde el numerador.

**Destructiva: primero el código, después la base.** El código anterior a este cambio todavía lee estas tablas cuando
una serie arranca en el año; por eso se aplica **después** de mergear y de que el deploy esté listo. El código nuevo
ya no las nombra (también se quitó la creación automática de `CuentaCorrienteCounter` y `CotizacionCounter`).

## Despliegue

1. Mergear el PR y esperar el deploy.
2. `psql "$DATABASE_URL" -f prisma/sql/20261202_borrar_contadores/up.sql`
