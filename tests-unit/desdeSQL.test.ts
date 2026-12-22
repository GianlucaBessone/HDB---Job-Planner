import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilarVisual, definicionVacia, type DefinicionVisualV2, type TablaConCampos } from '@/lib/datos/compilador';
import { definicionDesdeSQL, type TablaConocida } from '@/lib/datos/desdeSQL';
import {
    actualizarCalculado,
    actualizarCondicionResumen,
    actualizarRegla,
    agregarCalculado,
    agregarColumnas,
    agregarCondicionResumen,
    agregarDimension,
    agregarGrupo,
    agregarMedida,
    agregarOrden,
    agregarRegla,
    agregarUnion,
    conTablaPrincipal,
    conservarCalculados,
    refCalculado,
} from '@/lib/datos/edicionVisual';

const ZONA = 'America/Argentina/Buenos_Aires';

const tablas: TablaConCampos[] = [
    { nombreTabla: 'Project', campos: [
        { nombreCampo: 'id', tipoDato: 'text' },
        { nombreCampo: 'nombre', tipoDato: 'text' },
        { nombreCampo: 'clientId', tipoDato: 'text', esClaveForanea: true, referenciaTabla: 'HdbClient', referenciaCampo: 'id' },
        { nombreCampo: 'fechaInicio', tipoDato: 'timestamp' },
        { nombreCampo: 'cierre', tipoDato: 'date' },
        { nombreCampo: 'activo', tipoDato: 'bool' },
    ] },
    { nombreTabla: 'HdbClient', campos: [{ nombreCampo: 'id', tipoDato: 'text' }, { nombreCampo: 'nombre', tipoDato: 'text' }] },
    { nombreTabla: 'TimeEntry', campos: [
        { nombreCampo: 'id', tipoDato: 'text' },
        { nombreCampo: 'projectId', tipoDato: 'text', esClaveForanea: true, referenciaTabla: 'Project', referenciaCampo: 'id' },
        { nombreCampo: 'horas', tipoDato: 'float8' },
        { nombreCampo: 'registrado', tipoDato: 'timestamptz' },
    ] },
];
const diccionario: TablaConocida[] = tablas.map(t => ({ nombre: t.nombreTabla, columnas: t.campos.map(c => ({ nombre: c.nombreCampo, tipoDato: c.tipoDato })) }));

function convertir(sql: string) {
    return definicionDesdeSQL(sql, { zonaHoraria: ZONA, diccionario });
}

/** Lo que arma el constructor vuelve igual: SQL → definición → el mismo SQL, sin avisos. */
function idaYVuelta(def: DefinicionVisualV2, etiqueta: string) {
    const ida = compilarVisual(def, { zonaHoraria: ZONA });
    assert.ok(ida.sql, `${etiqueta}: ${ida.problemas.join(' ')}`);
    const r = convertir(ida.sql!);
    assert.ok(r.representable, `${etiqueta}: ${'motivo' in r ? r.motivo : ''}\n${ida.sql}`);
    if (!r.representable) return;
    assert.deepEqual(r.avisos, [], `${etiqueta}\n${ida.sql}`);
    const vuelta = compilarVisual(r.definicion, { zonaHoraria: ZONA });
    assert.equal(vuelta.sql, ida.sql, etiqueta);
}

function base() {
    let def = conTablaPrincipal(definicionVacia(), 'Project');
    def = agregarUnion(def, 'HdbClient', tablas).def;
    def = agregarUnion(def, 'TimeEntry', tablas).def;
    return { ...def, uniones: def.uniones.map((x, i) => (i === 1 ? { ...x, tipo: 'interna' as const } : x)) };
}
const fecha = { alias: 'p', campo: 'fechaInicio', tipo: 'fechaHora' as const };
const registrado = { alias: 'te', campo: 'registrado', tipo: 'fechaHoraZona' as const };
const cierre = { alias: 'p', campo: 'cierre', tipo: 'fecha' as const };
const nombre = { alias: 'hc', campo: 'nombre', tipo: 'texto' as const };
const horas = { alias: 'te', campo: 'horas', tipo: 'numero' as const };
const activo = { alias: 'p', campo: 'activo', tipo: 'logico' as const };

test('ida y vuelta: filtros de todos los tipos, sin resumir', () => {
    let def = base();
    const operaciones: [Parameters<typeof actualizarRegla>[2], { alias: string; campo: string; tipo: any }][] = [
        [{ operador: 'entre', valor: '{{INICIO_MES}}', valor2: '2026-12-31' }, fecha],
        [{ operador: 'mayor_igual', valor: '{{INICIO_ANIO}}' }, registrado],
        [{ operador: 'igual', valor: '2026-01-31' }, cierre],
        [{ operador: 'contiene', valor: "O'Brien 50%_" }, nombre],
        [{ operador: 'empieza', valor: 'Ob' }, nombre],
        [{ operador: 'no_contiene', valor: 'baja' }, nombre],
        [{ operador: 'contiene', valor: '{{FECHA_ACTUAL}}' }, nombre],
        [{ operador: 'termina', valor: '{{ANIO_ACTUAL}}' }, nombre],
        [{ operador: 'no_en', valores: ['1', '2.5'] }, horas],
        [{ operador: 'en', valores: ['a', 'b'] }, nombre],
        [{ operador: 'no_vacio' }, horas],
        [{ operador: 'vacio' }, cierre],
        [{ operador: 'verdadero' }, activo],
        [{ operador: 'falso' }, activo],
        [{ operador: 'distinto', valor: '{{ANIO_ACTUAL}}' }, horas],
    ];
    const g = agregarGrupo(def, def.filtros.id);
    def = g.def;
    const g2 = agregarGrupo(def, g.id);
    def = { ...g2.def };
    operaciones.forEach(([cambios, ref], i) => {
        const r = agregarRegla(def, [def.filtros.id, g.id, g2.id][i % 3], ref);
        def = actualizarRegla(r.def, r.id, cambios);
    });
    def = agregarColumnas(def, [{ alias: 'p', campo: 'nombre' }, nombre, horas, fecha, registrado]).def;
    def = { ...agregarOrden(def, def.columnas[2].id, 'desc').def, limite: 250 };
    def = { ...def, columnas: def.columnas.map((c, i) => (i === 1 ? { ...c, nombre: 'cliente' } : c)) };
    idaYVuelta(def, 'filtros');
});

test('ida y vuelta: resumen con cada período, cada medida, condiciones y calculados', () => {
    for (const fechaPor of ['dia', 'semana', 'mes', 'trimestre', 'anio'] as const) {
        for (const columnaFecha of [fecha, registrado, cierre]) {
            let d = base();
            d = agregarDimension(d, columnaFecha).def;
            d = { ...d, resumen: { ...d.resumen, dimensiones: d.resumen.dimensiones.map(x => ({ ...x, fecha: fechaPor })) } };
            d = agregarDimension(d, nombre).def;
            for (const f of ['contar', 'contar_valores', 'contar_distintos', 'suma', 'promedio', 'minimo', 'maximo'] as const) d = agregarMedida(d, f, horas).def;
            d = { ...agregarOrden(d, d.resumen.medidas[3].id, 'desc').def, limite: 100 };
            const h = agregarCondicionResumen(d, d.resumen.medidas[0].id);
            d = actualizarCondicionResumen(h.def, h.id, { operador: 'mayor_igual', valor: '2' });
            const h2 = agregarCondicionResumen(d, d.resumen.medidas[4].id);
            d = actualizarCondicionResumen(h2.def, h2.id, { operador: 'entre', valor: '-1.5', valor2: '{{ANIO_ACTUAL}}' });
            const c = agregarCalculado(d, "SI(te.horas > 8, 'larga', 'corta') & ' ' & ANIO(p.fechaInicio)");
            d = actualizarCalculado(c.def, c.id, { nombre: 'tipo_jornada', columnas: [horas, fecha] }, 'texto');
            d = agregarDimension(d, refCalculado(d.calculados[0], 'texto')).def;
            d = agregarMedida(d, 'contar_distintos', refCalculado(d.calculados[0], 'texto')).def;
            d = { ...d, resumen: { ...d.resumen, medidas: d.resumen.medidas.map((m, i) => (i === 2 ? { ...m, nombre: 'distintos' } : m)) } };
            idaYVuelta(d, `${fechaPor} ${columnaFecha.campo}`);
        }
    }
});

test('ida y vuelta: campos calculados con todas las funciones del catálogo', () => {
    const formulas: [string, any][] = [
        ['REDONDEAR(te.horas / 8, 1)', 'numero'],
        ['ENTERO(te.horas * 2) + ABS(-3) - 1', 'numero'],
        ['MAYOR(te.horas, 1, 2)', 'numero'],
        ['MENOR(te.horas, 10)', 'numero'],
        ["SI_VACIO(hc.nombre, 'sin cliente')", 'texto'],
        ["SI(Y(te.horas > 1, O(p.activo, NO(ESVACIO(p.cierre)))), 'a', 'b')", 'texto'],
        ["CONCATENAR(MAYUSCULAS(hc.nombre), ' - ', MINUSCULAS(p.nombre))", 'texto'],
        ['LARGO(p.nombre)', 'numero'],
        ['TEXTO(te.horas)', 'texto'],
        ['MES(te.registrado) + DIA(p.cierre)', 'numero'],
        ['DIAS_ENTRE(p.fechaInicio, HOY())', 'numero'],
        ['FECHA(te.registrado)', 'fecha'],
        ['p.cierre + 30', 'fecha'],
        ["p.cierre >= '2026-01-01'", 'logico'],
        ['p.fechaInicio < {{INICIO_MES}}', 'logico'],
        ['SI(te.horas > {{ANIO_ACTUAL}}, te.horas)', 'numero'],
    ];
    let def = base();
    formulas.forEach(([f, tipo], i) => {
        const c = agregarCalculado(def, f);
        def = actualizarCalculado(c.def, c.id, { nombre: `f${i + 1}`, columnas: [fecha, registrado, cierre, nombre, horas, activo, { alias: 'p', campo: 'nombre', tipo: 'texto' }] }, tipo);
    });
    def = agregarColumnas(def, def.calculados.map(c => refCalculado(c))).def;
    const r = agregarRegla(def, def.filtros.id, refCalculado(def.calculados[13], 'logico'));
    def = actualizarRegla(r.def, r.id, { operador: 'verdadero' });
    idaYVuelta(def, 'calculados');
});

test('SQL escrito a mano: lo que se convierte', () => {
    const r = convertir(`
        select p.nombre, c.nombre as cliente, p."fechaInicio"
        from "Project" p
        left join "HdbClient" c on p."clientId" = c.id
        where p.activo = true and (p.nombre ilike '%obra%' or c.nombre like 'Ac%') and p.cierre between '2026-01-01' and {{FIN_MES}}
        order by 3 desc, p.id
        limit 20;`);
    assert.ok(r.representable);
    if (!r.representable) return;
    const d = r.definicion;
    assert.equal(d.tabla?.tabla, 'Project');
    assert.equal(d.uniones[0].alias, 'c');
    assert.equal(d.columnas.length, 3);
    assert.equal(d.columnas[1].nombre, 'cliente');
    assert.equal(d.filtros.reglas.length, 3);
    assert.equal(d.orden[0].direccion, 'desc');
    assert.equal(d.orden[1].ref?.campo, 'id');
    assert.equal(d.limite, 20);
    assert.ok(r.avisos.some(a => /mayúsculas/.test(a)), 'LIKE pasa a ILIKE con aviso');

    // Resumen con DISTINCT, GROUP BY por posición y HAVING invertido.
    const s = convertir('SELECT te."projectId", sum(te.horas) AS total FROM "TimeEntry" te GROUP BY 1 HAVING 10 < sum(te.horas)');
    assert.ok(s.representable);
    if (s.representable) {
        assert.deepEqual(s.definicion.resumen.condiciones.map(c => [c.operador, c.valor]), [['mayor', '10']]);
        assert.match(compilarVisual(s.definicion).sql!, /HAVING SUM\("te"\."horas"\) > 10/);
    }
    const distinto = convertir('SELECT DISTINCT nombre FROM "HdbClient"');
    assert.ok(distinto.representable && distinto.definicion.resumen.dimensiones.length === 1);

    // Una expresión pasa a campo calculado con el nombre de la columna; una condición sin regla, a un calculado sí/no.
    const calc = convertir(`SELECT nombre, CASE WHEN activo THEN 'Sí' ELSE 'No' END AS vigente FROM "Project" WHERE length(nombre) > 3 OR cierre IS NULL`);
    assert.ok(calc.representable);
    if (calc.representable) {
        assert.deepEqual(calc.definicion.calculados.map(c => [c.nombre, c.formula]), [['vigente', "SI(p.activo, 'Sí', 'No')"], ['calculado', 'LARGO(p.nombre)']]);
        assert.equal(calc.definicion.filtros.union, 'O');
    }

    // * se expande con el diccionario; los nombres se corrigen a como están en la base.
    const todo = convertir('select * from hdbclient');
    assert.ok(todo.representable);
    if (todo.representable) {
        assert.deepEqual(todo.definicion.columnas.map(c => c.ref.campo), ['id', 'nombre']);
        assert.equal(todo.avisos.length, 2);
    }

    // Las fechas que se usaban en UTC avisan del cambio a la hora local.
    const utc = convertir('SELECT nombre FROM "Project" WHERE "fechaInicio" >= {{INICIO_MES}}');
    assert.ok(utc.representable && utc.avisos.some(a => /hora local/.test(a)));
});

test('SQL escrito a mano: lo que no se convierte explica por qué', () => {
    const casos: [string, RegExp][] = [
        ['WITH x AS (SELECT 1) SELECT * FROM x', /WITH/],
        ['SELECT nombre FROM "Project" UNION SELECT nombre FROM "HdbClient"', /UNION/],
        ['SELECT nombre, row_number() OVER () FROM "Project"', /ventana/],
        ['SELECT nombre FROM "Project" WHERE id IN (SELECT "projectId" FROM "TimeEntry")', /subconsulta/],
        ['SELECT * FROM (SELECT 1) x', /subconsulta/],
        ['SELECT p.nombre FROM "Project" p, "HdbClient" c', /coma/],
        ['SELECT p.nombre FROM "Project" p JOIN "HdbClient" c USING (id)', /USING/],
        ['SELECT p.nombre FROM "Project" p JOIN "HdbClient" c ON p."clientId" = c.id OR c.id IS NULL', /igualdad/],
        ['SELECT nombre FROM "Project" ORDER BY nombre OFFSET 10', /OFFSET/],
        ['SELECT nombre FROM "Project" WHERE id = {{MI_VARIABLE}}', /no es del sistema/],
        ['SELECT md5(nombre) FROM "Project"', /md5/],
        ['SELECT nombre, count(*) FROM "Project" GROUP BY nombre, id', /Agrupa por/],
        ['SELECT nombre, count(*) FROM "Project"', /GROUP BY/],
        ['SELECT sum(horas) / count(*) FROM "TimeEntry"', /cada medida va sola/],
        ['SELECT p.nombre, c.nombre FROM "Project" p JOIN "HdbClient" c ON c.id = p."clientId"', /mismo nombre/],
        ['SELECT nombre FROM "Project" p JOIN "HdbClient" c ON c.id = p."clientId"', /varias tablas/],
        ['DELETE FROM "Project"', /SELECT/],
        ['SELEC nombre', /No se pudo leer/],
        ['SELECT count(*) FILTER (WHERE activo) FROM "Project"', /FILTER/],
        ['SELECT nombre FROM otro.tabla', /esquema/],
    ];
    for (const [sql, motivo] of casos) {
        const r = convertir(sql);
        assert.equal(r.representable, false, sql);
        if (!r.representable) assert.match(r.motivo, motivo, `${sql} → ${r.motivo}`);
    }
});

test('de vuelta a visual: los campos calculados conservan su nombre y su fórmula', () => {
    let def = conTablaPrincipal(definicionVacia(), 'TimeEntry');
    const c = agregarCalculado(def, 'REDONDEAR(te.horas / 8 * 100, 1)');
    def = actualizarCalculado(c.def, c.id, { nombre: 'avance', columnas: [horas] }, 'numero');
    const usado = agregarRegla(def, def.filtros.id, refCalculado(def.calculados[0], 'numero'));
    def = actualizarRegla(usado.def, usado.id, { operador: 'mayor', valor: '10' });
    def = agregarColumnas(def, [{ alias: 'te', campo: 'id', tipo: 'texto' }, refCalculado(def.calculados[0], 'numero')]).def;
    def = { ...def, columnas: def.columnas.map((x, i) => (i === 1 ? { ...x, nombre: 'porcentaje' } : x)) };
    const sql = compilarVisual(def, { zonaHoraria: ZONA }).sql!;
    const r = convertir(sql);
    assert.ok(r.representable);
    if (!r.representable) return;
    // Sin el nombre del calculado en el SQL (se usa en el filtro con otro nombre de columna), vuelve como "porcentaje".
    assert.deepEqual(r.definicion.calculados.map(x => x.nombre), ['porcentaje']);
    const final = conservarCalculados(r.definicion, def, ZONA);
    assert.deepEqual(final.calculados.map(x => [x.nombre, x.formula]), [['avance', 'REDONDEAR(te.horas / 8 * 100, 1)']]);
    assert.equal(compilarVisual(final, { zonaHoraria: ZONA }).sql, sql);
});
