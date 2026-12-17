// Exportación a Excel del informe de control horario.
// Hoja 1 "Total general": alcance, resumen y totales por operador.
// Hoja 2 "Registro completo": una fila por jornada con todas las columnas.

import { formatDate } from '@/lib/formatDate';
import {
    calcularTotales,
    ESTADO_LABEL,
    evaluarFila,
    formatTramos,
    round2,
    tramosAjuste,
    type ControlHorarioRow,
} from '@/lib/controlHorario';

export interface FiltrosExcelControl {
    from: string;
    to: string;
    operador?: string | null;
    proyecto?: string | null;
}

type Celda = string | number | null;

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const HORAS_FMT = '0.00';
const DIF_FMT = '+0.00;-0.00;0.00';

function diaSemana(fecha: string): string {
    const d = new Date(`${fecha}T12:00:00`);
    return isNaN(d.getTime()) ? '' : DIAS[d.getDay()];
}

export async function exportarControlHorarioExcel(
    rows: ControlHorarioRow[],
    filtros: FiltrosExcelControl,
    emitidoPor?: string | null
): Promise<void> {
    const XLSX = await import('xlsx');
    const emitido = new Date();
    const totales = calcularTotales(rows);

    // ── Hoja 1: Total general ────────────────────────────────────────
    const porOperador = new Map<string, { nombre: string; rows: ControlHorarioRow[] }>();
    for (const r of rows) {
        const g = porOperador.get(r.operatorId) ?? { nombre: r.operatorName, rows: [] };
        g.rows.push(r);
        porOperador.set(r.operatorId, g);
    }

    const resumen: Celda[][] = [
        ['Informe de control horario — HDB Servicios Eléctricos'],
        ['Período', `${formatDate(filtros.from)} al ${formatDate(filtros.to)}`],
        ['Operador', filtros.operador || 'Todos'],
        ['Proyecto', filtros.proyecto || 'Todos'],
        ['Emitido', `${formatDate(emitido)} ${emitido.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}${emitidoPor ? ` por ${emitidoPor}` : ''}`],
        [],
        ['Resumen de horas'],
        ['Jornadas analizadas', totales.dias],
        ['Operadores', totales.operadores],
        ['Horas registro', totales.horasRegistro],
        ['De ellas, extra', totales.horasExtra],
        ['Horas fichada GPS', totales.horasGps],
        ['Diferencia neta (GPS − registro)', totales.diferenciaNeta],
        ['Ajustes cargados', totales.ajustes],
        ['Horas ajustadas', totales.horasAjustadas],
        ['Horas finales', totales.horasFinales],
        ['Jornadas con diferencia', totales.filasConDiferencia],
        ['Sin fichada', totales.sinGps],
        ['Sin registro', totales.sinRegistro],
        ['Fichada sin cierre', totales.gpsAbiertas],
        ['Llegadas tarde marcadas', totales.llegadasTarde],
        [],
        ['Totales por operador'],
    ];
    // Filas del resumen con horas (índice → formato)
    const formatosResumen: Record<number, string> = { 9: HORAS_FMT, 10: HORAS_FMT, 11: HORAS_FMT, 12: DIF_FMT, 14: HORAS_FMT, 15: HORAS_FMT };

    const encabezadoOperador = ['Operador', 'Jornadas', 'H. registro', 'H. extra', 'H. GPS', 'Dif. GPS − reg.', 'Ajustes', 'H. ajustadas', 'H. finales', 'Con diferencia'];
    const inicioTabla = resumen.length;
    resumen.push(encabezadoOperador);
    for (const g of Array.from(porOperador.values())) {
        const t = calcularTotales(g.rows);
        resumen.push([g.nombre, t.dias, t.horasRegistro, t.horasExtra, t.horasGps, t.diferenciaNeta, t.ajustes, t.horasAjustadas, t.horasFinales, t.filasConDiferencia]);
    }
    resumen.push(['Total general', totales.dias, totales.horasRegistro, totales.horasExtra, totales.horasGps, totales.diferenciaNeta, totales.ajustes, totales.horasAjustadas, totales.horasFinales, totales.filasConDiferencia]);

    const wsTotal = XLSX.utils.aoa_to_sheet(resumen);
    for (const [fila, z] of Object.entries(formatosResumen)) {
        const cell = wsTotal[XLSX.utils.encode_cell({ r: Number(fila), c: 1 })];
        if (cell) cell.z = z;
    }
    for (let r = inicioTabla + 1; r < resumen.length; r++) {
        for (const c of [2, 3, 4, 7, 8]) {
            const cell = wsTotal[XLSX.utils.encode_cell({ r, c })];
            if (cell) cell.z = HORAS_FMT;
        }
        const dif = wsTotal[XLSX.utils.encode_cell({ r, c: 5 })];
        if (dif) dif.z = DIF_FMT;
    }
    wsTotal['!cols'] = [{ wch: 32 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 15 }, { wch: 9 }, { wch: 13 }, { wch: 11 }, { wch: 15 }];

    // ── Hoja 2: Registro completo ────────────────────────────────────
    const detalle: Celda[][] = [[
        'Operador', 'Fecha', 'Día', 'Proyectos',
        'Ingreso registro', 'Egreso registro', 'H. registro', 'H. extra',
        'Ingreso GPS', 'Egreso GPS', 'Fichada sin cierre', 'H. GPS', 'Dif. GPS − reg.',
        'Ingreso ajuste', 'Egreso ajuste', 'H. ajuste', 'Ajustado por',
        'H. finales', 'Estado', 'Causas', 'Observación', 'Llegada tarde (min)',
        'Tramos registro', 'Tramos GPS', 'Tramos ajuste',
    ]];
    const ordenadas = [...rows].sort((a, b) => a.operatorName.localeCompare(b.operatorName, 'es') || a.fecha.localeCompare(b.fecha));
    for (const r of ordenadas) {
        const ev = evaluarFila(r);
        const { registro, gps, ajuste } = r;
        detalle.push([
            r.operatorName,
            formatDate(r.fecha),
            diaSemana(r.fecha),
            r.proyectos.join(', '),
            registro?.ingreso ?? null,
            registro?.egreso ?? null,
            registro ? registro.horas : null,
            registro ? registro.horasExtra : null,
            gps?.ingreso ?? null,
            gps?.abierta ? null : gps?.egreso ?? null,
            gps ? (gps.abierta ? 'Sí' : 'No') : null,
            gps ? gps.horas : null,
            ev.diferencia,
            ajuste?.horaIngreso ?? null,
            ajuste?.horaEgreso ?? null,
            ajuste ? ajuste.horas : null,
            ajuste?.ajustadoPorNombre ?? null,
            ev.horasFinales,
            ESTADO_LABEL[ev.estado],
            registro?.causas.join(', ') || null,
            ajuste?.observacion ?? null,
            r.llegadaTarde ? r.llegadaTarde.minutos : null,
            // Jornada cortada: cada registro, fichada y tramo del ajuste por separado
            registro ? formatTramos(registro.tramos) : null,
            gps ? formatTramos(gps.tramos, true) : null,
            ajuste ? formatTramos(tramosAjuste(ajuste)) : null,
        ]);
    }
    detalle.push([
        'Total general', `${totales.dias} jornadas`, null, null,
        null, null, totales.horasRegistro, totales.horasExtra,
        null, null, null, totales.horasGps, round2(totales.diferenciaNeta),
        null, null, totales.ajustes ? totales.horasAjustadas : null, null,
        totales.horasFinales, `${totales.filasConDiferencia} con diferencia`, null, null,
        totales.llegadasTarde ? `${totales.llegadasTarde} llegadas tarde` : null,
        null, null, null,
    ]);

    const wsDetalle = XLSX.utils.aoa_to_sheet(detalle);
    for (let r = 1; r < detalle.length; r++) {
        for (const c of [6, 7, 11, 15, 17]) {
            const cell = wsDetalle[XLSX.utils.encode_cell({ r, c })];
            if (cell && cell.t === 'n') cell.z = HORAS_FMT;
        }
        const dif = wsDetalle[XLSX.utils.encode_cell({ r, c: 12 })];
        if (dif && dif.t === 'n') dif.z = DIF_FMT;
    }
    wsDetalle['!cols'] = [
        { wch: 24 }, { wch: 11 }, { wch: 5 }, { wch: 32 },
        { wch: 9 }, { wch: 9 }, { wch: 10 }, { wch: 9 },
        { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 12 },
        { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 20 },
        { wch: 10 }, { wch: 16 }, { wch: 28 }, { wch: 32 }, { wch: 12 },
        { wch: 30 }, { wch: 30 }, { wch: 30 },
    ];
    wsDetalle['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: detalle.length - 2, c: detalle[0].length - 1 } }) };

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsTotal, 'Total general');
    XLSX.utils.book_append_sheet(wb, wsDetalle, 'Registro completo');
    XLSX.writeFile(wb, `Control_horario_${filtros.from}_${filtros.to}.xlsx`);
}
