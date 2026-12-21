/**
 * Campos de `Dataset` que devuelven las APIs y que guarda la auditoría.
 *
 * `ultimoResultado` (hasta miles de filas en JSON) queda afuera: ninguna
 * pantalla lo usa y engordaba cada listado y cada registro de auditoría.
 */
import type { Prisma } from '@prisma/client';

export const CAMPOS_DATASET = {
    id: true,
    codigoDataset: true,
    nombre: true,
    descripcion: true,
    responsableId: true,
    categoriaId: true,
    estado: true,
    habilitado: true,
    modoConsulta: true,
    consultaSQL: true,
    definicionVisual: true,
    variables: true,
    tipoEjecucion: true,
    programacion: true,
    programacionActiva: true,
    cronExpresion: true,
    frecuencia: true,
    horaEjecucion: true,
    zonaHoraria: true,
    proximaEjecucion: true,
    ultimaEjecucion: true,
    timeoutSegundos: true,
    limiteRegistros: true,
    ultimoSchema: true,
    fechaCreacion: true,
    fechaModificacion: true,
    usuarioCreacionId: true,
} satisfies Prisma.DatasetSelect;

/**
 * Fila del listado: sin la consulta ni la definición visual (pueden ser largas y el listado no las muestra).
 * Para editar se pide el dataset completo.
 */
export const CAMPOS_DATASET_LISTADO = {
    id: true,
    codigoDataset: true,
    nombre: true,
    descripcion: true,
    responsableId: true,
    categoriaId: true,
    estado: true,
    habilitado: true,
    modoConsulta: true,
    tipoEjecucion: true,
    programacion: true,
    programacionActiva: true,
    frecuencia: true,
    horaEjecucion: true,
    zonaHoraria: true,
    proximaEjecucion: true,
    ultimaEjecucion: true,
    timeoutSegundos: true,
    limiteRegistros: true,
    fallasConsecutivas: true,
    fechaCreacion: true,
    fechaModificacion: true,
} satisfies Prisma.DatasetSelect;

/** Lo que alcanza para mostrar un dataset vinculado (KPI, gráficos, tablero). */
export const CAMPOS_DATASET_VINCULADO = {
    id: true,
    codigoDataset: true,
    nombre: true,
    estado: true,
    ultimaEjecucion: true,
} satisfies Prisma.DatasetSelect;

const CAMPOS_AUDITORIA = [
    'codigoDataset', 'nombre', 'descripcion', 'responsableId', 'categoriaId', 'estado', 'habilitado',
    'modoConsulta', 'consultaSQL', 'definicionVisual', 'variables', 'tipoEjecucion', 'programacion',
    'programacionActiva', 'zonaHoraria', 'proximaEjecucion', 'timeoutSegundos', 'limiteRegistros',
] as const;

/** Definición del dataset para la auditoría, sin resultados ni relaciones. */
export function datasetParaAuditoria(dataset: Record<string, any> | null | undefined): Record<string, any> | null {
    if (!dataset) return null;
    const resumen: Record<string, any> = {};
    for (const campo of CAMPOS_AUDITORIA) {
        if (campo in dataset) resumen[campo] = dataset[campo];
    }
    return resumen;
}
