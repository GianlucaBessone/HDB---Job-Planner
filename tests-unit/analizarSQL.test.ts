import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analizarSQL, aplicarLimite } from '@/lib/datos/analizarSQL';

const valida = (sql: string) => {
    const r = analizarSQL(sql);
    assert.equal(r.valido, true, `Debería ser válida:\n${sql}\nErrores: ${r.errores.join(' | ')}`);
    return r;
};
const invalida = (sql: string, fragmento?: RegExp) => {
    const r = analizarSQL(sql);
    assert.equal(r.valido, false, `Debería rechazarse:\n${sql}`);
    if (fragmento) assert.match(r.errores.join(' | '), fragmento);
    return r;
};

test('acepta las consultas de los datasets existentes', () => {
    valida(`SELECT
  "codigoProyecto" as "Codigo",
  "nombre" as "Proyecto",
  "horasConsumidas" as "Consumidas",
  "estado" as "Estado",
"proyectoFijo" as "Fijo"
FROM "Project"
WHERE "activo" = true AND "horasConsumidas" > 0 AND "proyectoFijo" = true
ORDER BY "horasConsumidas" DESC
LIMIT 10

`);
    valida(`SELECT
    TO_CHAR(fecha, 'YYYY-MM') AS mes,
    AVG(calidad) * 10 AS promedio_calidad,
    AVG(atencion) * 10 AS promedio_atencion,
    AVG(tiempo) * 10 AS promedio_tiempo,
    AVG(nps) * 10 AS promedio_nps
FROM "EncuestaServicio"
GROUP BY TO_CHAR(fecha, 'YYYY-MM')
ORDER BY mes DESC;
`);
    valida(`
                SELECT "nombre", "codigoProyecto",
                CASE WHEN "horasConsumidas" > 0 THEN "horasEstimadas"::float / "horasConsumidas" ELSE 0 END as "ipt",
                "horasEstimadas" - "horasConsumidas" as "savings"
                FROM "Project"
                WHERE "horasEstimadas" > 0 AND "horasConsumidas" > 0 AND "estado" != 'finalizado'
                ORDER BY "ipt" DESC
                LIMIT 10
            `);
    valida(`
                WITH tpi_data AS (
                    SELECT
                        CASE
                            WHEN ("horasEstimadas"::float / "horasConsumidas") > 1.05 THEN 'Eficientes'
                            WHEN ("horasEstimadas"::float / "horasConsumidas") < 0.95 THEN 'Con Desvío'
                            ELSE 'Exactos'
                        END as "clasificacion"
                    FROM "Project"
                    WHERE "horasEstimadas" > 0 AND "horasConsumidas" > 0 AND "estado" != 'finalizado'
                )
                SELECT "clasificacion", COUNT(*)::int as "cantidad"
                FROM tpi_data
                GROUP BY "clasificacion"
            `);
});

test('acepta consultas habituales de PostgreSQL', () => {
    valida(`SELECT o.id, o."nombreCompleto", o.role FROM "Operator" o WHERE o.activo = true`);
    valida(`SELECT date_trunc('month', "fecha")::date AS mes, COUNT(*) FILTER (WHERE estado = 'ok') FROM "TimeEntry" GROUP BY 1 ORDER BY 1 DESC`);
    valida(`SELECT DISTINCT ON (a) a, b FROM "X" ORDER BY a, b`);
    valida(`SELECT EXTRACT(YEAR FROM fecha) y, SUM(horas) OVER (PARTITION BY y) FROM "TimeEntry"`);
    valida(`SELECT * FROM "TimeEntry" WHERE fecha >= NOW() - INTERVAL '30 days'`);
    valida(`SELECT * FROM generate_series(1, 3) g`);
    valida(`SELECT string_agg(nombre, ', ' ORDER BY nombre) FROM "Project"`);
    valida(`SELECT a FROM "X" UNION ALL SELECT b FROM "Y"`);
    valida(`SELECT pg_typeof(1)`);
    // SELECT * sobre una CTE que solo toma columnas permitidas de una tabla con columnas protegidas.
    valida(`WITH x AS (SELECT id, "nombreCompleto" FROM "Operator") SELECT * FROM x`);
    // Contar filas no expone columnas.
    valida(`SELECT COUNT(*) FROM "Operator"`);
    valida(`SELECT column_name FROM information_schema.columns WHERE table_name = 'Project'`);
});

test('rechaza columnas protegidas', () => {
    invalida(`SELECT o.pin FROM "Operator" o`, /"Operator"\."pin"/);
    invalida(`SELECT pin FROM "Operator"`, /protegida/);
    invalida(`SELECT "Operator"."pin" FROM "Operator"`, /protegida/);
    invalida(`SELECT id FROM "Operator" WHERE pin LIKE '$2%'`, /protegida/);
    invalida(`SELECT "passwordHash" FROM "ClientResponsable"`, /passwordHash/);
    invalida(`SELECT t."operatorId" FROM "TimeEntry" t WHERE t."operatorId" IN (SELECT id FROM "Operator" WHERE pin = '1')`, /protegida/);
    invalida(`WITH x AS (SELECT id, pin FROM "Operator") SELECT * FROM x`, /protegida/);
    invalida(`SELECT s.p FROM (SELECT pin AS p FROM "Operator") s`, /protegida/);
    invalida(`SELECT id FROM "Operator" WHERE 'x' IS DISTINCT FROM pin`, /protegida/);
    invalida(`SELECT PIN FROM "Operator"`, /protegida/);
    invalida(`SELECT cuil FROM "LegajoPersonal"`, /protegida/);
});

test('rechaza leer filas completas de tablas con columnas protegidas', () => {
    invalida(`SELECT * FROM "Operator"`, /fila completa/);
    invalida(`SELECT o.* FROM "Operator" o`, /fila completa/);
    invalida(`SELECT row_to_json(o) FROM "Operator" o`, /fila completa/);
    invalida(`SELECT to_jsonb("Operator") FROM "Operator"`, /fila completa/);
    invalida(`SELECT o FROM "Operator" o`, /fila completa/);
    invalida(`SELECT x.* FROM (SELECT * FROM "Operator") x`, /fila completa/);
    invalida(`SELECT * FROM "Project" p JOIN "TimeEntry" t ON t."projectId" = p.id`, /fila completa/);
});

test('rechaza tablas protegidas y del sistema', () => {
    invalida(`SELECT "tokenHash" FROM "TicketAgenteToken"`, /TicketAgenteToken/);
    invalida(`SELECT content FROM "AiConversationMessage"`, /protegida/);
    invalida(`SELECT * FROM _prisma_migrations`, /protegida/);
    invalida(`SELECT query FROM pg_stat_activity`, /sistema/);
    invalida(`SELECT * FROM pg_catalog.pg_class`, /esquema|sistema/);
});

test('rechaza funciones peligrosas', () => {
    invalida(`SELECT pg_sleep(5)`, /pg_sleep/);
    invalida(`SELECT pg_catalog.pg_sleep(1)`, /pg_sleep/);
    invalida(`SELECT set_config('statement_timeout', '0', true)`, /set_config/);
    invalida(`SELECT query_to_xml('select 1', true, true, '')`, /query_to_xml/);
    invalida(`SELECT * FROM ts_stat('select 1')`, /ts_stat/);
    invalida(`SELECT pg_read_file('/etc/passwd')`, /pg_read_file/);
    invalida(`SELECT nextval('x')`, /nextval/);
    invalida(`SELECT lo_import('/tmp/x')`, /lo_import/);
});

test('rechaza lo que no es una sola lectura', () => {
    invalida(`SELECT 1; DELETE FROM "Project"`, /una consulta/);
    invalida(`DELETE FROM "Project"`, /lectura/);
    invalida(`UPDATE "Project" SET nombre = 'x'`, /lectura/);
    invalida(`SELECT a INTO nueva FROM "Project"`, /INTO/);
    invalida(`WITH d AS (DELETE FROM "Project" RETURNING id) SELECT * FROM d`);
    invalida(`SELECT U&"\\0070in" FROM "Operator"`, /Unicode/);
    invalida(``, /vacía/);
    invalida(`SELECT o.id FROM "Operator" o FETCH FIRST 5 ROWS ONLY`, /No se pudo validar/);
});

test('avisa las variables sin resolver', () => {
    invalida(`SELECT id FROM "Project" WHERE fecha >= {{DESDE}}`, /\{\{DESDE\}\}/);
});

test('detecta el LIMIT de la consulta principal', () => {
    assert.equal(valida(`SELECT id FROM "Project" LIMIT 5`).limite, 'presente');
    assert.equal(valida(`SELECT id FROM "Project"`).limite, 'ninguno');
    assert.equal(valida(`SELECT id FROM "Project" WHERE id IN (SELECT id FROM "Project" LIMIT 3)`).limite, 'ninguno');
    // Columnas o textos con la palabra LIMIT no cuentan.
    assert.equal(valida(`SELECT 'LIMIT 3' AS texto, "limiteRegistros" FROM "Dataset"`).limite, 'ninguno');
    assert.equal(valida(`SELECT a FROM "X" UNION ALL SELECT b FROM "Y" LIMIT 5`).limite, 'presente');
});

test('aplica el tope de filas', () => {
    assert.equal(aplicarLimite('SELECT 1;\n', 'ninguno', 10), 'SELECT 1\nLIMIT 10');
    assert.equal(aplicarLimite('SELECT 1 -- fin', 'ninguno', 10), 'SELECT 1 -- fin\nLIMIT 10');
    assert.equal(aplicarLimite('SELECT 1 LIMIT 500', 'presente', 10), 'SELECT * FROM (\nSELECT 1 LIMIT 500\n) AS ds_resultado\nLIMIT 10');
});
