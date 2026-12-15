// Informes operativos: persistencia, sellado y respuestas comunes de la API (solo servidor).
import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { TIPOS_INFORME, esFechaISO } from './tipos';

export class ErrorInforme extends Error {
    constructor(message: string, public status = 400) {
        super(message);
        this.name = 'ErrorInforme';
    }
}

export const SIN_CACHE = { 'Cache-Control': 'private, no-store' };

/** Falta aplicar prisma/sql/20261215_informes_operativos/up.sql. */
export function esTablaInformesFaltante(e: unknown): boolean {
    return e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2021' || e.code === 'P2022');
}

export function respuestaError(e: unknown, contexto: string): NextResponse {
    if (e instanceof ErrorInforme) return NextResponse.json({ error: e.message }, { status: e.status, headers: SIN_CACHE });
    if (esTablaInformesFaltante(e))
        return NextResponse.json(
            { error: 'Falta crear la tabla de informes operativos en la base (prisma/sql/20261215_informes_operativos).', codigo: 'TABLA_FALTANTE' },
            { status: 503, headers: SIN_CACHE }
        );
    // El trigger de la base rechaza cambios sobre un informe validado
    if (e instanceof Error && /validado y no se puede modificar/.test(e.message))
        return NextResponse.json({ error: 'El informe está validado y no se puede modificar.' }, { status: 409, headers: SIN_CACHE });
    console.error(`[INFORMES_OPERATIVOS] ${contexto}`, e);
    return NextResponse.json({ error: 'Ocurrió un error inesperado. Probá de nuevo en unos minutos.' }, { status: 500, headers: SIN_CACHE });
}

const fecha = z.string().refine(esFechaISO, 'Fecha inválida (AAAA-MM-DD)');
const textoLibre = (max: number) => z.string().max(max).transform((s) => s.trim() || null).nullable();

export const periodoSchema = z.object({ tipo: z.enum(TIPOS_INFORME), fecha });

export const edicionSchema = z.object({
    observaciones: textoLibre(10_000).optional(),
    resumenEjecutivo: textoLibre(6_000).optional(),
    conclusiones: textoLibre(10_000).optional(),
    puntosAtencion: textoLibre(6_000).optional(),
    analisisIa: z.record(z.string(), z.unknown()).nullable().optional(),
    conclusionesConIa: z.boolean().optional(),
});

export const accionSchema = z.object({ accion: z.enum(['recalcular', 'generar', 'volver_a_borrador', 'validar']) });

/** JSON con las claves ordenadas, para que el hash no dependa del orden en que se armó el objeto. */
function canonico(v: unknown): string {
    if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
    if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
        .sort()
        .filter((k) => o[k] !== undefined)
        .map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`)
        .join(',')}}`;
}

export function hashInforme(i: {
    tipo: string;
    periodoDesde: string;
    periodoHasta: string;
    datos: unknown;
    observaciones: string | null;
    resumenEjecutivo: string | null;
    conclusiones: string | null;
    puntosAtencion: string | null;
}): string {
    // Solo estos campos: el sello no depende de fechas de actualización ni de quién validó
    const sellado = {
        tipo: i.tipo,
        periodoDesde: i.periodoDesde,
        periodoHasta: i.periodoHasta,
        datos: i.datos,
        observaciones: i.observaciones,
        resumenEjecutivo: i.resumenEjecutivo,
        conclusiones: i.conclusiones,
        puntosAtencion: i.puntosAtencion,
    };
    return createHash('sha256').update(canonico(sellado)).digest('hex');
}

/** Campos que devuelve el historial (sin `datos`, que puede ser grande). */
export const SELECT_LISTA = {
    id: true,
    tipo: true,
    periodoDesde: true,
    periodoHasta: true,
    etiqueta: true,
    estado: true,
    resumen: true,
    datosCalculadosAt: true,
    conclusionesConIa: true,
    creadoPorNombre: true,
    generadoPorNombre: true,
    generadoAt: true,
    validadoPorNombre: true,
    validadoAt: true,
    createdAt: true,
    updatedAt: true,
} as const;
