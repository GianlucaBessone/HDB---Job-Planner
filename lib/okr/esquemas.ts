/** Validación de objetivos, indicadores, registros, áreas, categorías y bajas que llegan a la API (y que los formularios repiten antes de enviar). */
import { z } from 'zod';
import { ESTADOS_OKR, FRECUENCIAS_REVISION, TIPOS_OKR } from './objetivos';
import { SENTIDOS, TIPOS_VALOR, errorDeValor } from './indicadores';
import { FRECUENCIAS } from './periodos';
import { MAXIMO_LOTE } from './planilla';
import { ETIQUETA_AGREGACION, FUNCIONES_GUARDADAS, PERIODOS_CALCULO } from './automaticos';
import { PRIORIDADES_PLAN } from './planes';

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

// ── Indicadores ────────────────────────────────────────────────────────

const numeroFinito = (mensaje: string) => z.number({ error: mensaje }).refine(v => Number.isFinite(v) && Math.abs(v) < 1e12, 'El número es demasiado grande');
const numeroOpcional = (mensaje: string) => numeroFinito(mensaje).nullable().optional();

/** Funciones para llevar las filas del dataset a un valor (`lib/okr/automaticos.ts`; null = primer valor). */
export const FUNCIONES_AGREGACION = FUNCIONES_GUARDADAS;
export { ETIQUETA_AGREGACION };

const camposKpi = {
    nombre: z.string({ error: 'El nombre es obligatorio' }).trim().min(3, 'El nombre tiene que tener al menos 3 caracteres').max(200, 'El nombre admite hasta 200 caracteres'),
    descripcion: textoOpcional(5000, 'La descripción admite hasta 5.000 caracteres'),
    okrId: idOpcional,
    areaId: idOpcional,
    sectorId: idOpcional,
    categoriaId: idOpcional,
    responsableCargaId: idOpcional,
    sentido: z.enum(SENTIDOS, { error: 'Elegí cómo se evalúa el indicador' }),
    tipoValor: z.enum(TIPOS_VALOR, { error: 'Elegí el tipo de valor' }),
    unidadMedida: textoOpcional(40, 'La unidad admite hasta 40 caracteres'),
    /** En un indicador de rango es opcional (se toma el centro del rango). */
    valorObjetivo: numeroOpcional('El objetivo tiene que ser un número'),
    valorMinimoAceptable: numeroOpcional('El mínimo tiene que ser un número'),
    valorMaximoEsperado: numeroOpcional('El máximo tiene que ser un número'),
    frecuenciaMedicion: z.enum(FRECUENCIAS, { error: 'Elegí la frecuencia' }),
    tipoRegistro: z.enum(['Manual', 'Dataset'], { error: 'Elegí cómo se carga' }),
    datasetId: idOpcional,
    campoValor: textoOpcional(120, 'El campo admite hasta 120 caracteres'),
    funcionAgregacion: z.enum(FUNCIONES_AGREGACION, { error: 'Función no válida' }).nullable().optional(),
    permiteCargaManual: z.boolean().optional(),
    periodoCalculo: z.enum(PERIODOS_CALCULO, { error: 'Elegí qué período se calcula' }).optional(),
    formulaCalculo: textoOpcional(2000, 'La fórmula admite hasta 2.000 caracteres'),
    fuenteDatos: textoOpcional(500, 'La fuente admite hasta 500 caracteres'),
    estado: z.enum(['Activo', 'Inactivo'], { error: 'Estado no válido' }).optional(),
    esSgi: z.boolean().optional(),
    // ISO 9001 §6.2.2 (objetivos de calidad): quién responde, cuándo rige, qué se hará y con qué recursos.
    responsableId: idOpcional,
    vigenciaDesde: fecha,
    vigenciaHasta: fecha,
    accionesPrevistas: textoOpcional(5000, 'Las acciones previstas admiten hasta 5.000 caracteres'),
    recursos: textoOpcional(2000, 'Los recursos admiten hasta 2.000 caracteres'),
};

type EntradaKpi = { [K in keyof typeof camposKpi]?: z.output<(typeof camposKpi)[K]> };

/** Reglas entre campos: metas coherentes con el sentido y el tipo de valor, y origen completo para un automático. */
function revisarKpi(d: EntradaKpi, ctx: z.RefinementCtx) {
    const problema = (message: string, campo: string) => ctx.addIssue({ code: 'custom', message, path: [campo] });
    const tipo = d.tipoValor ?? 'numero';
    const valorOk = (v: number | null | undefined, campo: string, nombre: string) => {
        if (v === null || v === undefined) return true;
        const e = errorDeValor(v, tipo);
        if (e) problema(`${nombre}: ${e.charAt(0).toLowerCase()}${e.slice(1)}`, campo);
        return !e;
    };
    valorOk(d.valorObjetivo, 'valorObjetivo', 'Objetivo');
    valorOk(d.valorMinimoAceptable, 'valorMinimoAceptable', 'Mínimo');
    valorOk(d.valorMaximoEsperado, 'valorMaximoEsperado', 'Máximo');

    const o = d.valorObjetivo, min = d.valorMinimoAceptable, max = d.valorMaximoEsperado;
    if (d.sentido === 'rango') {
        if (min == null || max == null) problema('Un indicador de rango necesita el mínimo y el máximo', min == null ? 'valorMinimoAceptable' : 'valorMaximoEsperado');
        else if (min >= max) problema('El mínimo tiene que ser menor que el máximo', 'valorMaximoEsperado');
        else if (o != null && (o < min || o > max)) problema('El valor ideal tiene que estar dentro del rango', 'valorObjetivo');
    } else {
        if (o == null) problema('El objetivo es obligatorio', 'valorObjetivo');
        else if (d.sentido === 'mayor' && min != null && min > o) problema('El umbral de riesgo no puede ser mayor que el objetivo', 'valorMinimoAceptable');
        else if (d.sentido === 'menor' && max != null && max < o) problema('El umbral de riesgo no puede ser menor que el objetivo', 'valorMaximoEsperado');
    }
    if (d.sectorId && !d.areaId) problema('Para elegir un sector, elegí primero el área', 'sectorId');
    if (d.vigenciaDesde && d.vigenciaHasta && d.vigenciaHasta < d.vigenciaDesde) problema('El fin de la vigencia no puede ser anterior al inicio', 'vigenciaHasta');
    if (d.tipoRegistro === 'Dataset') {
        if (!d.datasetId) problema('Elegí el dataset del que sale el valor', 'datasetId');
        if (!d.campoValor && d.funcionAgregacion !== 'COUNT') problema('Elegí el campo del dataset', 'campoValor');
    }
}

/** Un objetivo de calidad necesita responsable y vigencia (ISO 9001 §6.2.2: quién es responsable y cuándo se finaliza). */
function revisarSgi(d: EntradaKpi, ctx: z.RefinementCtx) {
    if (!d.esSgi) return;
    const problema = (message: string, campo: string) => ctx.addIssue({ code: 'custom', message, path: [campo] });
    if (!d.responsableId) problema('Elegí quién responde por el objetivo de calidad', 'responsableId');
    if (!d.vigenciaDesde) problema('Indicá desde cuándo rige', 'vigenciaDesde');
    if (!d.vigenciaHasta) problema('Indicá hasta cuándo rige (cuándo se evalúa si se cumplió)', 'vigenciaHasta');
}

export const kpiEsquema = z.object(camposKpi).superRefine((d, ctx) => {
    revisarKpi(d, ctx);
    revisarSgi(d, ctx);
});

/** Sin los requisitos de un objetivo de calidad: para cambios que no los tocan (activar o desactivar desde la grilla). */
const kpiBaseEsquema = z.object(camposKpi).superRefine(revisarKpi);

/** Los cambios que obligan a revisar los requisitos de un objetivo de calidad. */
const CAMPOS_SGI = ['esSgi', 'responsableId', 'vigenciaDesde', 'vigenciaHasta'] as const;

/** Edición: lo que llega se combina con lo guardado y se valida completo (`kpiEsquema`). */
export const kpiEdicionEsquema = z.object(camposKpi).partial();

export type DatosKpi = z.infer<typeof kpiEsquema>;

/** Las reglas de `kpiEsquema` sobre un indicador guardado más los cambios (para la edición). */
export function validarKpiCombinado(guardado: Record<string, unknown>, cambios: Record<string, unknown>) {
    const tocaSgi = CAMPOS_SGI.some(c => cambios[c] !== undefined);
    return (tocaSgi ? kpiEsquema : kpiBaseEsquema).safeParse({ ...guardado, ...cambios });
}

// ── Planes de acción (fase 10) ─────────────────────────────────────────

const accionPlan = z.string({ error: 'Describí la acción' }).trim().min(5, 'Describí la acción (al menos 5 caracteres)').max(2000, 'La acción admite hasta 2.000 caracteres');
const responsablePlan = z.string({ error: 'Elegí el responsable' }).trim().min(1, 'Elegí el responsable').max(64);
const compromisoPlan = z
    .string({ error: 'Indicá la fecha de compromiso' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Indicá la fecha de compromiso')
    .refine(v => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), 'La fecha no es válida');
const prioridadPlan = z.enum(PRIORIDADES_PLAN, { error: 'Prioridad no válida' }).optional();

/** Alta de un plan (`POST /api/okr-kpi/planes-accion`): nace de un indicador y, si se eligió, del registro que no cumplió. */
export const planEsquema = z.object({
    kpiId: z.string({ error: 'Elegí el indicador' }).trim().min(1, 'Elegí el indicador').max(64),
    kpiRegistroId: idOpcional,
    descripcion: accionPlan,
    causa: textoOpcional(2000, 'La causa admite hasta 2.000 caracteres'),
    responsableId: responsablePlan,
    fechaCompromiso: compromisoPlan,
    prioridad: prioridadPlan,
});

/** Edición: los mismos campos (salvo el indicador), todos opcionales. */
export const planEdicionEsquema = z.object({
    descripcion: accionPlan.optional(),
    causa: textoOpcional(2000, 'La causa admite hasta 2.000 caracteres'),
    responsableId: responsablePlan.optional(),
    fechaCompromiso: compromisoPlan.optional(),
    prioridad: prioridadPlan,
    /** Reabrir un plan cerrado (vuelve a en curso y se descarta su verificación pendiente). */
    reabrir: z.literal(true).optional(),
});

export const avanceEsquema = z.object({
    porcentaje: z.number({ error: 'Indicá el avance' }).int('El avance es un número entero').min(0, 'El avance va de 0 a 100').max(100, 'El avance va de 0 a 100'),
    comentario: z.string({ error: 'Contá qué se hizo' }).trim().min(3, 'Contá qué se hizo (al menos 3 caracteres)').max(2000, 'El comentario admite hasta 2.000 caracteres'),
});

export const cierreEsquema = z.object({
    resultado: z.string({ error: 'Contá el resultado' }).trim().min(5, 'Contá el resultado (al menos 5 caracteres)').max(4000, 'El resultado admite hasta 4.000 caracteres'),
    fechaCierre: compromisoPlan.optional(),
});

export const eficaciaEsquema = z.object({
    eficaz: z.boolean({ error: 'Indicá si fue eficaz' }),
    resultado: z.string({ error: 'Contá en qué te basás' }).trim().min(5, 'Contá en qué te basás (al menos 5 caracteres)').max(4000, 'El resultado admite hasta 4.000 caracteres'),
    observaciones: textoOpcional(2000, 'Las observaciones admiten hasta 2.000 caracteres'),
});

export const clavePeriodo = z.string({ error: 'Elegí el período' }).trim().regex(/^\d{4}(-(\d{2}(-\d{2})?|W\d{2}|T[1-4]|S[12]))?$/, 'El período no es válido');

export const registroEsquema = z.object({
    periodo: clavePeriodo,
    valor: z.number({ error: 'Escribí el valor' }),
    observaciones: textoOpcional(2000, 'Las observaciones admiten hasta 2.000 caracteres'),
    /** El registro vigente que se reemplaza (el que vio quien carga). */
    reemplazaId: idOpcional,
    /** Un valor que no cumple puede abrir su plan de acción en el mismo paso (con responsable y compromiso). */
    plan: z
        .object({
            descripcion: accionPlan,
            responsableId: responsablePlan,
            fechaCompromiso: compromisoPlan,
            prioridad: prioridadPlan,
        })
        .nullable()
        .optional(),
});

/** Carga masiva (`POST /api/okr-kpi/registros/lote`): las filas modificadas de la planilla. */
/** Vista previa del valor de un automático con el último resultado del dataset. */
export const vistaPreviaEsquema = z.object({
    datasetId: z.string({ error: 'Elegí el dataset' }).min(1, 'Elegí el dataset'),
    campoValor: textoOpcional(120, 'El campo admite hasta 120 caracteres'),
    funcionAgregacion: z.enum(FUNCIONES_AGREGACION, { error: 'Función no válida' }).nullable().optional(),
    tipoValor: z.enum(TIPOS_VALOR, { error: 'Tipo de valor no válido' }).optional(),
});

/** "Actualizar ahora" o "Recalcular período" de un indicador automático (sin período: el que corresponde). */
export const actualizacionEsquema = z.object({ periodo: clavePeriodo.nullable().optional() }, { error: 'El cuerpo no es válido' });

export const loteEsquema = z.object({
    filas: z
        .array(
            z.object({
                kpiId: z.string().min(1, 'Falta el indicador'),
                periodo: clavePeriodo,
                valor: z.number({ error: 'Escribí el valor' }),
                observaciones: textoOpcional(2000, 'Las observaciones admiten hasta 2.000 caracteres'),
                reemplazaId: idOpcional,
            })
        )
        .min(1, 'No hay valores para guardar')
        .max(MAXIMO_LOTE, `Se pueden guardar hasta ${MAXIMO_LOTE} valores por vez`),
}, { error: 'No hay valores para guardar' });

export const categoriaEsquema = z.object({
    nombre: z.string({ error: 'El nombre es obligatorio' }).trim().min(2, 'El nombre tiene que tener al menos 2 caracteres').max(60, 'El nombre admite hasta 60 caracteres'),
    orden: z.coerce.number().int().min(0).max(100_000).optional(),
    activa: z.boolean().optional(),
});

export const categoriaEdicionEsquema = categoriaEsquema.partial();
