import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    aVersion2,
    aliasPara,
    agregarUnionSugerida,
    compilarVisual,
    definicionVacia,
    describirRegla,
    nombresDeSalida,
    tipoCampo,
    unionesSugeridas,
    type DefinicionVisualV2,
    type TablaConCampos,
} from '@/lib/datos/compilador';

const base = (): DefinicionVisualV2 => ({
    ...definicionVacia(),
    tabla: { tabla: 'Project', alias: 'p' },
});

test('sin tabla ni columnas: problemas en palabras, sin SQL', () => {
    assert.deepEqual(compilarVisual(definicionVacia()).problemas, ['Elegí la tabla de datos.']);
    const r = compilarVisual(base());
    assert.equal(r.sql, null);
    assert.match(r.problemas[0], /Elegí al menos una columna/);
});

test('columnas, unión con alias y nombres de salida únicos', () => {
    const def: DefinicionVisualV2 = {
        ...base(),
        uniones: [{ id: 'u1', tabla: 'HdbClient', alias: 'hc', tipo: 'izquierda', condiciones: [{ desde: { alias: 'p', campo: 'clientId' }, hasta: { alias: 'hc', campo: 'id' } }] }],
        columnas: [
            { id: 'c1', ref: { alias: 'p', campo: 'nombre' } },
            { id: 'c2', ref: { alias: 'hc', campo: 'nombre' } },
            { id: 'c3', ref: { alias: 'p', campo: 'estado' }, nombre: 'Estado actual' },
        ],
        limite: 50,
    };
    const r = compilarVisual(def);
    assert.deepEqual(r.problemas, []);
    assert.equal(r.sql, [
        'SELECT "p"."nombre" AS "p_nombre",',
        '       "hc"."nombre" AS "hc_nombre",',
        '       "p"."estado" AS "Estado actual"',
        'FROM "Project" AS "p"',
        'LEFT JOIN "HdbClient" AS "hc" ON "p"."clientId" = "hc"."id"',
        'LIMIT 50',
    ].join('\n'));
    assert.deepEqual(r.salidas.map(s => s.nombre), ['p_nombre', 'hc_nombre', 'Estado actual']);
});

test('filtros: grupos Y/O anidados, operadores por tipo, variables y fechas en la hora local', () => {
    const def: DefinicionVisualV2 = {
        ...base(),
        columnas: [{ id: 'c1', ref: { alias: 'p', campo: 'nombre' } }],
        filtros: {
            id: 'g', tipo: 'grupo', union: 'Y', reglas: [
                { id: 'r1', tipo: 'regla', ref: { alias: 'p', campo: 'estado', tipo: 'texto' }, operador: 'distinto', valor: "o'brien" },
                { id: 'r2', tipo: 'regla', ref: { alias: 'p', campo: 'createdAt', tipo: 'fechaHora' }, operador: 'mayor_igual', valor: '{{INICIO_MES}}' },
                {
                    id: 'g2', tipo: 'grupo', union: 'O', reglas: [
                        { id: 'r3', tipo: 'regla', ref: { alias: 'p', campo: 'horas', tipo: 'numero' }, operador: 'entre', valor: '1,5', valor2: '10' },
                        { id: 'r4', tipo: 'regla', ref: { alias: 'p', campo: 'nombre', tipo: 'texto' }, operador: 'contiene', valor: '50%_off' },
                        { id: 'r5', tipo: 'regla', ref: { alias: 'p', campo: 'activo', tipo: 'logico' }, operador: 'verdadero' },
                    ],
                },
                { id: 'r6', tipo: 'regla', ref: { alias: 'p', campo: 'tipo', tipo: 'texto' }, operador: 'en', valores: ['A', 'B'] },
            ],
        },
    };
    const r = compilarVisual(def, { zonaHoraria: 'America/Argentina/Buenos_Aires' });
    assert.deepEqual(r.problemas, []);
    const where = r.sql!.split('\n').find(l => l.startsWith('WHERE'));
    assert.equal(where, [
        `WHERE "p"."estado" <> 'o''brien'`,
        `AND timezone('America/Argentina/Buenos_Aires', timezone('UTC', "p"."createdAt"))::date >= {{INICIO_MES}}`,
        `AND ("p"."horas" BETWEEN 1.5 AND 10 OR "p"."nombre" ILIKE '%50\\%\\_off%' OR "p"."activo" IS TRUE)`,
        `AND "p"."tipo" IN ('A', 'B')`,
    ].join(' '));
});

test('filtros: valores que no corresponden al tipo o incompletos', () => {
    const def: DefinicionVisualV2 = {
        ...base(),
        columnas: [{ id: 'c1', ref: { alias: 'p', campo: 'nombre' } }],
        filtros: {
            id: 'g', tipo: 'grupo', union: 'Y', reglas: [
                { id: 'r1', tipo: 'regla', ref: { alias: 'p', campo: 'horas', tipo: 'numero' }, operador: 'mayor', valor: 'diez' },
                { id: 'r2', tipo: 'regla', ref: { alias: 'p', campo: 'fecha', tipo: 'fecha' }, operador: 'igual', valor: '21/12/2026' },
                { id: 'r3', tipo: 'regla', ref: { alias: 'p', campo: 'estado', tipo: 'texto' }, operador: 'igual', valor: '' },
                { id: 'r4', tipo: 'regla', ref: null, operador: 'igual', valor: 'x' },
            ],
        },
    };
    const r = compilarVisual(def);
    assert.equal(r.sql, null);
    assert.equal(r.problemas.length, 4);
    assert.match(r.problemas.join(' | '), /"diez" .* no es un número/);
    assert.match(r.problemas.join(' | '), /no es una fecha \(AAAA-MM-DD\)/);
    assert.match(r.problemas.join(' | '), /Falta el valor del filtro sobre "Project.estado"/);
    assert.match(r.problemas.join(' | '), /Falta elegir la columna del filtro/);
});

test('resumir: medidas por agrupaciones, mes en la hora local, orden y límite', () => {
    const def: DefinicionVisualV2 = {
        ...base(),
        columnas: [{ id: 'c1', ref: { alias: 'p', campo: 'nombre' } }], // se ignora al resumir
        resumen: {
            condiciones: [],
            dimensiones: [
                { id: 'd1', ref: { alias: 'p', campo: 'estado', tipo: 'texto' } },
                { id: 'd2', ref: { alias: 'p', campo: 'createdAt', tipo: 'fechaHora' }, fecha: 'mes' },
            ],
            medidas: [
                { id: 'm1', funcion: 'contar' },
                { id: 'm2', funcion: 'suma', ref: { alias: 'p', campo: 'horas', tipo: 'numero' } },
                { id: 'm3', funcion: 'contar_distintos', ref: { alias: 'p', campo: 'clientId', tipo: 'texto' }, nombre: 'clientes' },
            ],
        },
        orden: [{ id: 'o1', salida: 'm2', direccion: 'desc' }, { id: 'o2', salida: 'c1', direccion: 'asc' }],
        limite: 10,
    };
    const r = compilarVisual(def, { zonaHoraria: 'America/Argentina/Buenos_Aires' });
    assert.deepEqual(r.problemas, []);
    const mes = `date_trunc('month', timezone('America/Argentina/Buenos_Aires', timezone('UTC', "p"."createdAt")))::date`;
    assert.equal(r.sql, [
        `SELECT "p"."estado" AS "estado",`,
        `       ${mes} AS "createdAt_mes",`,
        `       COUNT(*) AS "cantidad",`,
        `       SUM("p"."horas") AS "suma_horas",`,
        `       COUNT(DISTINCT "p"."clientId") AS "clientes"`,
        `FROM "Project" AS "p"`,
        `GROUP BY "p"."estado", ${mes}`,
        // El orden por una columna que no está en el resultado (c1) se descarta.
        `ORDER BY "suma_horas" DESC NULLS LAST`,
        `LIMIT 10`,
    ].join('\n'));
});

test('problemas: unión sin condición, alias que ya no está, suma de texto, agrupar por mes algo que no es fecha', () => {
    const def: DefinicionVisualV2 = {
        ...base(),
        uniones: [{ id: 'u1', tabla: 'Tarea', alias: 't', tipo: 'interna', condiciones: [] }],
        resumen: {
            condiciones: [],
            dimensiones: [{ id: 'd1', ref: { alias: 'p', campo: 'estado', tipo: 'texto' }, fecha: 'mes' }],
            medidas: [
                { id: 'm1', funcion: 'suma', ref: { alias: 'p', campo: 'nombre', tipo: 'texto' } },
                { id: 'm2', funcion: 'maximo', ref: { alias: 'x', campo: 'fecha' } },
            ],
        },
    };
    const r = compilarVisual(def);
    assert.equal(r.sql, null);
    assert.deepEqual(r.problemas, [
        'La unión con "Tarea" (t) no tiene condición.',
        '"Project.estado" no es una fecha: no se puede agrupar por mes.',
        'Suma necesita una columna numérica y "Project.nombre" no lo es.',
        'De la medida "Máximo" usa la tabla "x", que ya no está en la consulta.',
    ]);
});

test('una condición de unión tiene que usar una tabla anterior', () => {
    const def: DefinicionVisualV2 = {
        ...base(),
        uniones: [{ id: 'u1', tabla: 'Tarea', alias: 't', tipo: 'interna', condiciones: [{ desde: { alias: 't', campo: 'id' }, hasta: { alias: 't', campo: 'proyectoId' } }] }],
        columnas: [{ id: 'c1', ref: { alias: 'p', campo: 'nombre' } }],
    };
    assert.match(compilarVisual(def).problemas[0], /tiene que comparar una columna de una tabla anterior/);
});

test('versión 1 → 2: mismas tablas, uniones, filtros (Y antes que O), nombres de salida y orden', () => {
    const v1 = {
        tablas: [{ nombreTabla: 'TimeEntry' }, { nombreTabla: 'Project' }],
        relaciones: [{ tablaOrigen: 'TimeEntry', campoOrigen: 'projectId', tablaDestino: 'Project', campoDestino: 'id', tipoJoin: 'LEFT JOIN' }],
        campos: [
            { tabla: 'Project', nombreCampo: 'nombre' },
            { tabla: 'TimeEntry', nombreCampo: 'horas', funcion: 'SUM' },
            { tabla: 'TimeEntry', nombreCampo: 'id', funcion: 'COUNT', alias: 'registros' },
        ],
        filtros: [
            { campo: 'Project.estado', operador: 'NOT_EQUAL', valor: 'finalizado' },
            { campo: 'TimeEntry.fecha', operador: 'GREATER_EQUAL', valor: '{{INICIO_MES}}', conector: 'AND' },
            { campo: 'Project.tipo', operador: 'IN', valor: 'A, B', conector: 'OR' },
        ],
        agrupaciones: [],
        ordenamiento: [{ campo: 'Project.nombre', direccion: 'ASC' }],
        limite: 100,
    };
    const v2 = aVersion2(v1);
    assert.equal(v2.version, 2);
    assert.deepEqual(v2.tabla, { tabla: 'TimeEntry', alias: 'te' });
    const r = compilarVisual(v2);
    assert.deepEqual(r.problemas, []);
    assert.equal(r.sql, [
        `SELECT "p"."nombre" AS "nombre",`,
        `       SUM("te"."horas") AS "horas_sum",`,
        `       COUNT("te"."id") AS "registros"`,
        `FROM "TimeEntry" AS "te"`,
        `LEFT JOIN "Project" AS "p" ON "te"."projectId" = "p"."id"`,
        `WHERE ("p"."estado" <> 'finalizado' AND "te"."fecha" >= {{INICIO_MES}}) OR "p"."tipo" IN ('A', 'B')`,
        `GROUP BY "p"."nombre"`,
        `ORDER BY "nombre" ASC`,
        `LIMIT 100`,
    ].join('\n'));
    // compilarVisual acepta la versión 1 directamente.
    assert.equal(compilarVisual(v1).sql, r.sql);
});

test('versión 1 sin agregaciones: columnas con su nombre; vacía o rota: definición vacía', () => {
    const v2 = aVersion2({ tablas: [{ nombreTabla: 'Operator' }], campos: [{ tabla: 'Operator', nombreCampo: 'nombreCompleto', alias: 'nombre' }, { tabla: '', nombreCampo: 'role' }], filtros: [{ campo: 'role', operador: 'LIKE', valor: 'adm' }] });
    const r = compilarVisual(v2);
    assert.equal(r.sql, `SELECT "o"."nombreCompleto" AS "nombre",\n       "o"."role" AS "role"\nFROM "Operator" AS "o"\nWHERE "o"."role"::text ILIKE '%adm%'`);
    const vacia = aVersion2(null);
    assert.equal(vacia.tabla, null);
    assert.deepEqual([vacia.columnas, vacia.filtros.reglas, vacia.uniones], [[], [], []]);
    assert.equal(aVersion2({ tablas: [] }).tabla, null);
});

test('alias: iniciales sin repetir; tipos desde el diccionario', () => {
    assert.equal(aliasPara('HdbClient', []), 'hc');
    assert.equal(aliasPara('Project', ['p']), 'p2');
    assert.equal(aliasPara('Project', ['p', 'p2']), 'p3');
    assert.equal(aliasPara('time_entry', []), 'te');
    assert.equal(tipoCampo('timestamp'), 'fechaHora');
    assert.equal(tipoCampo('int4'), 'numero');
    assert.equal(tipoCampo('bool'), 'logico');
    assert.equal(tipoCampo('uuid'), 'texto');
    assert.equal(tipoCampo('_text'), 'otro');
});

test('uniones sugeridas por clave foránea, en los dos sentidos', () => {
    const tablas: TablaConCampos[] = [
        { nombreTabla: 'Project', campos: [{ nombreCampo: 'id', tipoDato: 'text' }, { nombreCampo: 'clientId', tipoDato: 'text', esClaveForanea: true, referenciaTabla: 'HdbClient', referenciaCampo: 'id' }] },
        { nombreTabla: 'HdbClient', campos: [{ nombreCampo: 'id', tipoDato: 'text' }] },
        { nombreTabla: 'TimeEntry', campos: [{ nombreCampo: 'projectId', tipoDato: 'text', esClaveForanea: true, referenciaTabla: 'Project', referenciaCampo: 'id' }] },
    ];
    const def = base();
    const s = unionesSugeridas(def, tablas);
    assert.deepEqual(s.map(x => `${x.sentido}:${x.desde.alias}.${x.desde.campo}>${x.tabla}.${x.campoHasta}`), [
        'muchos_a_uno:p.clientId>HdbClient.id',
        'uno_a_muchos:p.id>TimeEntry.projectId',
    ]);
    const { def: unida, union } = agregarUnionSugerida(def, s[0], tablas);
    assert.equal(union.alias, 'hc');
    assert.equal(union.tipo, 'izquierda');
    // Ya unida: no se vuelve a sugerir.
    assert.equal(unionesSugeridas(unida, tablas).some(x => x.tabla === 'HdbClient'), false);
});

test('textos del editor', () => {
    assert.equal(describirRegla({ id: 'r', tipo: 'regla', ref: { alias: 'p', campo: 'estado' }, operador: 'distinto', valor: 'finalizado' }), "p.estado no es 'finalizado'");
    assert.equal(describirRegla({ id: 'r', tipo: 'regla', ref: { alias: 'p', campo: 'fecha' }, operador: 'mayor_igual', valor: '{{INICIO_MES}}' }), 'p.fecha desde {{INICIO_MES}}');
    assert.equal(describirRegla({ id: 'r', tipo: 'regla', ref: { alias: 'p', campo: 'tipo' }, operador: 'en', valores: ['A', 'B', 'C', 'D'] }), "p.tipo es uno de 'A', 'B' y 2 más");
    assert.equal(describirRegla({ id: 'r', tipo: 'regla', ref: { alias: 'p', campo: 'horas', tipo: 'numero' }, operador: 'mayor', valor: '8' }), 'p.horas mayor que 8');
    assert.deepEqual(nombresDeSalida({ ...base(), columnas: [{ id: 'a', ref: { alias: 'p', campo: 'x' }, nombre: 'n' }, { id: 'b', ref: { alias: 'p', campo: 'y' }, nombre: 'n' }] }).map(s => s.nombre), ['n', 'n_2']);
});
