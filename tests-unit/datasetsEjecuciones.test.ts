import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraerErrorPostgres, interpretarErrorSQL } from '@/lib/datos/erroresSQL';
import {
    agruparAvisos,
    claveEventos,
    limiteRecordatorio,
    textoAviso,
    tipoAvisoFalla,
    type EventoAlerta,
    type SuscripcionAlerta,
} from '@/lib/datos/alertas';
import { valoresDeVariables } from '@/lib/datos/variables';
import { duracionLegible, estadoDataset, haceCuanto, resumenListado, textoUsos } from '@/lib/datos/listadoDatasets';
import { leerFiltrosEjecuciones } from '@/lib/datos/filtrosEjecuciones';
import { describirProgramacion, programacionDeDataset } from '@/lib/datos/programacion';

// Forma real de los errores de Prisma 5.22 (capturados contra PostgreSQL 16).
const errorPrisma = (code: string, message: string) => ({
    name: 'PrismaClientKnownRequestError',
    code: 'P2010',
    meta: { code, message },
    message: `\nInvalid \`prisma.$queryRawUnsafe()\` invocation:\n\n\nRaw query failed. Code: \`${code}\`. Message: \`${message}\``,
});

test('extrae el SQLSTATE y el mensaje de PostgreSQL sin el envoltorio de Prisma', () => {
    assert.deepEqual(extraerErrorPostgres(errorPrisma('42601', 'ERROR: syntax error at or near "SELEC"')), {
        codigo: '42601',
        tecnico: 'syntax error at or near "SELEC"',
    });
    // Sin meta: se lee del texto.
    const soloTexto = new Error('Raw query failed. Code: `42P01`. Message: `relation "Nada" does not exist`');
    assert.deepEqual(extraerErrorPostgres(soloTexto), { codigo: '42P01', tecnico: 'relation "Nada" does not exist' });
    assert.equal(extraerErrorPostgres(new Error('otra cosa')).codigo, null);
});

test('errores frecuentes en lenguaje llano, con sugerencia', () => {
    const columna = interpretarErrorSQL(errorPrisma('42703', 'column "nope" does not exist'));
    assert.equal(columna.mensaje, 'La columna "nope" no existe.');
    assert.match(columna.sugerencia ?? '', /comillas dobles/);
    assert.equal(columna.esTimeout, false);

    assert.equal(interpretarErrorSQL(errorPrisma('42P01', 'relation "Nada" does not exist')).mensaje, 'La tabla "Nada" no existe.');
    assert.equal(interpretarErrorSQL(errorPrisma('42601', 'ERROR: syntax error at or near "SELEC"')).mensaje, 'Error de sintaxis cerca de "SELEC".');
    assert.match(interpretarErrorSQL(errorPrisma('22012', 'ERROR: division by zero')).sugerencia ?? '', /NULLIF/);
    assert.match(interpretarErrorSQL(errorPrisma('25006', 'cannot execute UPDATE in a read-only transaction')).mensaje, /solo pueden leer/);
});

test('tiempo agotado: por statement_timeout y por la transacción de Prisma', () => {
    const porPostgres = interpretarErrorSQL(errorPrisma('57014', 'ERROR: canceling statement due to statement timeout'), 30);
    assert.equal(porPostgres.esTimeout, true);
    assert.equal(porPostgres.mensaje, 'La consulta superó el tiempo límite (30 s).');
    const porPrisma = interpretarErrorSQL({ code: 'P2028', meta: { error: 'Transaction already closed' }, message: 'x' }, 10);
    assert.equal(porPrisma.esTimeout, true);
    assert.equal(porPrisma.codigo, 'TIEMPO_AGOTADO');
});

test('un código desconocido conserva el mensaje técnico', () => {
    const e = interpretarErrorSQL(errorPrisma('XX000', 'internal error'));
    assert.equal(e.codigo, 'XX000');
    assert.equal(e.mensaje, 'internal error');
});

test('primera falla, recordatorio y límite de 24 h', () => {
    assert.equal(tipoAvisoFalla(1), 'falla');
    assert.equal(tipoAvisoFalla(4), 'recordatorio');
    const ahora = new Date('2026-12-21T12:00:00Z');
    assert.equal(limiteRecordatorio(ahora).toISOString(), '2026-12-20T12:00:00.000Z');
});

const evento = (datasetId: string, tipo: EventoAlerta['tipo'] = 'falla', categoriaId: string | null = 'cat-prod'): EventoAlerta => ({
    tipo, datasetId, codigoDataset: `DS-${datasetId}`, nombre: `Dataset ${datasetId}`, categoriaId, ejecucionId: `e-${datasetId}`, mensaje: 'La columna "x" no existe.',
});
const sus = (operatorId: string, datos: Partial<SuscripcionAlerta>): SuscripcionAlerta => ({
    operatorId, datasetId: null, categoriaId: null, avisarRecuperacion: false, push: true, ...datos,
});

test('quien sigue el dataset y su categoría recibe un solo aviso por evento', () => {
    const avisos = agruparAvisos(
        [evento('1'), evento('2')],
        [sus('ana', { datasetId: '1' }), sus('ana', { categoriaId: 'cat-prod', push: false }), sus('beto', { datasetId: '2', push: false })]
    );
    const ana = avisos.find((a) => a.operatorId === 'ana');
    const beto = avisos.find((a) => a.operatorId === 'beto');
    assert.deepEqual(ana?.eventos.map((e) => e.datasetId), ['1', '2']);
    assert.equal(ana?.push, true);
    assert.deepEqual(beto?.eventos.map((e) => e.datasetId), ['2']);
    assert.equal(beto?.push, false);
});

test('las recuperaciones van solo a quien las pidió; se excluye a quien ejecutó y a quien no está habilitado', () => {
    const avisos = agruparAvisos(
        [evento('1', 'recuperacion')],
        [sus('ana', { datasetId: '1', avisarRecuperacion: true }), sus('beto', { datasetId: '1' })]
    );
    assert.deepEqual(avisos.map((a) => a.operatorId), ['ana']);

    const excluidos = agruparAvisos([evento('1')], [sus('ana', { datasetId: '1' }), sus('carla', { datasetId: '1' }), sus('dani', { datasetId: '1' })], {
        excluir: ['ana'],
        habilitado: (id) => id !== 'dani',
    });
    assert.deepEqual(excluidos.map((a) => a.operatorId), ['carla']);
});

test('un dataset sin categoría no coincide con suscripciones por categoría', () => {
    assert.equal(agruparAvisos([evento('1', 'falla', null)], [sus('ana', { categoriaId: 'cat-prod' })]).length, 0);
});

test('texto del aviso: uno solo, recordatorio, recuperación y varios juntos', () => {
    const uno = textoAviso([evento('1')]);
    assert.equal(uno.titulo, 'Falló el dataset DS-1');
    assert.equal(uno.url, '/datasets?dataset=1&ejecucion=e-1');

    const recordatorio = textoAviso([{ ...evento('1', 'recordatorio'), fallasConsecutivas: 5 }]);
    assert.equal(recordatorio.titulo, 'DS-1 sigue fallando');
    assert.match(recordatorio.mensaje, /Lleva 5 ejecuciones con error/);

    assert.equal(textoAviso([evento('1', 'recuperacion')]).titulo, 'DS-1 volvió a funcionar');

    const varios = textoAviso([evento('1'), evento('2'), evento('3', 'recuperacion')]);
    assert.equal(varios.titulo, '2 datasets con error y 1 recuperado');
    assert.equal(varios.mensaje.split('\n').length, 3);
    assert.equal(varios.url, '/datasets?tab=ejecuciones&estado=fallidas');

    assert.equal(claveEventos([evento('2'), evento('1')]), claveEventos([evento('1'), evento('2')]));
});

test('valores de las variables que usa la consulta, en la zona del dataset', () => {
    const ahora = new Date('2026-12-22T01:30:00Z'); // 21/12 22:30 en Argentina
    const sql = `SELECT * FROM "X" WHERE "fecha" >= {{INICIO_MES}} AND "fecha" <= '{{FECHA_ACTUAL}}' AND "sector" = {{SECTOR}}`;
    const valores = valoresDeVariables(sql, [{ nombre: 'SECTOR', tipo: 'personalizada', valorDefecto: "'Pintura'" }, { nombre: 'OTRA', tipo: 'personalizada', valorDefecto: '1' }], {
        zonaHoraria: 'America/Argentina/Buenos_Aires',
        ahora,
    });
    assert.deepEqual(valores, { FECHA_ACTUAL: '2026-12-21', INICIO_MES: '2026-12-01', SECTOR: "'Pintura'" });
    assert.deepEqual(valoresDeVariables('SELECT 1', [], {}), {});
});


test('estado visible del dataset', () => {
    assert.equal(estadoDataset({ estado: 'Activo', habilitado: false, ultima: { estado: 'Exitosa' } }).clave, 'inactivo');
    assert.equal(estadoDataset({ estado: 'Error', habilitado: true, ultima: { estado: 'EnCurso' } }).clave, 'en_curso');
    assert.equal(estadoDataset({ estado: 'Error', habilitado: true, ultima: { estado: 'Error' } }).clave, 'error');
    assert.equal(estadoDataset({ estado: 'Activo', habilitado: true, ultima: null }).clave, 'sin_ejecutar');
    assert.equal(estadoDataset({ estado: 'Activo', habilitado: true, ultima: { estado: 'Exitosa' } }).clave, 'ok');
});

test('duraciones, hace cuánto y usos', () => {
    assert.equal(duracionLegible(850), '850 ms');
    assert.equal(duracionLegible(1234), '1,2 s');
    assert.equal(duracionLegible(125_000), '2 min 5 s');
    assert.equal(duracionLegible(null), '—');

    const ahora = new Date('2026-12-21T15:00:00Z'); // 12:00 en Argentina
    assert.equal(haceCuanto(new Date('2026-12-21T14:59:40Z'), ahora), 'recién');
    assert.equal(haceCuanto(new Date('2026-12-21T14:35:00Z'), ahora), 'hace 25 min');
    assert.equal(haceCuanto(new Date('2026-12-21T12:00:00Z'), ahora), 'hace 3 h');
    assert.equal(haceCuanto(new Date('2026-12-20T20:05:00Z'), ahora), 'ayer 17:05');
    assert.equal(haceCuanto(new Date('2026-12-21T15:20:00Z'), ahora), 'en 20 min');
    assert.equal(haceCuanto(new Date('2026-12-22T02:00:00Z'), ahora), 'hoy 23:00');
    assert.equal(haceCuanto(new Date('2026-12-22T09:00:00Z'), ahora), 'mañana 06:00');
    assert.equal(haceCuanto(null, ahora), '—');

    assert.equal(textoUsos({ kpisAsociados: 3, graficosAsociados: 1 }), '3 KPI · 1 gráfico');
    assert.equal(textoUsos({ kpisAsociados: 0, graficosAsociados: 2 }), '2 gráficos');
    assert.equal(textoUsos(null), '');
});

test('resumen del listado: con error, programados activos y la próxima ejecución', () => {
    const r = resumenListado([
        { estado: 'Error', habilitado: true, ultima: { estado: 'Error' }, tipoEjecucion: 'Programada', proximaEjecucion: '2026-12-22T09:00:00Z' },
        { estado: 'Activo', habilitado: true, ultima: { estado: 'Exitosa' }, tipoEjecucion: 'Programada', proximaEjecucion: '2026-12-21T20:00:00Z' },
        { estado: 'Activo', habilitado: false, ultima: null, tipoEjecucion: 'Programada', proximaEjecucion: '2026-12-21T16:00:00Z' },
        { estado: 'Activo', habilitado: true, ultima: null, tipoEjecucion: 'Manual' },
    ]);
    assert.deepEqual({ ...r, proxima: r.proxima?.toISOString() }, { total: 4, conError: 1, programados: 2, proxima: '2026-12-21T20:00:00.000Z' });
});

test('filtros del historial: grupos de estado, fechas en hora de Argentina y paginación acotada', () => {
    const f = leerFiltrosEjecuciones(new URLSearchParams('estado=fallidas&origen=kpi&desde=2026-12-01&hasta=2026-12-21&pagina=0&porPagina=500'));
    assert.deepEqual(f.estados, ['Error', 'Timeout', 'Interrumpida']);
    assert.equal(f.origen, 'kpi');
    assert.equal(f.desde?.toISOString(), '2026-12-01T03:00:00.000Z');
    assert.equal(f.hasta?.toISOString(), '2026-12-22T03:00:00.000Z');
    assert.equal(f.pagina, 1);
    assert.equal(f.porPagina, 100);
    const g = leerFiltrosEjecuciones(new URLSearchParams('estado=nada&origen=raro&desde=2026-13-01'));
    assert.equal(g.estados, null);
    assert.equal(g.origen, null);
    assert.equal(g.desde, null);
    assert.equal(leerFiltrosEjecuciones(new URLSearchParams('estado=Timeout')).estados?.[0], 'Timeout');
});

test('programación en palabras', () => {
    const texto = (ds: Parameters<typeof programacionDeDataset>[0]) => describirProgramacion(programacionDeDataset(ds));
    assert.equal(texto({ tipoEjecucion: 'Manual', frecuencia: 'Diario' }), 'Manual');
    assert.equal(texto({ tipoEjecucion: 'Programada', frecuencia: 'Diario', horaEjecucion: '23:00' }), 'Todos los días 23:00');
    assert.equal(texto({ tipoEjecucion: 'Programada', frecuencia: 'Semanal', horaEjecucion: '06:00' }), 'Domingos 06:00');
    assert.equal(texto({ tipoEjecucion: 'Programada', frecuencia: 'Cada hora' }), 'Cada hora');
});
