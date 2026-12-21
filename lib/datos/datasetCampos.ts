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
    estado: true,
    habilitado: true,
    modoConsulta: true,
    consultaSQL: true,
    definicionVisual: true,
    variables: true,
    tipoEjecucion: true,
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

/** Lo que alcanza para mostrar un dataset vinculado (KPI, gráficos, tablero). */
export const CAMPOS_DATASET_VINCULADO = {
    id: true,
    codigoDataset: true,
    nombre: true,
    estado: true,
    ultimaEjecucion: true,
} satisfies Prisma.DatasetSelect;

const CAMPOS_AUDITORIA = [
    'codigoDataset', 'nombre', 'descripcion', 'responsableId', 'estado', 'habilitado',
    'modoConsulta', 'consultaSQL', 'definicionVisual', 'variables', 'tipoEjecucion',
    'frecuencia', 'horaEjecucion', 'zonaHoraria', 'proximaEjecucion', 'timeoutSegundos', 'limiteRegistros',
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
