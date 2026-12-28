# Costos por proyecto: reporte general

El objetivo era que un gerente vea la eficiencia de cada proyecto no solo en tiempo y materiales, sino también en costos. Este reporte resume las cinco fases.

## Antes y ahora

| Pregunta | Antes | Ahora |
|---|---|---|
| ¿Cuánto costó la obra? | Mostraba el precio de venta con el nombre de "costo real" | Suma lo que costó cada rubro, sin IVA |
| ¿Cuánto costó cada persona? | El mismo valor para todos | El costo de cada uno en la fecha en que trabajó |
| ¿Y los elevadores, vehículos y viajes? | No estaban | Se cargan una vez o se toman solos |
| ¿El presupuesto deja margen? | Se sabía al final, o nunca | Se ve antes de enviarlo |
| ¿Se cotizó mal o se gastó de más? | No se podía separar | Cotizado, previsto y real, rubro por rubro |
| ¿Qué obra necesita atención? | Había que abrir una por una | Una pantalla con alertas y costo al cierre |
| ¿Lo cargado coincide con lo que cobraron? | No se comparaba | Cada factura se compara con lo cargado |

## Las fases

| Fase | Qué agregó | Mayor beneficio | Mayor desventaja |
|---|---|---|---|
| [1. Mano de obra](FASE-1-MANO-DE-OBRA.md) | Costo por posición y persona, recargos por cliente o proyecto | Un aumento no cambia los proyectos anteriores | Hay que mantener los costos al día |
| [2. Costos reales](FASE-2-COSTOS-REALES.md) | Vehículos, equipos, alquileres, subcontratos, viajes y materiales a costo | Se ve en qué rubro se gana o se pierde | Depende de que se cargue cada costo |
| [3. Presupuestos completos](FASE-3-PRESUPUESTOS-COMPLETOS.md) | Esos rubros cotizados, con su costo previsto | El margen se conoce antes de enviar | Usa un costo por posición, no por persona |
| [4. Panel gerencial](FASE-4-PANEL-GERENCIAL.md) | Comparación, alertas, costo al cierre y Excel | Una obra que se va de costo aparece antes de terminar | La proyección depende de marcar las tareas terminadas |
| [5. Facturas](FASE-5-FACTURAS.md) | Facturas repartidas entre proyectos y comparadas | Aparece lo facturado que nadie cargó | Hay que asignar cada factura |

## Qué se centralizó

Se centralizó el cálculo y la vista, no toda la carga. Las horas siguen en el registro de tiempos, los viajes en Viajes y viáticos, los materiales en la provisión y las facturas en Gastos y facturas. Una sola cuenta los reúne, y la usan la ficha del proyecto y el panel.

- **Ventaja:** nadie carga dos veces lo mismo y los números coinciden en todas las pantallas.
- **Desventaja:** para corregir un dato hay que ir a donde nació.

## Beneficios generales

- El margen es real y se puede discutir rubro por rubro.
- El sistema dice qué falta en vez de calcularlo en $ 0. Cada margen indica si es confiable.
- Los costos de las personas están protegidos: por defecto solo los ven administradores, y se habilitan desde Accesos.
- Los cambios en la base solo agregaron tablas. No se modificaron datos existentes.

## Desventajas generales

- **Los resultados valen lo que valgan los datos.** Sin costo por posición, posición de cada persona y vehículos cargados, los márgenes parecen mejores de lo que son.
- **Suma tareas administrativas:** cargar alquileres, actualizar costos y asignar facturas.
- **Los proyectos viejos son aproximados,** porque en ese momento no se guardaban los costos.
- **No es la rentabilidad de la empresa:** no incluye gastos generales ni impuestos.

## Rutina sugerida

| Cuándo | Qué |
|---|---|
| Una vez, al empezar | Costo por posición, posición de cada persona, vehículos y equipos, recargo de clientes como IFF, margen mínimo |
| En la obra | Cargar alquileres y km, marcar tareas terminadas, cerrar los viajes |
| Una vez por semana | Asignar las facturas nuevas y revisar las alertas |
| Con cada aumento | Aplicarlo con fecha en Proyectos → Ajustes → Mano de obra |
| Al terminar una obra | Cerrar alquileres y revisar que los datos figuren completos |

## Qué queda para analizar

1. **Horas de órdenes de trabajo.** Eran las mismas horas cargadas dos veces. Resuelto con la [carga única](CARGA-UNICA-HORAS.md).
2. **Gastos generales.** Ya se identifican. Repartirlos entre proyectos daría la rentabilidad completa, pero hay que elegir un criterio.
3. **Horas extra al 50 % y al 100 %.** Hoy hay un solo factor, configurable.
