# Fase 1: mano de obra

## Qué cambió

Antes, el "costo real" de un proyecto usaba el valor que se le cobra al cliente. Ahora hay dos números distintos:

- **Valor hora**: lo que se cobra.
- **Costo hora**: lo que le cuesta a la empresa, con cargas sociales.

| Pantalla | Qué se hace |
|---|---|
| Proyectos → Ajustes → Mano de obra | Costo por posición y por persona, recargos, horas extra y aumentos por porcentaje |
| Usuarios → editar | Posición de la persona (se agregó Supervisor) y, si hace falta, su costo propio |
| Clientes → Comercial | Recargo sobre el costo hora de ese cliente (por ejemplo, IFF 20 %) |
| Proyecto → Costos | Quién participó, horas, venta, costo y margen. Recargo propio y, sin presupuesto, valores hora del proyecto |
| Proyecto → Costos → Presupuestado vs. real | Costo real y margen de la mano de obra cotizada |

## Reglas

**Costo de cada hora** = costo de la persona ese día × (1 + recargo) × factor si es extra.

- El costo de la persona es el propio; si no tiene, el de su posición.
- El recargo del proyecto reemplaza al del cliente, no se suma.
- Las horas extra cuestan × 2, configurable.
- Todo tiene fecha "rige desde": un aumento o un ascenso no cambia lo ya trabajado.
- Las horas anteriores al primer costo cargado usan ese primer costo y se marcan como aproximadas.
- Las horas de personas sin costo no se suman, y la pantalla avisa cuántas son.
- Las horas de devolución no se cobran ni se costean.

**Valor que se cobra**

- Con presupuesto aceptado: la mano de obra cotizada. No se editan valores.
- Sin presupuesto: valor del proyecto para la persona → del proyecto para la posición → del cliente para la persona → del cliente para la posición → general de la posición → por defecto.

**Permisos** (se cambian en el gestor de permisos)

- `mano_obra.costos_ver`: ver costos y margen.
- `mano_obra.costos_gestionar`: cargarlos.

Los dos vienen solo para administradores. Sin ellos no se muestra tampoco el total: dividido por las horas, revelaría lo que cuesta cada persona. La auditoría registra los cambios sin los importes.

## Beneficios

- Se ve el margen real de la mano de obra de cada proyecto.
- Los proyectos anteriores no se mueven cuando hay un aumento.
- Se carga poco: un costo por posición y solo las excepciones.
- Los clientes más caros de atender quedan reflejados en el margen.

## Desventajas y límites

- El margen es **solo de mano de obra**. Los materiales siguen a precio de venta hasta la fase 2.
- Depende de la carga: sin costos o sin posición, el margen queda incompleto.
- Los proyectos viejos quedan con costos aproximados.
- Hay que actualizar los costos con cada paritaria (se puede con "Aplicar aumento").
- El sistema no distingue extras al 50 % y al 100 %: hay un solo factor.
- Un valor hora vacío en un proyecto sigue al general y cambia con él. "Fijar valores actuales" lo evita.
- Las órdenes de trabajo siguen cobrando con los valores del cliente, no con los del proyecto, y sus horas no se suman.
- Los informes operativos no cambiaron.

## Para empezar a usarla

1. Aplicar la migración (`prisma/sql/20261228_costos_mano_obra/README.md`).
2. Cargar el costo de cada posición, con fecha desde la que se quiera analizar.
3. Revisar la posición de cada persona y cargar los costos propios que hagan falta.
4. Cargar los recargos de clientes.

## Pruebas

- `tests-unit/costoManoObra.test.ts`: cálculo.
- `scripts/test-costos-mano-obra.ts`: rutas, permisos, vigencias, recargos y presupuestos, en una base de prueba.
