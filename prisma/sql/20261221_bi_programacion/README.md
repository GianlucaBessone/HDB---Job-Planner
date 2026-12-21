# Migración: programación de datasets ampliada y latido del cron

Fase 4a del rediseño de BI (`docs/bi-rediseno/02-PROPUESTA.md` §5).

- **`Dataset.programacion`** (JSON): una vez, cada N horas (con franja y días), diaria (todos los días o de lunes a
  viernes), semanal (varios días) o mensual (día del mes, último día, "primer lunes", "último día hábil"…), con una o
  varias horas, fecha de inicio y fecha de fin opcionales. La zona horaria sigue en `Dataset.zonaHoraria`. Lo valida
  y lo interpreta `lib/datos/programacion.ts`; null = manual.
- **`Dataset.programacionActiva`**: pausa la programación sin perderla (el dataset se puede seguir ejecutando a mano).
- Los datasets programados con las columnas viejas (`frecuencia`, `horaEjecucion`) se convierten con los mismos
  horarios que ya tenían. Las columnas viejas quedan como estaban (las lee el código anterior) y se retiran en la
  fase 12.
- **`CronLatido`** (tabla nueva): cuándo llamó por última vez el cron de datasets y con qué resultado, y el trabajo
  de cron-job.org que lo dispara si se creó desde la pantalla. El listado avisa si pasan más de 15 minutos sin
  llamados y hay programaciones activas.

**Aditiva: primero la base, después el código.** El código nuevo lee las columnas nuevas; el anterior las ignora y
sigue funcionando con la base migrada.

Al empezar a funcionar el cron, un dataset cuya próxima ejecución ya pasó (porque el cron nunca corrió) se ejecuta
**una vez** en el primer llamado y queda programado para la siguiente; no se recuperan todas las que se perdieron.

`down.sql` quita lo agregado (primero volver el código).

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261221_bi_programacion/up.sql`
2. Mergear el PR.
3. En Datasets, con `datasets.gestionar`: "Configurar disparador" crea en cron-job.org el trabajo que llama al cron
   cada 5 minutos (necesita `CRON_SECRET` y `CRONJOB_ORG_API_KEY` en el servidor).

**Estado:** aplicada en producción el 21/12/2026, antes del merge (DS-001 quedó semanal, domingos 09:00, como tenía;
los otros cuatro datasets son manuales). Falta el paso 3 después del merge.
