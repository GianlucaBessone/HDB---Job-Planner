import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    accionVencida,
    avisoNoEncolable,
    clasificarRespuestaSync,
    VIGENCIA_COLA_MS,
} from '@/lib/offlineReglas';

test('la fichada y la firma no se encolan sin conexión', () => {
    assert.match(avisoNoEncolable('/api/time-entries/punch') ?? '', /fichada no se registró/);
    assert.match(avisoNoEncolable('/api/signatures/sign') ?? '', /firma/);
    // Con barra final, query string o URL absoluta es el mismo endpoint.
    assert.ok(avisoNoEncolable('/api/time-entries/punch/'));
    assert.ok(avisoNoEncolable('/api/time-entries/punch?x=1'));
    assert.ok(avisoNoEncolable('https://sgi.example.com/api/time-entries/punch'));
});

test('el resto de las mutaciones se puede encolar', () => {
    assert.equal(avisoNoEncolable('/api/time-entries'), null);
    assert.equal(avisoNoEncolable('/api/time-entries/approve'), null);
    assert.equal(avisoNoEncolable('/api/planning'), null);
});

test('un rechazo del servidor se aparta en vez de trabar la cola', () => {
    for (const status of [400, 403, 404, 422]) {
        assert.equal(clasificarRespuestaSync(status), 'rechazada', `status ${status}`);
    }
});

test('sin sesión se espera; los errores transitorios se reintentan', () => {
    assert.equal(clasificarRespuestaSync(401), 'sin-sesion');
    for (const status of [408, 409, 429, 500, 502, 503]) {
        assert.equal(clasificarRespuestaSync(status), 'reintentar', `status ${status}`);
    }
    assert.equal(clasificarRespuestaSync(200), 'ok');
    assert.equal(clasificarRespuestaSync(201), 'ok');
});

test('un cambio encolado vence a los 7 días', () => {
    const ahora = Date.UTC(2026, 11, 21);
    assert.equal(accionVencida(ahora - VIGENCIA_COLA_MS, ahora), false);
    assert.equal(accionVencida(ahora - VIGENCIA_COLA_MS - 1, ahora), true);
    assert.equal(accionVencida(ahora - 60_000, ahora), false);
});
