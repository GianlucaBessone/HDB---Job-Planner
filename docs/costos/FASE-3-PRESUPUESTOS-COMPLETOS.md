# Fase 3: presupuestos completos

## Qué cambió

Los presupuestos cotizaban solo mano de obra y materiales, así que un elevador o un viaje siempre aparecían como margen perdido. Ahora se cotizan, y se ve el margen esperado antes de enviar.

| Pantalla | Qué se hace |
|---|---|
| Presupuesto → Vehículos, alquileres y viáticos | Agregar del listado de vehículos y equipos, calcular un viaje o escribir otro ítem |
| Presupuesto → Costo previsto | Ver el costo por rubro y el margen esperado. Es interno: no sale en el documento |
| Documento y PDF | Sección "Equipos, traslados y servicios" |
| Proyecto → Costos → Resumen por rubro | Cotizado, costo previsto, costo real, desvío y margen |
| Proyecto → Costos → Presupuestado vs. real | Costo previsto al lado del real |

## De dónde sale el costo previsto

| Rubro | Origen |
|---|---|
| Mano de obra | Horas × costo de la posición, con el recargo del cliente. Si la posición no tiene costo, el promedio de los costos propios de su gente |
| Materiales | Cantidad × costo del proveedor en el catálogo |
| Vehículos y equipos | El costo del listado. Se puede cambiar en el presupuesto |
| Viajes y viáticos | Los valores de referencia de Viajes y viáticos |
| Subcontratos y otros | Se escriben a mano |

## Reglas

- **Costo y precio van separados.** "Precio = costo + %" calcula los precios de todas las líneas que tienen costo.
- **Con precio 0, la línea no aparece en el documento,** pero su costo cuenta en el margen. Sirve para lo que absorbe la empresa.
- **El costo previsto queda en la fecha de envío.** Un aumento posterior no lo cambia. En un borrador usa los costos de hoy.
- **La copia congelada del presupuesto aceptado guarda lo cotizado, nunca los costos.** Las copias anteriores se siguen verificando igual.
- **Sin costo no es $ 0:** el panel avisa cuántas horas, materiales o ítems faltan.
- **El proyecto avisa** los rubros previstos que todavía no tienen costo cargado.

**Permisos:** no hay funciones nuevas. La mano de obra prevista y el margen los ve quien puede ver costos de mano de obra (administradores). Un supervisor ve el resto. Quien arma presupuestos sin ver costos puede cotizar igual.

## Beneficios

- Se sabe si un trabajo deja margen antes de enviarlo.
- Los alquileres y viajes se cobran o, al menos, se decide no cobrarlos.
- En el proyecto se distingue un presupuesto corto de una obra que gastó de más.
- El aviso de lo previsto sin cargar cubre parte del límite de la fase 2: un alquiler cotizado ya no se olvida en silencio.

## Desventajas y límites

- **Necesita los costos por posición.** Sin ellos, el margen esperado parece mejor de lo que es.
- **Es un costo por posición, no por persona:** al cotizar no se sabe quién va a ir. Parte del desvío puede venir de ahí.
- **Los materiales escritos a mano no tienen costo previsto,** solo los del catálogo.
- **El recargo cargado en un proyecto no está en el previsto,** que usa el del cliente.
- **Cambiar un costo en el listado no actualiza los borradores.** La línea muestra el valor nuevo y se aplica con un clic.
- **Si se carga o corrige un costo con fecha anterior al envío, el previsto de mano de obra cambia,** porque se calcula con lo que regía ese día.
- **Los presupuestos anteriores no tienen estos rubros.** Muestran el previsto de mano de obra y materiales según los costos cargados para esa fecha.
- No incluye gastos generales ni impuestos.

## Para empezar a usarla

1. Aplicar la migración (`prisma/sql/20261228_presupuestos_adicionales/`) y mergear el PR.
2. Completar los costos por posición y los vehículos y equipos, si faltan.
3. Revisar los valores de referencia de Viajes y viáticos.
4. Armar un presupuesto real y comparar el margen esperado con lo que suele dejar un trabajo parecido.

## Pruebas

- `tests-unit/presupuestoAdicionales.test.ts`: cálculo.
- `scripts/test-presupuestos-costos.ts`: rutas, permisos, revisiones, aceptación, PDF y comparación con el proyecto, en una base de prueba.
