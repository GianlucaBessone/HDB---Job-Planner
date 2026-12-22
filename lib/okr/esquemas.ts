/** Validación de objetivos, áreas y bajas que llegan a la API (y que el formulario repite antes de enviar). */
import { z } from 'zod';
import { ESTADOS_OKR, FRECUENCIAS_REVISION, TIPOS_OKR } from './objetivos';

const textoOpcional = (max: number, mensaje: string) =>
    z.string().max(max, mensaje).nullable().optional().transform(v => (v === undefined ? undefined : v?.trim() ? v.trim() : null));

const idOpcional = z.string().max(64).nullable().optional().transform(v => (v === undefined ? undefined : v?.trim() ? v.trim() : null));

const fecha = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha tiene que tener el formato AAAA-MM-DD')
    .refine(v => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), 'La fecha no es válida')
    .nullable()
    .optional()
    .transform(v => (v === undefined ? undefined : v || null));

const camposOkr = {
    nombre: z.string({ error: 'El nombre es obligatorio' }).trim().min(1, 'El nombre es obligatorio').min(3, 'El nombre tiene que tener al menos 3 caracteres').max(200, 'El nombre admite hasta 200 caracteres'),
    descripcion: textoOpcional(5000, 'La descripción admite hasta 5.000 caracteres'),
    tipo: z.enum(TIPOS_OKR, { error: 'Elegí el tipo de objetivo' }),
    areaId: idOpcional,
    sectorId: idOpcional,
    responsableId: idOpcional,
    fechaInicio: fecha,
    fechaFin: fecha,
    frecuenciaRevision: z.enum(FRECUENCIAS_REVISION, { error: 'Frecuencia de revisión no válida' }).nullable().optional(),
    metaGlobal: textoOpcional(2000, 'La meta admite hasta 2.000 caracteres'),
    estado: z.enum(ESTADOS_OKR, { error: 'Estado no válido' }).optional(),
    observaciones: textoOpcional(5000, 'Las observaciones admiten hasta 5.000 caracteres'),
};

const fechasEnOrden = (d: { fechaInicio?: string | null; fechaFin?: string | null }) => !d.fechaInicio || !d.fechaFin || d.fechaFin >= d.fechaInicio;
const sectorConArea = (d: { areaId?: string | null; sectorId?: string | null }) => !d.sectorId || !!d.areaId;

export const okrEsquema = z
    .object(camposOkr)
    .refine(fechasEnOrden, { message: 'La fecha de fin no puede ser anterior a la de inicio', path: ['fechaFin'] })
    .refine(sectorConArea, { message: 'Para elegir un sector, elegí primero el área', path: ['sectorId'] });

/** En la edición todo es opcional: lo que no llega queda como estaba (las reglas se vuelven a mirar con lo guardado). */
export const okrEdicionEsquema = z.object(camposOkr).partial();

export type DatosOkr = z.infer<typeof okrEsquema>;

export const bajaEsquema = z.object({
    motivo: z.string({ error: 'Escribí el motivo' }).trim().min(5, 'Escribí el motivo (al menos 5 caracteres)').max(500, 'El motivo admite hasta 500 caracteres'),
    /** El código escrito por la persona: obligatorio si el elemento tiene registros históricos. */
    codigo: z.string().max(40).optional(),
    /** Al dar de baja un objetivo: dar de baja también sus indicadores. */
    incluirKpis: z.boolean().optional(),
});

export const areaEsquema = z.object({
    nombre: z.string({ error: 'El nombre es obligatorio' }).trim().min(2, 'El nombre tiene que tener al menos 2 caracteres').max(80, 'El nombre admite hasta 80 caracteres'),
    /** Vacío: es un área. Con valor: es un sector de esa área. */
    padreId: idOpcional,
    orden: z.coerce.number().int().min(0).max(100_000).optional(),
    activa: z.boolean().optional(),
});

export const areaEdicionEsquema = areaEsquema.omit({ padreId: true }).partial();

/** Primer mensaje de error de Zod, para mostrar. */
export function mensajeZod(error: z.ZodError): { error: string; detalles: string[] } {
    const detalles = error.issues.map(i => i.message);
    return { error: detalles[0] ?? 'Datos no válidos', detalles };
}
