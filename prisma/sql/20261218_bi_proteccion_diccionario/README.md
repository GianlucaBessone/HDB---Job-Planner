# Migración: valores de ejemplo protegidos del diccionario de datos

La sincronización del diccionario guardaba en `DiccionarioCampo.ejemploValor` un valor real de cada
columna, incluidas credenciales (`Operator.pin`, `ClientResponsable.passwordHash`), tokens de acceso
público y datos personales. La API los devolvía a cualquier usuario con `diccionario.ver`.

- El código (fase 0 del rediseño de BI, `docs/bi-rediseno/02-PROPUESTA.md` §2) ya no guarda ni devuelve
  esos valores: la lista está en `lib/datos/protegidos.ts`, y la API los oculta aunque sigan en la base.
- Este script borra los que ya quedaron guardados. Solo cambia datos: no toca el esquema.
- **Independiente del código:** se puede correr antes o después del merge. Conviene correrlo enseguida,
  porque mientras tanto los valores siguen en la base (aunque ninguna pantalla ni dataset los pueda leer).
- `up.sql` se generó a partir de `lib/datos/protegidos.ts`. Si se agrega una columna protegida, una
  sincronización del diccionario limpia su valor; no hace falta otro script.
- `down.sql` no restaura nada: no hay que volver a guardar esos valores.

## Despliegue

1. `psql "$DATABASE_URL" -f prisma/sql/20261218_bi_proteccion_diccionario/up.sql`
2. Mergear el PR (o al revés: el orden no importa).
