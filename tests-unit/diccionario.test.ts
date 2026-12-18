import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citarIdentificador, generarSelect, ordenarComoLista, tipoLegible } from '@/lib/datos/diccionarioSQL';
import { analizarSQL } from '@/lib/datos/analizarSQL';

test('el SELECT cita tablas y columnas en camelCase y respeta el orden', () => {
    const sql = generarSelect('Project', ['id', 'nombre', 'horasEstimadas']);
    assert.equal(sql, 'SELECT\n    "id",\n    "nombre",\n    "horasEstimadas"\nFROM "Project";');
    assert.equal(generarSelect('Project', []), '');
    assert.equal(citarIdentificador('raro"nombre'), '"raro""nombre"');
});

test('el SQL generado pasa el análisis de datasets (y uno con columna protegida, no)', () => {
    assert.equal(analizarSQL(generarSelect('Project', ['id', 'nombre'])).valido, true);
    assert.equal(analizarSQL(generarSelect('Operator', ['id', 'pin'])).valido, false);
});

test('los campos elegidos siguen el orden de la lista, no el de los clics', () => {
    assert.deepEqual(ordenarComoLista(['nombre', 'id', 'inexistente'], ['id', 'clientId', 'nombre']), ['id', 'nombre']);
});

test('tipos de PostgreSQL en palabras', () => {
    assert.deepEqual(tipoLegible('int4'), { texto: 'entero', categoria: 'numero' });
    assert.deepEqual(tipoLegible('timestamp'), { texto: 'fecha y hora', categoria: 'fecha' });
    assert.deepEqual(tipoLegible('jsonb'), { texto: 'JSON', categoria: 'json' });
    assert.deepEqual(tipoLegible('bool'), { texto: 'sí / no', categoria: 'logico' });
    assert.deepEqual(tipoLegible('_text'), { texto: 'lista de texto', categoria: 'texto' });
    assert.deepEqual(tipoLegible('EstadoRaro'), { texto: 'estadoraro', categoria: 'otro' });
    assert.equal(tipoLegible(null).categoria, 'otro');
});
