import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorParaUsuario, esBaseNoDisponible, MENSAJE_BASE_NO_DISPONIBLE } from '../lib/erroresServidor';

function errorPrisma(name: string, message: string, code?: string): Error {
    return Object.assign(new Error(message), { name, ...(code ? { code } : {}) });
}

const SIN_BASE = "Invalid `prisma.operatorPermiso.findMany()` invocation: Can't reach database server at `servidor:5432`";

test('la base caída da un 503 sin exponer la consulta ni el servidor', () => {
    for (const e of [
        errorPrisma('PrismaClientInitializationError', SIN_BASE),
        errorPrisma('PrismaClientKnownRequestError', SIN_BASE, 'P1001'),
        errorPrisma('PrismaClientKnownRequestError', 'Timed out', 'P2024'),
    ]) {
        assert.deepEqual(errorParaUsuario(e, 'x'), { error: MENSAJE_BASE_NO_DISPONIBLE, status: 503 });
    }
});

test('otro error de Prisma usa el mensaje por defecto', () => {
    const e = errorPrisma('PrismaClientKnownRequestError', 'Invalid `prisma.timeEntry.create()`', 'P2002');
    assert.equal(esBaseNoDisponible(e), false);
    assert.deepEqual(errorParaUsuario(e, 'No se pudo registrar'), { error: 'No se pudo registrar', status: 500 });
});

test('un error propio conserva su mensaje', () => {
    assert.deepEqual(errorParaUsuario(new Error('Jornada cerrada'), 'x'), { error: 'Jornada cerrada', status: 500 });
    assert.deepEqual(errorParaUsuario('raro', 'x'), { error: 'x', status: 500 });
});
