/**
 * Del formulario de un indicador (ya validado con `kpiEsquema`) a los datos de Prisma, con las comprobaciones que
 * necesitan la base: objetivo, área y sector, categoría, responsable y dataset.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { DatosKpi } from './esquemas';
import { validarAreaSector } from './servidor';

type Actual = { okrId: string | null; areaId: string | null; sectorId: string | null; categoriaId: string | null; datasetId: string | null } | null;

/** Datos para crear o actualizar el indicador, o el motivo para rechazarlo. */
export async function datosDeKpi(d: DatosKpi, actual: Actual): Promise<{ error: string | null; datos: Prisma.KpiUncheckedUpdateInput | null }> {
    const rechazar = (error: string) => ({ error, datos: null });

    let areaId = d.areaId ?? null;
    let sectorId = d.sectorId ?? null;
    if (d.okrId && d.okrId !== actual?.okrId) {
        const okr = await prisma.okr.findFirst({ where: { id: d.okrId, eliminadoEn: null }, select: { estado: true, codigoOkr: true, areaId: true, sectorId: true } });
        if (!okr) return rechazar('El objetivo elegido no existe o está dado de baja');
        // Un alta sin área toma la del objetivo.
        if (!actual && d.areaId === undefined) {
            areaId = okr.areaId;
            sectorId = okr.sectorId;
        }
    }
    const area = await validarAreaSector(areaId, sectorId, { areaId: actual?.areaId ?? null, sectorId: actual?.sectorId ?? null });
    if (area.error) return rechazar(area.error);

    if (d.categoriaId && d.categoriaId !== actual?.categoriaId) {
        const c = await prisma.kpiCategoria.findUnique({ where: { id: d.categoriaId }, select: { activa: true, nombre: true } });
        if (!c) return rechazar('La categoría elegida no existe');
        if (!c.activa) return rechazar(`La categoría "${c.nombre}" está desactivada`);
    }
    if (d.responsableCargaId) {
        const op = await prisma.operator.findUnique({ where: { id: d.responsableCargaId }, select: { id: true } });
        if (!op) return rechazar('El responsable elegido no existe');
    }

    const automatico = d.tipoRegistro === 'Dataset';
    if (automatico && d.datasetId && d.datasetId !== actual?.datasetId) {
        const ds = await prisma.dataset.findFirst({ where: { id: d.datasetId, eliminadoEn: null }, select: { id: true } });
        if (!ds) return rechazar('El dataset elegido no existe o está dado de baja');
    }

    const rango = d.sentido === 'rango';
    const min = d.valorMinimoAceptable ?? null;
    const max = d.valorMaximoEsperado ?? null;
    const objetivo = d.valorObjetivo ?? (rango && min !== null && max !== null ? (min + max) / 2 : 0);

    return {
        error: null,
        datos: {
            nombre: d.nombre,
            descripcion: d.descripcion ?? null,
            okrId: d.okrId ?? null,
            areaId,
            sectorId,
            categoriaId: d.categoriaId ?? null,
            responsableCargaId: d.responsableCargaId ?? null,
            sentido: d.sentido,
            tipoValor: d.tipoValor,
            unidadMedida: d.tipoValor === 'porcentaje' ? '%' : d.unidadMedida ?? null,
            valorObjetivo: objetivo,
            // Mayor: solo el umbral inferior; menor: solo el superior; rango: los dos.
            valorMinimoAceptable: d.sentido === 'menor' ? null : min,
            valorMaximoEsperado: d.sentido === 'mayor' ? null : max,
            frecuenciaMedicion: d.frecuenciaMedicion,
            tipoRegistro: d.tipoRegistro,
            datasetId: automatico ? d.datasetId ?? null : null,
            campoValor: automatico ? d.campoValor ?? null : null,
            funcionAgregacion: automatico ? d.funcionAgregacion ?? null : null,
            permiteCargaManual: automatico ? d.permiteCargaManual === true : false,
            formulaCalculo: d.formulaCalculo ?? null,
            fuenteDatos: d.fuenteDatos ?? null,
            ...(d.estado !== undefined && { estado: d.estado }),
            ...(d.esSgi !== undefined && { esSgi: d.esSgi }),
        },
    };
}

/** Un indicador guardado como entrada de `kpiEsquema` (para combinarlo con los cambios de una edición). */
export function entradaDeKpi(k: Record<string, any>) {
    return {
        nombre: k.nombre,
        descripcion: k.descripcion,
        okrId: k.okrId,
        areaId: k.areaId,
        sectorId: k.sectorId,
        categoriaId: k.categoriaId,
        responsableCargaId: k.responsableCargaId,
        sentido: k.sentido,
        tipoValor: k.tipoValor,
        unidadMedida: k.unidadMedida,
        valorObjetivo: k.valorObjetivo,
        valorMinimoAceptable: k.sentido === 'menor' ? null : k.valorMinimoAceptable,
        valorMaximoEsperado: k.sentido === 'mayor' ? null : k.valorMaximoEsperado,
        frecuenciaMedicion: k.frecuenciaMedicion ?? 'Mensual',
        tipoRegistro: k.tipoRegistro === 'Dataset' ? 'Dataset' : 'Manual',
        datasetId: k.datasetId,
        campoValor: k.campoValor,
        funcionAgregacion: k.funcionAgregacion ? String(k.funcionAgregacion).toUpperCase() : null,
        permiteCargaManual: k.permiteCargaManual,
        formulaCalculo: k.formulaCalculo,
        fuenteDatos: k.fuenteDatos,
        estado: k.estado === 'Inactivo' ? 'Inactivo' : 'Activo',
        esSgi: k.esSgi,
    };
}
