import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analizarFormula, columnasDeFormula, compilarFormula, nombreFuncion, FUNCIONES_FORMULA, type ContextoFormula } from '@/lib/datos/formulas';
import { analizarSQL } from '@/lib/datos/analizarSQL';
import { resolverVariables } from '@/lib/datos/variables';
import type { TipoCampo } from '@/lib/datos/compilador';

const TIPOS: Record<string, TipoCampo> = {
    'p.horasConsumidas': 'numero',
    'p.horasEstimadas': 'numero',
    'p.nombre': 'texto',
    'p.codigo': 'texto',
    'p.estado': 'texto',
    'p.activo': 'logico',
    'p.createdAt': 'fechaHora',
    'p.updatedAt': 'fechaHora',
    'p.fechaInicio': 'fecha',
    'p.raro': 'otro',
    'hc.razonSocial': 'texto',
};
const ctx: ContextoFormula = {
    zona: 'America/Argentina/Buenos_Aires',
    tipoColumna: (alias, campo) => (alias === 'p' || alias === 'hc' ? TIPOS[`${alias}.${campo}`] : null),
};
const sql = (f: string) => {
    const r = compilarFormula(f, ctx);
    if (r.error) throw new Error(`${f}: ${r.error.mensaje}`);
    return r.resultado!;
};
const error = (f: string) => {
    const r = compilarFormula(f, ctx);
    assert.ok(r.error, `se esperaba un error en ${f}`);
    return r.error!;
};

test('aritmética: paréntesis, división decimal y sin error por cero', () => {
    assert.deepEqual(sql('p.horasConsumidas * 2 + 1'), { sql: '(("p"."horasConsumidas" * 2) + 1)', tipo: 'numero' });
    assert.equal(sql('p.horasConsumidas / p.horasEstimadas').sql, '("p"."horasConsumidas")::numeric / NULLIF(("p"."horasEstimadas")::numeric, 0)');
    assert.equal(sql('(p.horasConsumidas + 1) * 2').sql, '(("p"."horasConsumidas" + 1) * 2)');
    assert.equal(sql('-p.horasConsumidas').sql, '(-"p"."horasConsumidas")');
    assert.equal(sql('2.5 * 3').sql, '(2.5 * 3)');
});

test('funciones: SI, SI_VACIO, REDONDEAR, Y/O/NO, MAYOR, textos', () => {
    assert.deepEqual(sql("SI(p.horasConsumidas > 100, 'Alta', 'Normal')"), {
        sql: `CASE WHEN ("p"."horasConsumidas" > 100) THEN 'Alta' ELSE 'Normal' END`, tipo: 'texto',
    });
    assert.equal(sql("si(p.activo, 'sí')").sql, `CASE WHEN "p"."activo" THEN 'sí' END`);
    assert.equal(sql('SI_VACIO(p.horasConsumidas, 0)').sql, 'COALESCE("p"."horasConsumidas", 0)');
    assert.equal(sql('REDONDEAR(p.horasConsumidas / 8; 1)').sql, 'ROUND((("p"."horasConsumidas")::numeric / NULLIF((8)::numeric, 0))::numeric, 1)');
    assert.equal(sql('REDONDEAR(p.horasConsumidas)').sql, 'ROUND(("p"."horasConsumidas")::numeric, 0)');
    assert.equal(sql("Y(p.activo, p.estado = 'activo')").sql, `("p"."activo" AND ("p"."estado" = 'activo'))`);
    assert.equal(sql('NO(ESVACIO(p.nombre))').sql, '(NOT ("p"."nombre" IS NULL))');
    assert.equal(sql('MAYOR(p.horasConsumidas, 0)').sql, 'GREATEST("p"."horasConsumidas", 0)');
    assert.deepEqual(sql("p.codigo & ' - ' & p.nombre"), { sql: `concat(concat("p"."codigo", ' - '), "p"."nombre")`, tipo: 'texto' });
    assert.equal(sql('MAYUSCULAS(p.nombre)').sql, 'upper("p"."nombre")');
    assert.equal(sql('LARGO(p.horasConsumidas)').sql, 'length(("p"."horasConsumidas")::text)');
    assert.equal(sql('"doble ""comilla"""').sql, `'doble "comilla"'`);
    assert.equal(sql("'it''s'").sql, `'it''s'`);
});

test('fechas: en la hora local del dataset', () => {
    const local = `timezone('America/Argentina/Buenos_Aires', timezone('UTC', "p"."createdAt"))::date`;
    assert.deepEqual(sql('AÑO(p.createdAt)'), { sql: `date_part('year', ${local})::int`, tipo: 'numero' });
    assert.equal(sql('MES(p.fechaInicio)').sql, `date_part('month', "p"."fechaInicio")::int`);
    assert.equal(sql('días_entre(p.createdAt, HOY())').sql, `(timezone('America/Argentina/Buenos_Aires', now())::date - ${local})`);
    assert.deepEqual(sql('FECHA(p.createdAt)'), { sql: local, tipo: 'fecha' });
    assert.deepEqual(sql('p.fechaInicio + 30'), { sql: '("p"."fechaInicio" + (30)::int)', tipo: 'fecha' });
    assert.deepEqual(sql('p.fechaInicio - p.createdAt'), { sql: `("p"."fechaInicio" - ${local})`, tipo: 'numero' });
    // Dos fechas y horas se comparan con la hora; con una fecha, por día.
    assert.equal(sql('p.updatedAt > p.createdAt').sql, '("p"."updatedAt" > "p"."createdAt")');
    assert.equal(sql('p.createdAt >= p.fechaInicio').sql, `(${local} >= "p"."fechaInicio")`);
    assert.deepEqual(sql('{{INICIO_MES}}'), { sql: '{{INICIO_MES}}::date', tipo: 'fecha' });
    assert.equal(sql("p.fechaInicio >= '2026-01-01'").sql, `("p"."fechaInicio" >= '2026-01-01'::date)`);
    assert.equal(sql("'2026-01-01' < p.createdAt").sql, `('2026-01-01'::date < ${local})`);
    assert.equal(error("p.fechaInicio = '2026-02-30'").mensaje, '"2026-02-30" no es una fecha válida.');
    assert.equal(sql('p.createdAt >= {{INICIO_MES}}').sql, `(${local} >= {{INICIO_MES}}::date)`);
    // SI con una fecha y una fecha y hora: las dos como día local.
    assert.deepEqual(sql('SI(p.activo, p.fechaInicio, p.createdAt)'), { sql: `CASE WHEN "p"."activo" THEN "p"."fechaInicio" ELSE ${local} END`, tipo: 'fecha' });
    assert.equal(sql('SI_VACIO(p.updatedAt, p.createdAt)').tipo, 'fechaHora');
});

test('errores en palabras y con la posición', () => {
    assert.deepEqual(error("p.nombre * 2"), { mensaje: '"*" necesita un número y "p.nombre" es un texto.', desde: 0, hasta: 8 });
    assert.equal(error('SI(p.horasConsumidas, 1, 2)').mensaje, 'SI necesita un sí/no y "p.horasConsumidas" es un número.');
    assert.equal(error("SI(p.activo, 1, 'no')").mensaje, 'SI devuelve valores de distinto tipo: "1" es un número y "\'no\'" es un texto.');
    assert.equal(error("p.estado = 3").mensaje, 'No se puede comparar un texto ("p.estado") con un número ("3").');
    assert.equal(error('x.nombre').mensaje, 'No hay ninguna tabla con el alias "x" en la consulta.');
    assert.equal(error('horasConsumidas * 2').mensaje, '"horasConsumidas" no es una columna: escribí la tabla y la columna, por ejemplo p.horasConsumidas.');
    assert.equal(error('REDONDEO(p.horasConsumidas)').mensaje, 'No existe la función REDONDEO. ¿Quisiste decir REDONDEAR?');
    assert.equal(error('SI(p.activo)').mensaje, 'SI lleva de 2 a 3 valores: SI(condición, si es verdad, si no).');
    assert.equal(error('HOY(1)').mensaje, 'HOY lleva ningún valor: HOY().');
    assert.equal(error('REDONDEAR(p.horasConsumidas, p.horasEstimadas)').mensaje, 'Los decimales de REDONDEAR tienen que ser un número entero entre -6 y 10.');
    assert.equal(error('(p.horasConsumidas + 1').mensaje, 'Falta cerrar el paréntesis.');
    assert.equal(error('p.horasConsumidas 2').mensaje, 'Sobra "2": ¿falta un operador o una coma?');
    assert.equal(error("'abierto").mensaje, 'Falta cerrar el texto con \'.');
    assert.equal(error('p.horasConsumidas; DROP TABLE x').mensaje, 'Sobra ";": ¿falta un operador o una coma?');
    assert.equal(error('{{FILTRO_CLIENTE}}').mensaje, '{{FILTRO_CLIENTE}} no es una variable del sistema. En las fórmulas se pueden usar las de fecha y las numéricas.');
    assert.equal(error('1 < 2 < 3').mensaje, 'Una comparación por vez: para varias, usá Y(…) u O(…).');
    assert.equal(error('p.activo > FALSO').mensaje, 'Un sí/no solo se compara con = o <>.');
    assert.equal(error('').mensaje, 'Escribí la fórmula.');
    assert.equal(error('SI').mensaje, 'Falta abrir el paréntesis: SI(condición, si es verdad, si no).');
    assert.equal(error('p.nombre @ 2').mensaje, '"@" no se puede usar en una fórmula.');
});

test('lo que no está en el lenguaje no llega al SQL', () => {
    // No hay forma de escribir SQL: comillas dobles son texto, no identificadores, y no hay funciones de SQL.
    assert.equal(sql('"p.nombre"').sql, `'p.nombre'`);
    assert.equal(error('pg_sleep(1)').mensaje, 'No existe la función PG_SLEEP.');
    assert.equal(error('p.nombre -- comentario').mensaje, '"comentario" no es una columna: escribí la tabla y la columna, por ejemplo p.comentario.');
    // Una columna de tipo desconocido se acepta sin conversiones.
    assert.equal(sql('p.raro + 1').sql, '("p"."raro" + 1)');
});

test('columnas usadas, nombres normalizados y catálogo', () => {
    assert.deepEqual(columnasDeFormula('SI(p.activo, hc.razonSocial, p.nombre) & p.nombre').map(c => `${c.alias}.${c.campo}`), ['p.activo', 'hc.razonSocial', 'p.nombre']);
    assert.deepEqual(columnasDeFormula('SI(('), []);
    assert.equal(nombreFuncion('Año'), 'ANIO');
    assert.equal(nombreFuncion('días_entre'), 'DIAS_ENTRE');
    assert.equal(analizarFormula('MES(p.createdAt)').error, null);
    // Cada función de la ayuda tiene un ejemplo que funciona.
    for (const f of FUNCIONES_FORMULA) assert.ok(sql(f.ejemplo), f.nombre);
});

test('todo lo que generan las fórmulas pasa el validador de consultas', () => {
    const formulas = [
        ...FUNCIONES_FORMULA.map(f => f.ejemplo),
        'p.horasConsumidas / p.horasEstimadas',
        'p.fechaInicio + 30',
        'p.fechaInicio - p.createdAt',
        'p.createdAt >= {{INICIO_MES}}',
        'SI(p.activo, p.fechaInicio, p.createdAt)',
        "p.codigo & ' - ' & p.nombre",
        'REDONDEAR(-p.horasConsumidas, -2)',
        'ANIO({{FECHA_ACTUAL}}) = {{ANIO_ACTUAL}}',
        "SI(Y(p.activo, NO(ESVACIO(p.nombre))), MAYUSCULAS(p.nombre), 'sin nombre')",
    ];
    for (const f of formulas) {
        const expr = sql(f).sql;
        const consulta = resolverVariables(`SELECT ${expr} AS "x"\nFROM "Project" AS "p"\nLEFT JOIN "HdbClient" AS "hc" ON "p"."clientId" = "hc"."id"`, [], { zonaHoraria: ctx.zona });
        const r = analizarSQL(consulta);
        assert.equal(r.valido, true, `${f}\n${consulta}\n${r.errores.join('\n')}`);
    }
});
