# Fase 5: facturas de proveedores

## Qué cambió

Las facturas ya se cargaban en Gastos y facturas, pero no se sabía de qué proyecto eran. Ahora cada una se asigna a uno o varios, y se compara con lo que ya estaba cargado.

| Dónde | Qué se hace |
|---|---|
| **Gastos y facturas → Asignar a proyectos** | Ver las facturas sin asignar, repartirlas y marcar varias juntas como gasto general |
| **Proyecto → Costos → Facturas de proveedores** | Ver las del proyecto, asignar otra y corregir un costo con lo facturado |
| **Rentabilidad de proyectos** | Ver cuántas facturas faltan asignar y qué proyectos tienen diferencias |

## Cómo se evita sumar dos veces

Cada parte de una factura hace una sola cosa. Se elige en un único campo, y la base no admite dos a la vez.

| Es | Efecto en el proyecto |
|---|---|
| **Un costo nuevo:** nadie lo había cargado | Suma al costo, en el rubro elegido |
| **Algo ya cargado:** un alquiler, un viaje o los materiales usados | **No suma.** Se compara y muestra la diferencia |
| **Un gasto general:** luz, impuestos | No va a ningún proyecto y deja de figurar como pendiente |

El sistema propone la coincidencia: primero por número de comprobante, después por orden de compra y por último por proveedor. Si se suma como costo nuevo algo que se parece a lo cargado, avisa al asignar y también después, en el proyecto.

## Diferencias

- **Se facturó de más:** el costo real es mayor. "Usar lo facturado" corrige el costo cargado sin cambiar la cantidad.
- **Se facturó de menos:** falta una factura o se cargó de más.
- **Facturado en parte:** normal en un alquiler en curso, un viaje o los materiales. No es un aviso.
- Hasta 1 % de diferencia se toma como coincidencia.

## Qué importe se usa

El total menos el IVA y las percepciones. Se parte del total porque los netos están cargados de formas distintas según cómo entró la factura. En las facturas B y C el IVA no se recupera, así que cuenta el total. Una nota de crédito resta.

## Permisos

No hay funciones nuevas. Ver las facturas pide **Ver gastos y facturas**; asignarlas, además, **Cargar costos reales de proyectos**. Por defecto asignan administradores y supervisores; QA solo las ve.

Una factura asignada no se puede eliminar, ni tampoco un costo que tiene una factura, hasta quitar la asignación.

## Beneficios

- El costo de alquileres y subcontratos deja de ser una estimación: queda confirmado con la factura.
- Aparecen los costos que se facturaron y nadie cargó, el principal límite de las fases 2 y 4.
- Se detecta si un proveedor cobró más de lo acordado.
- No se vuelve a cargar nada: se usan las facturas que ya están.

## Desventajas y límites

- **Es un paso más:** alguien tiene que asignar cada factura. Se puede hacer una vez por semana.
- **Una factura que nunca se cargó en Gastos y facturas sigue sin verse.**
- **Los materiales se comparan en total, no uno por uno.** Una compra puede ir al stock y usarse en varios proyectos.
- **Los gastos de viaje se suman como están en el ticket,** que puede tener IVA. Contra una factura A puede verse una diferencia que es solo el IVA.
- **Las facturas en otra moneda no se asignan.** Hay que cargar el costo a mano, en pesos.
- Los gastos generales quedan identificados, pero no se reparten entre proyectos.

## Para empezar a usarla

1. Mergear el PR. La migración `prisma/sql/20261228_facturas_proyecto` ya está aplicada en producción.
2. Marcar juntas las que son gastos generales. Al 28/12/2026 hay 63 facturas cargadas.
3. Asignar las de proyectos activos.
4. Revisar las diferencias en Proyecto → Costos.

## Pruebas

- `tests-unit/facturasCostos.test.ts`: importe, comparación, coincidencias y repetidas.
- `scripts/test-facturas-proyecto.ts`: permisos, reparto, notas de crédito, guardado simultáneo, borrados y mismos números que el panel.
- Sin la migración, los costos, el panel y el borrado de facturas funcionan igual; lo nuevo avisa que falta actualizar la base.
