# Migración: objetivos de calidad (ISO 9001 §6.2.2)

Fase 9 del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §11). Un objetivo de calidad sigue siendo un `Kpi`
con `esSgi` (decisión P30); estas columnas guardan lo que la norma pide planificar y el indicador no tenía:

- **`Kpi.responsableId`**: quién responde por el objetivo. Puede no ser `responsableCargaId`, que es quien carga los
  valores. Si se da de baja a la persona, queda vacío.
- **`Kpi.vigenciaDesde`** y **`vigenciaHasta`** (fechas, sin hora): cuándo rige y cuándo se finaliza.
- **`Kpi.accionesPrevistas`**: qué se va a hacer para lograrlo.
- **`Kpi.recursos`**: con qué recursos.

Para un objetivo de calidad, la aplicación exige responsable y vigencia; las acciones y los recursos se marcan como
faltantes de la ficha. Para un indicador común son opcionales.

**Aditiva: primero la base, después el código.** El código anterior no lee las columnas nuevas.

```bash
psql "$DATABASE_URL" -f prisma/sql/20261225_bi_objetivos_calidad/up.sql
```

Vuelta atrás: `down.sql` (después de volver el código).
