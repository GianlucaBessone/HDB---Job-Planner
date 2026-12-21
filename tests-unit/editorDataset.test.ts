import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consultaPosicional, revisarConsulta } from '@/lib/datos/validarEditor';

test('las variables se reemplazan sin mover las posiciones', () => {
    const sql = `SELECT "id" FROM "Fichada" WHERE "timestamp" >= {{INICIO_MES}} AND x = '{{FIN_MES}}' AND m = {{MES_ACTUAL}} AND s = {{SECTOR}}`;
    const p = consultaPosicional(sql, [{ nombre: 'SECTOR', tipo: 'personalizada', valorDefecto: "'Taller'" }]);
    assert.equal(p.texto.length, sql.length);
    assert.equal(p.sinDefinir.length, 0);
    assert.ok(!p.texto.includes('{{'));
});

test('variable no definida: error en su lugar', () => {
    const sql = `SELECT "id" FROM "Operator" WHERE x = {{NADA}}`;
    const r = revisarConsulta(sql);
    assert.equal(r.valido, false);
    const [problema] = r.problemas;
    assert.equal(sql.slice(problema.desde, problema.hasta), '{{NADA}}');
    assert.match(problema.mensaje, /\{\{NADA\}\} no está definida/);
});

test('error de sintaxis con línea, columna y posición', () => {
    const sql = `SELECT "id"\nFROM "Operator"\nWHERE "activo" = = true`;
    const r = revisarConsulta(sql);
    assert.equal(r.valido, false);
    const [problema] = r.problemas;
    assert.match(problema.mensaje, /^Error de sintaxis cerca de «=» \(línea 3, columna 18\)\.$/);
    assert.equal(sql.slice(problema.desde, problema.hasta), '=');
    // Incompleta: sin token encontrado.
    assert.match(revisarConsulta(`SELECT "id" FROM "Operator" WHERE`).problemas[0].mensaje, /termina de forma incompleta/);
});

test('las reglas de seguridad siguen valiendo', () => {
    const r = revisarConsulta(`SELECT "pin" FROM "Operator"`);
    assert.equal(r.valido, false);
    assert.match(r.problemas[0].mensaje, /"Operator"\."pin" está protegida/);
    assert.equal(revisarConsulta(`DELETE FROM "Operator"`).valido, false);
});

test('avisos: tabla fuera del diccionario, SELECT * y tabla grande sin filtro', () => {
    const diccionario = [{ nombre: 'Fichada', cantidadRegistros: 250_000 }, { nombre: 'Project', cantidadRegistros: 80 }];
    const grande = revisarConsulta(`SELECT * FROM "Fichada"`, { diccionario });
    assert.equal(grande.valido, true);
    assert.deepEqual(grande.tablas, ['Fichada']);
    assert.equal(grande.problemas.length, 2);
    assert.ok(grande.problemas.every(p => p.severidad === 'aviso'));
    assert.match(grande.problemas[0].mensaje, /entera \(unas 250\.000 filas\)/);
    // Con WHERE o LIMIT no hay aviso de tamaño; con columnas elegidas, tampoco de SELECT *.
    assert.equal(revisarConsulta(`SELECT "id" FROM "Fichada" WHERE "id" > 0`, { diccionario }).problemas.length, 0);
    assert.equal(revisarConsulta(`SELECT "id" FROM "Fichada" LIMIT 10`, { diccionario }).problemas.length, 0);
    const desconocida = revisarConsulta(`SELECT "id" FROM "TablaQueNoEsta"`, { diccionario });
    assert.equal(desconocida.valido, true);
    assert.match(desconocida.problemas[0].mensaje, /"TablaQueNoEsta" no está en el diccionario/);
});

test('una variable lista sigue siendo una lista', () => {
    const r = revisarConsulta(`SELECT "id" FROM "Project" WHERE "estado" IN {{ESTADOS}}`, {
        variables: [{ nombre: 'ESTADOS', tipo: 'personalizada', valorDefecto: "('activo','pausado')" }],
    });
    assert.equal(r.valido, true);
});

test('columnas: avisa las que no existen, con sugerencia y el caso de las comillas', () => {
    const diccionario = [
        { nombre: 'Operator', cantidadRegistros: 20, columnas: ['id', 'nombreCompleto', 'role', 'activo'] },
        { nombre: 'Tarea', cantidadRegistros: 50, columnas: ['id', 'operadorId', 'titulo'] },
    ];
    const sinComillas = revisarConsulta(`SELECT nombreCompleto FROM "Operator"`, { diccionario });
    assert.equal(sinComillas.valido, true);
    assert.equal(sinComillas.problemas.length, 1);
    assert.match(sinComillas.problemas[0].mensaje, /"nombreCompleto" va entre comillas dobles/);
    assert.deepEqual([sinComillas.problemas[0].desde, sinComillas.problemas[0].hasta], [7, 21]);

    const typo = revisarConsulta(`SELECT o."nombreComplet", t."titulo" FROM "Operator" o JOIN "Tarea" t ON t."operadorId" = o.id`, { diccionario });
    assert.equal(typo.problemas.length, 1);
    assert.match(typo.problemas[0].mensaje, /La columna "nombreComplet" no existe en "Operator". ¿Quisiste decir "nombreCompleto"\?/);

    // Válidas: minúsculas sin comillas, alias de columna en ORDER BY, funciones.
    assert.equal(revisarConsulta(`SELECT id, count(*) AS n, "role" FROM "Operator" GROUP BY id, "role" ORDER BY n`, { diccionario }).problemas.length, 0);
    // Subconsultas con alias y CTE: no se revisan las columnas sin calificar (no se conocen).
    assert.equal(revisarConsulta(`SELECT x FROM (SELECT id AS x FROM "Operator") s`, { diccionario }).problemas.length, 0);
    assert.equal(revisarConsulta(`WITH a AS (SELECT id FROM "Operator") SELECT a.id, zz FROM a`, { diccionario }).problemas.length, 0);
    // Una tabla sin columnas en el diccionario no se revisa.
    assert.equal(revisarConsulta(`SELECT cualquiera FROM "Operator"`, { diccionario: [{ nombre: 'Operator', cantidadRegistros: 20 }] }).problemas.length, 0);
});
