# Carga única de horas

Las horas se cargan una sola vez, en el **Registro de horas**. La orden de trabajo (OT) las toma de ahí.

Antes se cargaban dos veces: cada persona en su registro y otra vez alguien en la OT. En producción, las 3 OT existentes tenían 537,5 h cargadas a mano y las mismas personas habían registrado 521 h en esas fechas.

## Cómo funciona

| Dónde | Qué cambia |
|---|---|
| **Registro de horas** | Si el proyecto tiene órdenes abiertas, hay que elegir en cuál se trabajó o «Sin orden de trabajo». Si no tiene, no se pregunta nada |
| **Orden de trabajo** | Las horas entran solas. Muestra las **registradas** y las que **se cobran**; para cobrar otra cantidad se escribe un motivo |
| **Orden de trabajo → Horas del registro** | Trae a la orden horas ya registradas, las quita o las marca sin orden, por persona o por día |
| **Orden de trabajo → Cobrar horas sin registro** | Para horas que no van a estar en el registro. Pide motivo y no suma costo |
| **Proyecto → Costos** | El costo sale de las horas registradas; lo que se cobra, de las órdenes. Lista cada orden, con sus materiales |
| **Generar orden de servicio** | Avisa si se cobran horas que la persona no registró en ese proyecto. No impide guardar |

## Reglas

- **Ajuste.** Es la diferencia entre lo que se cobra y lo registrado. Si después se registran más horas, se suman y el ajuste se mantiene.
- **Firma.** Al firmar el cliente, las horas del ciclo quedan marcadas como cobradas: no pasan al ciclo siguiente ni a otra orden, y no se pueden borrar. Quien gestiona horas puede corregir su cantidad: cambia el costo, no lo firmado.
- **Total distinto al visto.** Si el total de la orden cambió mientras el cliente la tenía abierta, la firma se rechaza y tiene que revisarla.
- **Esperando la firma.** Las horas de esa orden solo las cambia quien gestiona horas.
- **Una hora trabajada no se pierde.** Si la orden elegida ya se cerró (por ejemplo, se cargó sin conexión), las horas se guardan sin orden y se avisa.
- **Devoluciones.** No se cobran, ni en la OT ni como horas precargadas de una orden de servicio.
- **Proyectos con presupuesto.** Se cobra lo cotizado: los importes de las órdenes son informativos.
- **Horas sin orden elegida.** Se estiman a su valor hora, y el proyecto lo avisa. Las anteriores a la primera orden del proyecto no se reclaman.
- **Horas a mano sin vincular.** Si la misma persona tiene horas a mano en la orden y horas sin orden en el registro, se cuentan una sola vez.

## Permisos

No hay funciones nuevas. Cambiar las horas de una orden pide ser su responsable o tener **Editar horas de OT** (administradores y supervisores). Antes, cualquiera podía agregar horas nuevas a una orden: ahora cada persona las carga en su registro.

El cliente no ve las horas registradas ni los motivos de los ajustes.

## Beneficios

- Se termina la doble carga y sus errores de copia.
- Se ven las horas trabajadas que todavía no se cobraron.
- El margen de los proyectos con órdenes compara lo cobrado con lo trabajado, en lugar de una estimación. También incluye los materiales de las órdenes, que antes no estaban.
- Ninguna hora se cobra dos veces entre ciclos u órdenes.

## Desventajas y límites

- **Un dato más al cargar horas**, y si se elige mal la orden hay que corregirlo.
- **Las órdenes que ya existen necesitan una revisión, una vez:** traer sus horas del registro.
- **Las horas extra se cobran en la orden como una hora común**, igual que antes. La orden muestra cuántas son, para ajustarlas si corresponde. Fuera de una orden, la estimación las cuenta dobles.
- **Las órdenes de servicio siguen con su carga propia:** solo se agrega el aviso.

## Para empezar a usarla

1. Aplicar la migración `prisma/sql/20261228_ot_horas_registro`. **Tiene que ir antes que el código.**
2. Mergear el PR.
3. En cada OT existente, abrir **Horas del registro**, elegir las horas que le corresponden y dejar marcado «Reemplazar las horas cargadas a mano».
4. Revisar las horas sin orden del proyecto: traerlas a una orden o marcarlas sin orden.

## Pruebas

- `tests-unit/horasOt.test.ts`: ajuste, venta sin contar dos veces y aviso de órdenes de servicio.
- `scripts/test-ot-horas-registro.ts`: carga, cambio de orden, permisos, firma parcial y total, horas a mano, costos y cargas simultáneas, llamando a las rutas reales.
