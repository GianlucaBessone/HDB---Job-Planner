/** Validación de los datos de un dataset que llegan a la API (alta y edición). */
import { z } from 'zod';
import { FRECUENCIAS } from './programacion';

const textoOpcional = (max: number) =>
    z.string().max(max).nullable().optional().transform((v) => (v === undefined ? undefined : v?.trim() ? v.trim() : null));

const variableEsquema = z.object({
    nombre: z.string().trim().min(1).max(64),
    tipo: z.enum(['sistema', 'personalizada']).catch('personalizada'),
    valorDefecto: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
}).passthrough();

export const datasetEsquema = z.object({
    nombre: z.string({ error: 'El nombre es obligatorio' }).trim().min(1, 'El nombre es obligatorio').max(200, 'El nombre admite hasta 200 caracteres'),
    descripcion: textoOpcional(5000),
    responsableId: textoOpcional(64),
    categoriaId: textoOpcional(64),
    estado: z.enum(['Activo', 'Inactivo', 'Error']).optional(),
    habilitado: z.boolean().optional(),
    modoConsulta: z.enum(['SQL', 'Visual']).optional(),
    consultaSQL: z.string().max(200_000, 'La consulta es demasiado larga').nullable().optional(),
    definicionVisual: z.record(z.string(), z.any()).nullable().optional(),
    variables: z.array(variableEsquema).max(50).nullable().optional(),
    tipoEjecucion: z.enum(['Manual', 'Programada']).optional(),
    cronExpresion: textoOpcional(120),
    frecuencia: z.union([z.enum(FRECUENCIAS), z.literal(''), z.null()]).optional().transform((v) => (v === '' ? null : v)),
    horaEjecucion: z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora debe tener el formato HH:MM'), z.literal(''), z.null()])
        .optional()
        .transform((v) => (v === '' ? null : v)),
    zonaHoraria: textoOpcional(64),
    timeoutSegundos: z.coerce.number().int().min(1, 'El tiempo límite es de 1 a 300 segundos').max(300, 'El tiempo límite es de 1 a 300 segundos').optional(),
    limiteRegistros: z.coerce.number().int().min(1, 'El límite de filas es de 1 a 50.000').max(50_000, 'El límite de filas es de 1 a 50.000').optional(),
});

/** En la edición todo es opcional: lo que no llega queda como estaba. */
export const datasetEdicionEsquema = datasetEsquema.partial();

export type DatosDataset = z.infer<typeof datasetEsquema>;

/** Primer mensaje de error de Zod, para mostrar. */
export function mensajeZod(error: z.ZodError): { error: string; detalles: string[] } {
    const detalles = error.issues.map((i) => i.message);
    return { error: detalles[0] ?? 'Datos no válidos', detalles };
}
