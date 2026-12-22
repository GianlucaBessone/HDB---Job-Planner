import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilarVisual, definicionVacia, reglasDe, type TablaConCampos } from '@/lib/datos/compilador';
import { analizarSQL } from '@/lib/datos/analizarSQL';
import { resolverVariables } from '@/lib/datos/variables';
import {
    actualizarCalculado,
    actualizarCondicionResumen,
    agregarCalculado,
    agregarColumnas,
    agregarCondicionResumen,
    agregarDimension,
    agregarGrupo,
    agregarMedida,
    agregarOrden,
    agregarRegla,
    agregarUnion,
    actualizarMedida,
    actualizarRegla,
    alternarConector,
    conTablaPrincipal,
    dependenciasDeUnion,
    moverColumna,
    quitarCalculado,
    quitarElemento,
    quitarFiltro,
    quitarUnion,
    refCalculado,
    renombrarAlias,
    sinResumen,
    usosDeCalculado,
} from '@/lib/datos/edicionVisual';

const tablas: TablaConCampos[] = [
    { nombreTabla: 'Project', campos: [
        { nombreCampo: 'id', tipoDato: 'text' },
        { nombreCampo: 'nombre', tipoDato: 'text' },
        { nombreCampo: 'clientId', tipoDato: 'text', esClaveForanea: true, referenciaTabla: 'HdbClient', referenciaCampo: 'id' },
        { nombreCampo: 'fechaInicio', tipoDato: 'timestamp' },
    ] },
    { nombreTabla: 'HdbClient', campos: [{ nombreCampo: 'id', tipoDato: 'text' }, { nombreCampo: 'nombre', tipoDato: 'text' }] },
    { nombreTabla: 'TimeEntry', campos: [
        { nombreCampo: 'id', tipoDato: 'text' },
        { nombreCampo: 'projectId', tipoDato: 'text', esClaveForanea: true, referenciaTabla: 'Project', referenciaCampo: 'id' },
        { nombreCampo: 'horas', tipoDato: 'float8' },
    ] },
    { nombreTabla: 'Almacen', campos: [{ nombreCampo: 'id', tipoDato: 'text' }] },
];

test('tabla principal: empieza de cero y conserva el límite', () => {
    const def = conTablaPrincipal({ ...definicionVacia(), limite: 50 }, 'Project');
    assert.deepEqual(def.tabla, { tabla: 'Project', alias: 'p' });
    assert.equal(def.limite, 50);
    assert.equal(def.columnas.length, 0);
});

test('unir: con clave foránea la condición sale completa; sin ella queda para completar', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    const c = agregarUnion(def, 'HdbClient', tablas);
    assert.equal(c.union.alias, 'hc');
    assert.equal(c.union.tipo, 'izquierda');
    assert.deepEqual(c.union.condiciones.map(x => `${x.desde.alias}.${x.desde.campo}=${x.hasta.alias}.${x.hasta.campo}`), ['p.clientId=hc.id']);
    const t = agregarUnion(c.def, 'TimeEntry', tablas);
    assert.deepEqual(t.union.condiciones.map(x => `${x.desde.alias}.${x.desde.campo}=${x.hasta.alias}.${x.hasta.campo}`), ['p.id=te.projectId']);
    const a = agregarUnion(t.def, 'Almacen', tablas);
    assert.equal(a.union.condiciones.length, 0);
    def = a.def;
    assert.match(compilarVisual(def).problemas.join(' '), /Almacen.*no tiene condición/);
});

test('quitar una unión arrastra lo que dependía de ella', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    const c = agregarUnion(def, 'HdbClient', tablas);
    def = c.def;
    // Una unión que pasa por hc.
    def = { ...def, uniones: [...def.uniones, { id: 'u2', tabla: 'Almacen', alias: 'a', tipo: 'interna', condiciones: [{ desde: { alias: 'hc', campo: 'id' }, hasta: { alias: 'a', campo: 'id' } }] }] };
    def = agregarColumnas(def, [{ alias: 'p', campo: 'nombre' }, { alias: 'hc', campo: 'nombre' }, { alias: 'a', campo: 'id' }]).def;
    def = agregarRegla(def, def.filtros.id, { alias: 'hc', campo: 'nombre', tipo: 'texto' }).def;
    const idColCliente = def.columnas[1].id;
    def = agregarOrden(def, idColCliente, 'desc').def;

    const dep = dependenciasDeUnion(def, c.union.id);
    assert.deepEqual(dep.uniones, ['Almacen (a)']);
    assert.equal(dep.elementos, 4); // 2 columnas, 1 filtro, 1 orden

    const sin = quitarUnion(def, c.union.id);
    assert.equal(sin.uniones.length, 0);
    assert.deepEqual(sin.columnas.map(x => x.ref.campo), ['nombre']);
    assert.equal(sin.filtros.reglas.length, 0);
    assert.equal(sin.orden.length, 0);
    assert.ok(compilarVisual(sin).sql);
});

test('renombrar un alias lo cambia en toda la definición', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    def = agregarUnion(def, 'HdbClient', tablas).def;
    def = agregarColumnas(def, [{ alias: 'hc', campo: 'nombre' }]).def;
    def = agregarRegla(def, def.filtros.id, { alias: 'p', campo: 'nombre', tipo: 'texto' }).def;
    const r = renombrarAlias(def, 'p', 'proy');
    assert.ok(r);
    assert.equal(r!.tabla!.alias, 'proy');
    assert.equal(r!.uniones[0].condiciones[0].desde.alias, 'proy');
    assert.match(compilarVisual({ ...r!, filtros: { ...r!.filtros, reglas: [] } }).sql!, /FROM "Project" AS "proy"\nLEFT JOIN "HdbClient" AS "hc" ON "proy"\."clientId" = "hc"\."id"/);
    assert.equal(renombrarAlias(def, 'p', 'hc'), null, 'alias repetido');
    assert.equal(renombrarAlias(def, 'p', 'Mayúscula'), null, 'alias no válido');
});

test('columnas: no se repiten y se reordenan', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    def = agregarColumnas(def, [{ alias: 'p', campo: 'id' }, { alias: 'p', campo: 'nombre' }]).def;
    assert.equal(agregarColumnas(def, [{ alias: 'p', campo: 'id' }]).ids.length, 0);
    def = moverColumna(def, 1, 0);
    assert.deepEqual(def.columnas.map(c => c.ref.campo), ['nombre', 'id']);
    assert.equal(moverColumna(def, 0, 5), def);
});

test('filtros: grupos anidados, conector, actualizar y quitar', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    def = agregarColumnas(def, [{ alias: 'p', campo: 'nombre' }]).def;
    const r1 = agregarRegla(def, def.filtros.id, { alias: 'p', campo: 'fechaInicio', tipo: 'fechaHora' });
    def = r1.def;
    const g = agregarGrupo(def, def.filtros.id);
    def = g.def;
    const r2 = agregarRegla(def, g.id, { alias: 'p', campo: 'nombre', tipo: 'texto' });
    def = actualizarRegla(r2.def, r2.id, { valor: 'Obra' });
    const r3 = agregarRegla(def, g.id, { alias: 'p', campo: 'nombre', tipo: 'texto' });
    def = actualizarRegla(r3.def, r3.id, { operador: 'contiene', valor: 'Planta' });
    def = actualizarRegla(def, r1.id, { valor: '{{INICIO_ANIO}}' });

    const sql = compilarVisual(def).sql!;
    assert.match(sql, /WHERE timezone\('America\/Argentina\/Buenos_Aires', timezone\('UTC', "p"\."fechaInicio"\)\)::date >= \{\{INICIO_ANIO\}\} AND \("p"\."nombre" = 'Obra' OR "p"\."nombre" ILIKE '%Planta%'\)/);

    def = alternarConector(def, g.id);
    assert.match(compilarVisual(def).sql!, /\("p"\."nombre" = 'Obra' AND "p"\."nombre" ILIKE '%Planta%'\)/);

    def = quitarFiltro(def, g.id);
    assert.equal(def.filtros.reglas.length, 1);
    def = quitarFiltro(def, def.filtros.id);
    assert.equal(def.filtros.reglas.length, 0);
});

test('resumen: fechas por mes, conteo sin columna, quitar arrastra el orden', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    const d = agregarDimension(def, { alias: 'p', campo: 'fechaInicio', tipo: 'fechaHora' });
    assert.equal(d.def.resumen.dimensiones[0].fecha, 'mes');
    const m = agregarMedida(d.def, 'contar');
    assert.equal(m.def.resumen.medidas[0].ref, undefined);
    def = agregarOrden(m.def, m.id, 'desc').def;
    assert.match(compilarVisual(def).sql!, /ORDER BY "cantidad" DESC NULLS LAST/);

    def = actualizarMedida(def, m.id, { funcion: 'suma', ref: { alias: 'p', campo: 'id', tipo: 'texto' } });
    assert.match(compilarVisual(def).problemas.join(' '), /Suma necesita una columna numérica/);
    def = actualizarMedida(def, m.id, { funcion: 'contar' });
    assert.equal(def.resumen.medidas[0].ref, undefined);

    assert.equal(quitarElemento(def, 'medida', m.id).orden.length, 0);
    const sinRes = sinResumen(def);
    assert.equal(sinRes.resumen.medidas.length + sinRes.resumen.dimensiones.length + sinRes.orden.length, 0);
});

test('campos calculados: se usan como columnas, filtros, medidas y agrupaciones', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    def = agregarUnion(def, 'TimeEntry', tablas).def;
    const c = agregarCalculado(def);
    def = actualizarCalculado(c.def, c.id, { nombre: 'horas_dia', formula: 'REDONDEAR(te.horas / 8, 1)', columnas: [{ alias: 'te', campo: 'horas', tipo: 'numero' }] }, 'numero');
    const calc = def.calculados[0];
    assert.equal(calc.nombre, 'horas_dia');
    const ref = refCalculado(calc, 'numero');
    def = agregarColumnas(def, [{ alias: 'p', campo: 'nombre' }, ref]).def;
    def = agregarColumnas(def, [ref]).def; // no se repite
    assert.equal(def.columnas.length, 2);
    const r = agregarRegla(def, def.filtros.id, ref);
    def = actualizarRegla(r.def, r.id, { operador: 'mayor', valor: '2' });
    const expr = 'ROUND((("te"."horas")::numeric / NULLIF((8)::numeric, 0))::numeric, 1)';
    assert.equal(compilarVisual(def).sql, [
        `SELECT "p"."nombre" AS "nombre",`,
        `       (${expr}) AS "horas_dia"`,
        `FROM "Project" AS "p"`,
        `LEFT JOIN "TimeEntry" AS "te" ON "p"."id" = "te"."projectId"`,
        `WHERE (${expr}) > 2`,
    ].join('\n'));

    // Renombrar el campo cambia el nombre en las referencias; renombrar el alias cambia la fórmula.
    def = actualizarCalculado(def, calc.id, { nombre: 'jornadas' }, 'numero');
    assert.equal(def.columnas[1].ref.campo, 'jornadas');
    assert.match(compilarVisual(def).sql!, /AS "jornadas"/);
    def = renombrarAlias(def, 'te', 'he')!;
    assert.equal(def.calculados[0].formula, 'REDONDEAR(he.horas / 8, 1)');
    assert.equal(def.calculados[0].columnas[0].alias, 'he');
    assert.ok(compilarVisual(def).sql);

    // Resumir por un calculado de texto y sumar uno numérico.
    const t = agregarCalculado(def, "SI(p.nombre = 'x', 'X', 'otro')");
    def = actualizarCalculado(t.def, t.id, { columnas: [{ alias: 'p', campo: 'nombre', tipo: 'texto' }] }, 'texto');
    def = agregarDimension(def, refCalculado(def.calculados[1], 'texto')).def;
    def = agregarMedida(def, 'suma', refCalculado(def.calculados[0], 'numero')).def;
    const resumen = compilarVisual(def).sql!;
    assert.match(resumen, /GROUP BY \(CASE WHEN \("p"\."nombre" = 'x'\) THEN 'X' ELSE 'otro' END\)/);
    assert.match(resumen, /SUM\(\(ROUND/);
    assert.match(resumen, /AS "suma_jornadas"/);

    // Quitar el calculado quita lo que lo usa; quitar la unión, el calculado que lee esa tabla.
    assert.equal(usosDeCalculado(def, calc.id), 3);
    const sin = quitarCalculado(def, calc.id);
    assert.equal(sin.calculados.length, 1);
    assert.equal(sin.columnas.length, 1);
    assert.equal(sin.resumen.medidas.length, 0);
    const dep = dependenciasDeUnion(def, def.uniones[0].id);
    assert.deepEqual(dep.calculados, ['jornadas']);
    const sinUnion = quitarUnion(def, def.uniones[0].id);
    assert.deepEqual(sinUnion.calculados.map(x => x.nombre), ['calculado']);
    assert.equal(reglasDe(sinUnion.filtros).length, 0);
});

test('campos calculados: errores de la fórmula, nombres y tipos', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    const c = agregarCalculado(def, 'p.nombre * 2');
    def = actualizarCalculado(c.def, c.id, { columnas: [{ alias: 'p', campo: 'nombre', tipo: 'texto' }] });
    def = agregarColumnas(def, [refCalculado(def.calculados[0])]).def;
    assert.deepEqual(compilarVisual(def).problemas, ['Campo calculado "calculado": "*" necesita un número y "p.nombre" es un texto.']);
    const d = agregarCalculado(def, '1');
    def = actualizarCalculado(d.def, d.id, { nombre: 'Calculado' });
    assert.ok(compilarVisual(def).problemas.includes('Hay dos campos calculados con el nombre "Calculado".'));
    // Si deja de ser fecha, la agrupación por mes se quita.
    let f = conTablaPrincipal(definicionVacia(), 'Project');
    const fc = agregarCalculado(f, 'FECHA(p.fechaInicio)');
    f = actualizarCalculado(fc.def, fc.id, { columnas: [{ alias: 'p', campo: 'fechaInicio', tipo: 'fechaHora' }] }, 'fecha');
    f = agregarDimension(f, refCalculado(f.calculados[0], 'fecha')).def;
    assert.equal(f.resumen.dimensiones[0].fecha, 'mes');
    assert.match(compilarVisual(f).sql!, /date_trunc\('month', \(timezone/);
    f = actualizarCalculado(f, fc.id, { formula: 'ANIO(p.fechaInicio)' }, 'numero');
    assert.equal(f.resumen.dimensiones[0].fecha, undefined);
    // Un filtro con un operador que no corresponde al tipo nuevo no compila.
    const r = agregarRegla(f, f.filtros.id, refCalculado(f.calculados[0], 'numero'));
    f = actualizarRegla(r.def, r.id, { operador: 'contiene', valor: '2' });
    assert.ok(compilarVisual(f).problemas.some(p => p === 'El filtro sobre "calculado" usa "contiene", que no corresponde a un número.'));
});

test('condiciones del resumen: HAVING sobre medidas numéricas', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    def = agregarDimension(def, { alias: 'p', campo: 'nombre', tipo: 'texto' }).def;
    def = agregarMedida(def, 'contar').def;
    def = agregarMedida(def, 'maximo', { alias: 'p', campo: 'fechaInicio', tipo: 'fechaHora' }).def;
    const [cantidad, maximo] = def.resumen.medidas.map(m => m.id);
    const h = agregarCondicionResumen(def, cantidad);
    def = actualizarCondicionResumen(h.def, h.id, { valor: '5' });
    const h2 = agregarCondicionResumen(def, cantidad);
    def = actualizarCondicionResumen(h2.def, h2.id, { operador: 'entre', valor: '1', valor2: '{{MES_ACTUAL}}' });
    const sql = compilarVisual(def).sql!;
    assert.match(sql, /GROUP BY "p"\."nombre"\nHAVING COUNT\(\*\) > 5 AND COUNT\(\*\) BETWEEN 1 AND \{\{MES_ACTUAL\}\}$/);
    assert.ok(analizarSQL(resolverVariables(sql, [], {})).valido);
    // Sin valor, con texto o sobre una fecha: problemas en palabras.
    const h3 = agregarCondicionResumen(def, maximo);
    def = actualizarCondicionResumen(h3.def, h3.id, { valor: '2026-01-01' });
    assert.deepEqual(compilarVisual(def).problemas, ['Las condiciones del resumen comparan números: "Máximo de p.fechaInicio" no lo es.']);
    def = actualizarCondicionResumen(def, h.id, { valor: 'cinco' });
    assert.ok(compilarVisual(def).problemas.includes('El valor "cinco" de la condición sobre "Cantidad de filas" no es un número.'));
    // Dejar "entre" quita el segundo valor; quitar la medida quita sus condiciones.
    assert.equal(actualizarCondicionResumen(def, h2.id, { operador: 'mayor' }).resumen.condiciones[1].valor2, undefined);
    const sinCantidad = quitarElemento(def, 'medida', cantidad);
    assert.deepEqual(sinCantidad.resumen.condiciones.map(c => c.id), [h3.id]);
    assert.equal(quitarElemento(def, 'condicion', h.id).resumen.condiciones.length, 2);
    assert.equal(sinResumen(def).resumen.condiciones.length, 0);
});

test('todo lo que arma el constructor pasa el validador de consultas', () => {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    const u = agregarUnion(def, 'HdbClient', tablas);
    def = agregarUnion(u.def, 'TimeEntry', tablas).def;
    def = { ...def, uniones: def.uniones.map((x, i) => (i === 1 ? { ...x, tipo: 'interna' as const } : x)) };
    const fecha = { alias: 'p', campo: 'fechaInicio', tipo: 'fechaHora' as const };
    const nombre = { alias: 'hc', campo: 'nombre', tipo: 'texto' as const };
    const horas = { alias: 'te', campo: 'horas', tipo: 'numero' as const };
    const operaciones: [Parameters<typeof actualizarRegla>[2], typeof fecha | typeof nombre | typeof horas][] = [
        [{ operador: 'entre', valor: '{{INICIO_MES}}', valor2: '2026-12-31' }, fecha],
        [{ operador: 'contiene', valor: "O'Brien 50%_" }, nombre],
        [{ operador: 'empieza', valor: 'Ob' }, nombre],
        [{ operador: 'contiene', valor: '{{FECHA_ACTUAL}}' }, nombre],
        [{ operador: 'termina', valor: '{{ANIO_ACTUAL}}' }, nombre],
        [{ operador: 'no_en', valores: ['1', '2,5'] }, horas],
        [{ operador: 'no_vacio' }, horas],
        [{ operador: 'distinto', valor: '{{ANIO_ACTUAL}}' }, horas],
    ];
    const g = agregarGrupo(def, def.filtros.id);
    def = g.def;
    operaciones.forEach(([cambios, ref], i) => {
        const r = agregarRegla(def, i % 2 === 0 ? def.filtros.id : g.id, ref);
        def = actualizarRegla(r.def, r.id, cambios);
    });
    for (const fechaPor of ['dia', 'semana', 'mes', 'trimestre', 'anio'] as const) {
        let d = agregarDimension(def, fecha).def;
        d = { ...d, resumen: { ...d.resumen, dimensiones: d.resumen.dimensiones.map(x => ({ ...x, fecha: fechaPor })) } };
        d = agregarDimension(d, nombre).def;
        for (const f of ['contar', 'contar_valores', 'contar_distintos', 'suma', 'promedio', 'minimo', 'maximo'] as const) d = agregarMedida(d, f, horas).def;
        const m = d.resumen.medidas[3].id;
        d = { ...agregarOrden(d, m, 'desc').def, limite: 100 };
        const h = agregarCondicionResumen(d, d.resumen.medidas[0].id);
        d = actualizarCondicionResumen(h.def, h.id, { operador: 'mayor_igual', valor: '2' });
        const c = agregarCalculado(d, "SI(te.horas > 8, 'larga', 'corta') & ' ' & ANIO(p.fechaInicio)");
        d = actualizarCalculado(c.def, c.id, { columnas: [horas, fecha] }, 'texto');
        d = agregarDimension(d, refCalculado(d.calculados[0], 'texto')).def;
        d = agregarMedida(d, 'contar_distintos', refCalculado(d.calculados[0])).def;
        const r = compilarVisual(d, { zonaHoraria: 'America/Argentina/Buenos_Aires' });
        assert.ok(r.sql, r.problemas.join(' '));
        const analisis = analizarSQL(resolverVariables(r.sql!, [], { zonaHoraria: 'America/Argentina/Buenos_Aires' }));
        assert.ok(analisis.valido, `${fechaPor}: ${analisis.errores.join(' ')}\n${r.sql}`);
    }
    // Sin resumir, con columnas de las tres tablas.
    const sinResumir = agregarColumnas(def, [{ alias: 'p', campo: 'nombre' }, nombre, horas, fecha]).def;
    const r = compilarVisual(sinResumir);
    assert.ok(analizarSQL(resolverVariables(r.sql!, [], {})).valido);
});
