import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CRITERIOS, GRAVEDADES, TIPOS_REGISTRO, VISIBILIDADES, type ParametrosInforme } from '@/lib/desempenoTipos';
import { ErrorDesempeno, esTablaDesempenoFaltante, type DatosRegistro } from '@/lib/rrhh/desempeno';
import { ErrorAnalisisDesempeno } from '@/lib/rrhh/desempenoIA';
import type { AccesoSesion } from '@/lib/permisosServer';

/** Validaciones y respuestas comunes de las rutas de desempeño. */

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fecha = (msg: string) => z.string().regex(FECHA, msg);
const texto = (max: number) => z.string().trim().max(max);
const DIAS_MAX_PERIODO = 3 * 366;

export const parametrosSchema = z
    .object({
        desde: fecha('Fecha desde inválida'),
        hasta: fecha('Fecha hasta inválida'),
        horaEntrada: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora de entrada inválida').default('08:00'),
        toleranciaMin: z.coerce.number().int().min(0).max(120).default(15),
    })
    .refine((p) => p.desde <= p.hasta, { message: 'La fecha hasta no puede ser anterior a la desde', path: ['hasta'] })
    .refine((p) => (Date.parse(p.hasta) - Date.parse(p.desde)) / 86_400_000 <= DIAS_MAX_PERIODO, { message: 'El período no puede superar los 3 años', path: ['hasta'] });

const criteriosSchema = z
    .array(z.object({ id: z.enum(CRITERIOS.map((c) => c.id) as [string, ...string[]]), puntaje: z.coerce.number().int().min(1).max(5) }))
    .max(CRITERIOS.length)
    .transform((a) => a.filter((c, i) => a.findIndex((x) => x.id === c.id) === i));

const listaTextos = (n: number, max: number) => z.array(texto(max)).max(n).transform((a) => a.filter(Boolean));
const tendencia = z.enum(['mejora', 'estable', 'empeora']);

/** Análisis (generado por la IA y revisado, o escrito a mano). */
export const analisisSchema = z.object({
    resumen: texto(4000).default(''),
    fortalezas: listaTextos(20, 600).default([]),
    aspectosAMejorar: listaTextos(20, 600).default([]),
    alertas: listaTextos(20, 600).default([]),
    calificacionSugerida: z.number().int().min(1).max(5).nullable().default(null),
    planMejora: z
        .array(
            z.object({
                objetivo: texto(400),
                acciones: listaTextos(20, 400).default([]),
                indicador: texto(400).default(''),
                plazo: texto(120).default(''),
                responsable: texto(160).default(''),
            })
        )
        .max(10)
        .default([])
        .transform((a) => a.filter((x) => x.objetivo)),
    comparacion: z
        .object({
            tendencia: z.enum(['mejora', 'estable', 'empeora', 'mixta', 'sin_anterior']).default('sin_anterior'),
            resumen: texto(3000).default(''),
            cambios: z.array(z.object({ aspecto: texto(160), antes: texto(200), ahora: texto(200), tendencia })).max(12).default([]),
        })
        .default({ tendencia: 'sin_anterior', resumen: '', cambios: [] }),
});

/** Pedido de análisis con IA (también sirve para recopilar datos sin analizar). */
export const analizarSchema = z.object({
    parametros: parametrosSchema,
    calificacion: z.number().int().min(1).max(5).nullable().optional(),
    criterios: criteriosSchema.optional(),
    observaciones: texto(6000).nullable().optional(),
    /** Informe que se está editando: no cuenta como "anterior". */
    excluirId: z.string().max(40).nullable().optional(),
});

const registroBase = z.object({
    tipo: z.enum(TIPOS_REGISTRO),
    titulo: texto(160).min(1, 'Poné un título'),
    fecha: fecha('Fecha inválida'),
    // Sin default acá: en un PATCH, un campo que no llega no se toca (el alta lo completa en `leerFormularioRegistro`)
    visibilidad: z.enum(VISIBILIDADES).optional(),
    contenido: texto(20_000).nullable().optional(),
    gravedad: z.enum(GRAVEDADES).nullable().optional(),
    // Informe
    parametros: parametrosSchema.optional(),
    calificacion: z.number().int().min(1).max(5).nullable().optional(),
    criterios: criteriosSchema.nullable().optional(),
    analisis: analisisSchema.nullable().optional(),
    analizadoConIa: z.boolean().optional(),
});

export type CuerpoRegistro = Omit<DatosRegistro, 'periodoDesde' | 'periodoHasta' | 'metricas' | 'informeAnteriorId'> & { parametros?: ParametrosInforme };

/** Lee un formulario multipart con `datos` (JSON) y `archivo` opcional (PDF o imagen escaneada). */
export async function leerFormularioRegistro(req: Request, parcial: boolean) {
    const form = await req.formData().catch(() => null);
    if (!form) return { error: 'Formulario inválido' } as const;
    let json: unknown;
    try {
        json = JSON.parse(String(form.get('datos') ?? '{}'));
    } catch {
        return { error: 'Datos inválidos' } as const;
    }
    const schema = parcial ? registroBase.omit({ tipo: true }).partial() : registroBase;
    const parsed = schema.safeParse(json);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message || 'Datos inválidos' } as const;
    const a = form.get('archivo');
    const archivo = a instanceof File && a.size > 0 ? a : null;
    const datos = parsed.data as Partial<CuerpoRegistro>;
    if (!parcial && !datos.visibilidad) datos.visibilidad = 'interno';
    return { datos, archivo, quitarArchivo: form.get('quitarArchivo') === '1' } as const;
}

/** Quien ve el desempeño de otra persona (también lo interno). */
export const veDesempeno = (a: AccesoSesion) => a.puede('rrhh.desempeno_ver') || a.puede('rrhh.desempeno_gestionar');

/**
 * Nadie carga ni edita su propio desempeño, aunque tenga la función: evita que alguien vea o toque lo interno de sí
 * mismo. Devuelve la respuesta de error o null.
 */
export function exigirGestionSobreOtro(a: AccesoSesion, operatorId: string) {
    if (!a.puede('rrhh.desempeno_gestionar')) return NextResponse.json({ error: 'No tenés permiso para gestionar el desempeño del personal' }, { status: 403 });
    if (a.userId === operatorId) return NextResponse.json({ error: 'No podés cargar ni editar registros de desempeño propios' }, { status: 403 });
    return null;
}

export function respuestaError(error: unknown, contexto: string) {
    if (error instanceof ErrorDesempeno) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof ErrorAnalisisDesempeno) return NextResponse.json({ error: error.message }, { status: 502 });
    if (esTablaDesempenoFaltante(error)) return NextResponse.json({ error: 'Falta crear la tabla de desempeño en la base (prisma/sql/20261214_desempeno)' }, { status: 503 });
    console.error(`Error en desempeño (${contexto}):`, error);
    return NextResponse.json({ error: 'No se pudo completar la operación' }, { status: 500 });
}

export const SIN_CACHE = { 'Cache-Control': 'private, no-store' };
