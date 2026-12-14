# Migración: desempeño del personal

Agrega la pestaña **Desempeño** en la ficha de la persona (`/personas/[id]?tab=desempeno`). Crea una tabla nueva:

- `RegistroDesempeno`: historial de desempeño de una persona. Tres tipos (`tipo`): informe de desempeño (`informe`,
  asistido por IA), llamado de atención (`llamado_atencion`) y nota de RRHH (`nota`). Guarda la visibilidad
  (`interno` / `compartido`), el texto, la gravedad de los llamados, el período del informe con la foto de los datos
  recopilados (`metricas`), los puntajes del evaluador (`criterios`, `calificacion`), el análisis de la IA revisado
  (`analisis`) y un escaneo opcional (PDF o imagen) en el almacenamiento de archivos (`rrhh/desempeno/…`).

- **Aditiva: primero la base, después el código.** No toca tablas existentes (solo una clave foránea a `Operator`,
  con borrado en cascada). Si el código llega antes, la pestaña muestra "Falta crear la tabla de desempeño" y el resto
  de la ficha funciona.
- Funciones nuevas en el catálogo (`lib/permisos.ts`, sin migración): `rrhh.desempeno_ver` y
  `rrhh.desempeno_gestionar`, por defecto para admin y supervisor. A RRHH se le dan como permiso especial.
- `down.sql` borra la tabla (primero volver el código). Los escaneos quedan en el almacenamiento.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261214_desempeno/up.sql`
2. Mergear el PR.
