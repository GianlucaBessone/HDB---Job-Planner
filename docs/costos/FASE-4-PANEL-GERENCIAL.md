# Fase 4: panel gerencial

## Qué cambió

La cuenta se veía proyecto por proyecto. **Indicadores → Rentabilidad de proyectos** los junta en una sola pantalla.

| Parte | Qué muestra |
|---|---|
| Indicadores | Cotizado o a cobrar, costo real, margen, desvío contra lo previsto, proyectos con alertas y con datos completos |
| Gráficos | Proyectos con menor margen, contra el mínimo, y clientes que menos dejan |
| Tabla | Un renglón por proyecto, del peor margen al mejor. La flecha abre el detalle por rubro; el renglón, los costos del proyecto |
| Filtros | Período, cliente, estado, tipo, alerta y calidad de los datos |
| Excel | Lo que se ve filtrado: una hoja por proyecto y otra por rubro |

Usa la misma cuenta que Proyecto → Costos, así que los dos lugares dan siempre el mismo número.

## Qué margen se muestra

| Proyecto | Margen |
|---|---|
| Terminado | **Final:** lo cobrado menos el costo real |
| En curso, con presupuesto | **Proyectado:** lo cotizado menos el costo estimado al cierre. Con el costo de hoy parecería altísimo al empezar |
| En curso, sin presupuesto | **A la fecha:** lo trabajado hasta hoy contra lo que costó |

**Costo al cierre:** la mano de obra se divide por el avance de las tareas, pesadas por sus horas. Con menos de 10 % de avance no se usa. El resto de los rubros toma lo previsto, o lo gastado si ya lo pasó. Sin presupuesto se usan las tareas o las horas estimadas, y los demás rubros quedan en lo cargado.

## Alertas

| Alerta | Cuándo |
|---|---|
| Pierde plata | El margen es negativo |
| Superó el costo previsto | El costo real ya pasó lo previsto al cotizar |
| Margen bajo | Está por debajo del mínimo, 20 % por defecto. Se cambia con el botón "Margen mínimo" y vale para toda la empresa |
| Va a superar lo previsto | El costo al cierre pasa lo previsto por más de 5 % |
| Superó las horas | Más horas reales que las previstas |

Si al costo previsto le faltan costos, no se compara contra él: daría alertas falsas.

## Qué tan confiable es cada margen

- **Completos:** no falta nada que el sistema pueda detectar.
- **Aproximados:** está todo sumado, pero algún importe puede cambiar (viajes sin cerrar, costos aproximados).
- **Incompletos:** hay horas o materiales sin costo, o un rubro cotizado sin cargar. El margen real es menor.
- **Sin movimiento:** todavía no tiene nada cargado. No suma en los totales.

## Permisos

La vista es solo para administradores. Para dársela a otra persona, por ejemplo un supervisor, hacen falta en Accesos la vista **Rentabilidad de proyectos** y las funciones **Ver y ajustar costos de proyecto** y **Ver el costo de mano de obra**. Cambiar el margen mínimo pide **Cargar costos de mano de obra**.

## Beneficios

- Se ve en un minuto qué proyectos y qué clientes pierden plata.
- Una obra que se está yendo de costo aparece antes de terminar.
- Cada margen dice si es confiable y qué le falta.
- No pide cargar nada nuevo ni cambia la base de datos.

## Desventajas y límites

- **Vale lo que valgan los costos cargados.** Sin costo por posición ni posición de cada persona, casi todos los proyectos van a figurar como incompletos.
- **El sistema no detecta un costo que nadie cargó ni cotizó,** como un alquiler olvidado. Desde la [fase 5](FASE-5-FACTURAS.md) aparece si su factura está cargada.
- **La proyección supone que lo que falta rinde como lo hecho.** Depende de que se marquen las tareas terminadas.
- **Los proyectos sin presupuesto** no tienen costo previsto: su margen compara valor hora contra costo hora y no muestra si se tardó de más. Para eso está la alerta de horas.
- **El período elige proyectos, no recorta importes:** entra el que tuvo trabajo en esas fechas, con su cuenta completa.
- **No entran** los proyectos archivados ni los que no cuentan en las métricas (internos y contratos de mantenimiento).
- No incluye gastos generales ni impuestos, y las horas de órdenes de trabajo siguen aparte.

## Para empezar a usarlo

1. Filtrar **Datos: Incompletos** y completar lo que falta, empezando por el costo por posición.
2. Definir el margen mínimo.
3. Revisar las alertas una vez por semana.

## Pruebas

- `tests-unit/panelCostos.test.ts`: avance, proyección, margen, alertas, confianza y totales.
- `scripts/test-panel-rentabilidad.ts`: permisos, mismos números que la ficha en todos los proyectos, recargos y margen mínimo, en una base de prueba.
- Con 141 proyectos y 2300 registros de horas, la consulta tarda 0,2 segundos en una base local.
