# Fase 2: costos reales

## Qué cambió

La fase 1 mostraba el margen solo de la mano de obra. Ahora **Proyecto → Costos** tiene la cuenta completa, rubro por rubro: lo que se cobra (o se cotizó), lo que costó y la diferencia.

| Pantalla | Qué se hace |
|---|---|
| Proyectos → Ajustes → Vehículos y equipos | Listado de camionetas, elevadores y demás, propios o alquilados, con su costo por km, hora, día, semana o mes |
| Proyecto → Costos → Resumen por rubro | Mano de obra, materiales, vehículos, equipos, subcontratos, viajes y otros, con total y margen |
| Proyecto → Costos → Vehículos, equipos y otros costos | Cargar un costo. Un alquiler puede quedar "en uso" y suma todos los días hasta cargarle el fin |
| Proyecto → Costos → Viajes | Los viajes del proyecto, sumados sin volver a cargarlos |
| Proyecto → Costos → Materiales utilizados | Costo de cada material al lado del precio, con posibilidad de corregirlo |
| Proyecto → Costos → Presupuestado vs. real | Costo y margen también de materiales, de lo demás y del total |

## De dónde sale cada costo

| Rubro | Origen | ¿Se carga a mano? |
|---|---|---|
| Mano de obra | Registro de horas × costo de cada persona ese día (fase 1) | No |
| Materiales | Lo entregado o usado en el proyecto × costo del proveedor en el catálogo | Solo si falta o hay que corregirlo |
| Viajes y viáticos | Gastos de Viajes: lo aprobado en la rendición o, si falta rendir, lo cargado | No |
| Vehículos, equipos, subcontratos, otros | Se cargan en el proyecto | Sí |

## Reglas

- **Todo va sin IVA**, el costo y la venta, para poder compararlos. Si la lista de precios del proyecto trae IVA incluido, se descuenta. Antes, el botón de IVA lo sumaba otra vez sobre esos precios.
- **El costo de un vehículo o equipo rige desde una fecha.** Se propone al cargarlo y queda fijo en el proyecto: un aumento no cambia lo ya cargado.
- **Materiales:** se usa el costo que tenía el producto cuando se cargó en el proyecto, aunque después cambie.
- **Sin costo no es $ 0:** no se suma y la pantalla lo avisa.
- **Con presupuesto aceptado,** la venta es la cotizada. Lo que no se cotizó aparte (vehículos, alquileres) descuenta margen.
- Semanas y meses (30 días) se calculan en proporción a los días.

**Avisos de la pantalla:** horas y materiales sin costo, costos aproximados, viajes sin cerrar, alquileres abiertos en proyectos finalizados y combustible que podría estar contado dos veces.

**Permisos** (se cambian en el gestor de permisos)

| Función | Por defecto | Permite |
|---|---|---|
| `costos.cargar` | Administrador y supervisor | Cargar costos en un proyecto y corregir el de un material |
| `costos.recursos_gestionar` | Administrador | Crear vehículos y equipos y cambiar su costo |
| `mano_obra.costos_ver` (fase 1) | Administrador | Ver el costo de mano de obra. Sin él no se ve el costo total ni el margen, solo la suma del resto |

## Beneficios

- Se ve si un proyecto ganó o perdió plata, y en qué rubro.
- No hay doble carga: horas, viajes y materiales se leen de donde ya están.
- Un elevador olvidado en obra se nota: suma todos los días y avisa si el proyecto ya terminó.
- Los proyectos no se mueven cuando cambian los costos del catálogo.

## Desventajas y límites

- **Depende de la carga.** Si nadie carga el elevador, el margen parece mejor y el sistema no tiene cómo saberlo.
- **Los materiales de proyectos viejos son aproximados.** Los costos de proveedor se importaron el 20/10/2026; lo cargado antes usa el primer costo importado, y sus precios de venta mezclan valores con y sin IVA.
- **Al 28/12/2026, 72 de los 1008 materiales cargados en proyectos no tienen costo en el catálogo.** Hay que cargarlos a mano o completar el catálogo.
- **Los gastos de viajes se suman como están en el comprobante**, que puede tener IVA incluido.
- **Combustible:** si el costo por km lo incluye y también se carga en el viaje, se cuenta dos veces. La pantalla avisa, no lo corrige.
- El costo por km de un vehículo propio lo tiene que calcular la empresa (combustible, mantenimiento, seguro, desgaste).
- El margen no incluye gastos generales (administración, alquiler del local) ni impuestos.
- Las horas de órdenes de trabajo siguen aparte y no se suman.
- Vehículos y alquileres todavía no se cotizan: eso es la fase 3.

## Para empezar a usarla

1. Aplicar la migración `prisma/sql/20261228_costos_reales` y mergear el PR.
2. Cargar los vehículos y equipos, con fecha desde la que se quiera analizar.
3. En los proyectos activos, cargar los km y los alquileres.
4. Revisar los avisos de cada proyecto antes de confiar en el margen.

## Pruebas

- `tests-unit/costosReales.test.ts`: cálculo.
- `scripts/test-costos-reales.ts`: rutas, permisos, cargas, viajes y materiales, en una base de prueba.
