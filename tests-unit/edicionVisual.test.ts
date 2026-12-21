import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilarVisual, definicionVacia, type TablaConCampos } from '@/lib/datos/compilador';
import { analizarSQL } from '@/lib/datos/analizarSQL';
import { resolverVariables } from '@/lib/datos/variables';
import {
    agregarColumnas,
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
    quitarElemento,
    quitarFiltro,
    quitarUnion,
    renombrarAlias,
    sinResumen,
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
