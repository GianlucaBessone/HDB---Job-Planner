import { ALERTA_INFO, CONFIANZA_LABEL, type FilaPanel } from '@/lib/costos/panel';
import { REFERENCIA_LABEL, estadoLabel } from './etiquetas';

const pct = (n: number | null) => (n === null ? null : Math.round(n * 1000) / 10);

/** Descarga las filas visibles: una hoja por proyecto y otra con el detalle por rubro. Los importes van como números. */
export async function exportarExcel(filas: FilaPanel[], hoy: string) {
    const XLSX = await import('xlsx');
    const proyectos = filas.map((f) => ({
        'Código': f.codigo ?? '',
        'Proyecto': f.nombre,
        'Cliente': f.cliente,
        'Estado': estadoLabel(f.estado),
        'Presupuesto': f.presupuesto ?? '',
        'Desde': f.desde ?? '',
        'Hasta': f.hasta ?? '',
        'Avance %': pct(f.avance),
        'Horas previstas': f.horasPrevistas || null,
        'Horas reales': f.horas,
        'Cotizado o a cobrar': f.venta,
        'Costo previsto': f.previsto,
        'Costo real': f.costo,
        'Costo proyectado al cierre': f.proyeccion?.costo ?? null,
        'Margen previsto %': pct(f.margenPrevisto),
        'Margen': f.referencia.margen,
        'Margen %': pct(f.referencia.porcentaje),
        'Tipo de margen': REFERENCIA_LABEL[f.referencia.tipo],
        'Alertas': f.alertas.map((a) => ALERTA_INFO[a].label).join(', '),
        'Datos': CONFIANZA_LABEL[f.confianza],
        'Qué falta o revisar': f.motivos.join('. '),
    }));
    const rubros = filas.flatMap((f) => f.rubros.map((r) => ({
        'Código': f.codigo ?? '',
        'Proyecto': f.nombre,
        'Cliente': f.cliente,
        'Rubro': r.label,
        'Cotizado o a cobrar': r.venta,
        'Costo previsto': r.previsto,
        'Costo real': r.costo,
    })));
    const libro = XLSX.utils.book_new();
    const hoja = (datos: object[], nombre: string) => {
        const h = XLSX.utils.json_to_sheet(datos);
        h['!cols'] = Object.keys(datos[0] ?? {}).map((k) => ({ wch: k === 'Proyecto' ? 38 : k === 'Qué falta o revisar' ? 60 : Math.max(12, k.length + 2) }));
        XLSX.utils.book_append_sheet(libro, h, nombre);
    };
    hoja(proyectos, 'Proyectos (sin IVA)');
    hoja(rubros, 'Por rubro (sin IVA)');
    XLSX.writeFile(libro, `Rentabilidad_${hoy}.xlsx`);
}
