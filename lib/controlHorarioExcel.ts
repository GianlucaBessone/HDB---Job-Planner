// Exportación a Excel del informe de control horario, para liquidar la quincena.
//   "Liquidación"            una fila por persona: horas a pagar, ausencias y llegadas tarde
//   "Detalle por día"        registro, fichada GPS, controlado y a pagar, cada grupo con su color
//   "Novedades"              faltas, permisos, carpetas médicas, vacaciones, licencias y llegadas tarde
//   "Proyectos y clientes"   horas registradas y a pagar por cliente y proyecto

import { esDiaHabil } from '@/lib/feriados';
import { formatDate } from '@/lib/formatDate';
import { generarLibro, type Celda, type Estilo, type Hoja, type ValorCelda } from '@/lib/excelEstilos';
import {
    agruparPorCliente,
    agruparPorOperador,
    calcularLiquidacion,
    controlDia,
    diasHabilesSinDatos,
    diaSemana,
    ESTADO_LABEL,
    evaluarFila,
    formatTramos,
    horasPorProyecto,
    listarNovedades,
    NOVEDAD_INFO,
    NOVEDAD_TIPOS,
    registroTrabajo,
    round2,
    sumarHorasProyecto,
    tramosAjuste,
    type ControlHorarioRow,
    type Liquidacion,
} from '@/lib/controlHorario';

export interface FiltrosExcelControl {
    from: string;
    to: string;
    operador?: string | null;
}

const HORAS = '#,##0.00;-#,##0.00;"-"';
const DIF = '+0.00;-0.00;"-"';
const ENTERO = '0;-0;"-"';
const FECHA = 'dd/mm/yyyy';

/** Un color por grupo de columnas: fuerte en el encabezado, suave en las celdas. */
const COLOR = {
    base: { fuerte: '334155', medio: 'E2E8F0', suave: undefined },
    registro: { fuerte: '1D4ED8', medio: 'DBEAFE', suave: 'F5F9FF' },
    gps: { fuerte: '0F766E', medio: 'CCFBF1', suave: 'F3FDFB' },
    controlado: { fuerte: '6D28D9', medio: 'EDE9FE', suave: 'FAF8FF' },
    pagar: { fuerte: '15803D', medio: 'DCFCE7', suave: 'F2FDF5' },
    ausencia: { fuerte: 'B91C1C', medio: 'FEE2E2', suave: 'FFF7F7' },
    estado: { fuerte: '334155', medio: 'E2E8F0', suave: undefined },
} as const;
type Grupo = keyof typeof COLOR;

const ALERTA: Estilo = { fondo: 'FEF3C7', color: '92400E', negrita: true };
const OK: Estilo = { fondo: 'DCFCE7', color: '166534', negrita: true };
const MAL: Estilo = { fondo: 'FEE2E2', color: '991B1B', negrita: true };

interface Columna {
    grupo: Grupo;
    titulo: string;
    ancho: number;
    formato?: string;
    alinear?: Estilo['alinear'];
    negrita?: boolean;
    ajustar?: boolean;
}

const celda = (v: ValorCelda, e: Estilo): Celda => ({ v, e });

/** Fecha AAAA-MM-DD como fecha de Excel, para poder ordenar y filtrar. */
function fechaExcel(fecha: string): number {
    return Math.round((Date.parse(`${fecha}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000);
}

const inicioGrupo = (cols: Columna[], c: number) => c > 0 && cols[c].grupo !== cols[c - 1].grupo;

function estiloCuerpo(cols: Columna[], c: number, extra: Estilo = {}): Estilo {
    const k = cols[c];
    return {
        borde: true,
        separador: inicioGrupo(cols, c) || undefined,
        fondo: COLOR[k.grupo].suave,
        formato: k.formato,
        alinear: k.alinear ?? (k.formato ? 'right' : 'left'),
        sangria: k.alinear !== 'center' || undefined,
        negrita: k.negrita,
        ajustar: k.ajustar,
        ...extra,
    };
}

const fila = (cols: Columna[], valores: ValorCelda[], extras: Record<number, Estilo> = {}, todas: Estilo = {}): Celda[] =>
    cols.map((_, c) => celda(valores[c] ?? null, estiloCuerpo(cols, c, { ...todas, ...extras[c] })));

/** Fila de total: mismo color del grupo, más fuerte y en negrita. */
const filaTotal = (cols: Columna[], valores: ValorCelda[]): Celda[] =>
    cols.map((k, c) => celda(valores[c] ?? null, estiloCuerpo(cols, c, { fondo: COLOR[k.grupo].medio, negrita: true, tamano: 11 })));

/** Dos filas de encabezado: el grupo (combinado) y el nombre de cada columna. */
function encabezado(cols: Columna[], titulos: Partial<Record<Grupo, string>>, desde: number) {
    const grupos: Celda[] = [];
    const nombres: Celda[] = [];
    const combinadas: Hoja['combinadas'] = [];
    let inicio = 0;
    cols.forEach((k, c) => {
        const abre = c === 0 || inicioGrupo(cols, c);
        if (abre) inicio = c;
        const separador = inicioGrupo(cols, c) || undefined;
        grupos.push(celda(abre ? titulos[k.grupo] ?? '' : null, { fondo: COLOR[k.grupo].fuerte, color: 'FFFFFF', negrita: true, tamano: 11, alinear: 'center', borde: true, separador }));
        nombres.push(celda(k.titulo, { fondo: COLOR[k.grupo].medio, negrita: true, alinear: 'center', ajustar: true, borde: true, separador }));
        const cierra = c === cols.length - 1 || cols[c + 1].grupo !== k.grupo;
        if (cierra && c > inicio) combinadas.push([desde, inicio, desde, c]);
    });
    return { filas: [grupos, nombres], combinadas };
}

/** Título, período y nota de lectura, iguales en todas las hojas. */
function portada(titulo: string, notas: { texto: string; alerta?: boolean }[], filtros: FiltrosExcelControl, columnas: number, emision: string) {
    const filas: Hoja['filas'] = [
        [celda(`HDB Servicios Eléctricos · ${titulo}`, { negrita: true, tamano: 14, color: '0F172A' })],
        [celda(`Período: ${formatDate(filtros.from)} al ${formatDate(filtros.to)}  ·  ${filtros.operador ? `Persona: ${filtros.operador}` : 'Todo el equipo'}  ·  ${emision}`, { color: '475569' })],
        ...notas.map(n => {
            const e: Estilo = n.alerta ? { ...ALERTA, ajustar: true } : { cursiva: true, color: '475569', ajustar: true };
            return [celda(n.texto, e)];
        }),
        [],
    ];
    const combinadas: NonNullable<Hoja['combinadas']> = filas.slice(0, -1).map((_, r) => [r, 0, r, columnas - 1]);
    const altos: Record<number, number> = { 0: 22 };
    notas.forEach((_, i) => { altos[2 + i] = 30; });
    return { filas, combinadas, altos };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// ── Hojas ────────────────────────────────────────────────────────────

function hojaLiquidacion(rows: ControlHorarioRow[], filtros: FiltrosExcelControl, emision: string, hoy: string): Hoja {
    const cols: Columna[] = [
        { grupo: 'base', titulo: 'Persona', ancho: 30, negrita: true },
        { grupo: 'pagar', titulo: 'Horas normales', ancho: 11, formato: HORAS },
        { grupo: 'pagar', titulo: 'Horas extra', ancho: 11, formato: HORAS },
        { grupo: 'pagar', titulo: 'Carpeta médica (h)', ancho: 11, formato: HORAS },
        { grupo: 'pagar', titulo: 'Vacaciones (h)', ancho: 11, formato: HORAS },
        { grupo: 'pagar', titulo: 'Licencia paga (h)', ancho: 11, formato: HORAS },
        { grupo: 'pagar', titulo: 'TOTAL A PAGAR (h)', ancho: 13, formato: HORAS, negrita: true },
        { grupo: 'ausencia', titulo: 'Faltas (días)', ancho: 9, formato: ENTERO },
        { grupo: 'ausencia', titulo: 'Permisos (días)', ancho: 9, formato: ENTERO },
        { grupo: 'ausencia', titulo: 'Llegadas tarde', ancho: 9, formato: ENTERO },
        { grupo: 'ausencia', titulo: 'Minutos tarde', ancho: 9, formato: ENTERO },
        { grupo: 'registro', titulo: 'Normales registradas', ancho: 11, formato: HORAS },
        { grupo: 'registro', titulo: 'Extra registradas', ancho: 11, formato: HORAS },
        { grupo: 'gps', titulo: 'Horas fichadas', ancho: 15, formato: HORAS },
        { grupo: 'estado', titulo: 'Días controlados', ancho: 11, formato: ENTERO },
        { grupo: 'estado', titulo: 'Días sin controlar', ancho: 11, formato: ENTERO },
        { grupo: 'estado', titulo: 'Días hábiles sin datos', ancho: 11, formato: ENTERO },
        { grupo: 'estado', titulo: 'Estado', ancho: 20, alinear: 'center' },
    ];
    const total = calcularLiquidacion(rows);
    const valores = (nombre: string, t: Liquidacion, sinDatos: number): ValorCelda[] => [
        nombre, t.normales, t.extra, t.novedades.carpeta_medica.horas, t.novedades.vacaciones.horas, t.novedades.licencia_paga.horas, t.pagables,
        t.novedades.falta.dias, t.novedades.permiso.dias, t.llegadasTarde, t.minutosTarde,
        t.registroNormales, t.registroExtra, t.gps, t.diasControlados, t.sinControlar, sinDatos,
        t.sinControlar > 0 ? 'FALTA CONTROLAR' : 'CONTROLADO',
    ];
    const p = portada('Liquidación de horas', [
        { texto: 'Para pagar usá las columnas verdes. Horas en decimales: 8,50 = 8 h 30 min. Las horas extra NO están incluidas en las normales. Las faltas y los permisos no suman horas.' },
        ...(total.sinControlar > 0
            ? [{ texto: `ATENCIÓN: hay ${plural(total.sinControlar, 'jornada', 'jornadas')} sin controlar. En esos días se tomaron las horas del registro del operario (0 h si fichó pero no cargó el registro).`, alerta: true }]
            : []),
    ], filtros, cols.length, emision);
    const h = encabezado(cols, { pagar: 'HORAS A PAGAR', ausencia: 'AUSENCIAS Y LLEGADAS TARDE', registro: 'REGISTRO', gps: 'FICHADA GPS', estado: 'CONTROL' }, p.filas.length);
    const cuerpo: Celda[][] = [];
    let sinDatosTotal = 0;
    for (const g of agruparPorOperador(rows)) {
        const t = calcularLiquidacion(g.rows);
        if (t.dias === 0) continue;
        const sinDatos = diasHabilesSinDatos(g.rows, filtros.from, filtros.to, hoy).length;
        sinDatosTotal += sinDatos;
        cuerpo.push(fila(cols, valores(g.nombre, t, sinDatos), {
            6: { fondo: COLOR.pagar.medio, tamano: 11 },
            ...(t.novedades.falta.dias ? { 7: MAL } : {}),
            ...(t.sinControlar ? { 15: ALERTA } : {}),
            ...(sinDatos ? { 16: ALERTA } : {}),
            17: t.sinControlar ? ALERTA : OK,
        }));
    }
    const enc = p.filas.length;
    return {
        nombre: 'Liquidación',
        colorPestana: COLOR.pagar.fuerte,
        filas: [...p.filas, ...h.filas, ...cuerpo, filaTotal(cols, valores(`TOTAL (${plural(total.operadores, 'persona', 'personas')})`, total, sinDatosTotal))],
        anchos: cols.map(c => c.ancho),
        altos: { ...p.altos, [enc]: 20, [enc + 1]: 34 },
        combinadas: [...p.combinadas, ...h.combinadas!],
        fijar: { filas: enc + 2, columnas: 1 },
        repetirFilas: [enc, enc + 1],
        filtro: cuerpo.length ? [enc + 1, 0, enc + 1 + cuerpo.length, cols.length - 1] : undefined,
    };
}

function hojaDetalle(rows: ControlHorarioRow[], filtros: FiltrosExcelControl, emision: string): Hoja {
    const cols: Columna[] = [
        { grupo: 'base', titulo: 'Persona', ancho: 26, negrita: true },
        { grupo: 'base', titulo: 'Fecha', ancho: 11, formato: FECHA, alinear: 'center' },
        { grupo: 'base', titulo: 'Día', ancho: 5, alinear: 'center' },
        { grupo: 'registro', titulo: 'Horario registrado', ancho: 27, ajustar: true },
        { grupo: 'registro', titulo: 'Proyectos', ancho: 30, ajustar: true },
        { grupo: 'registro', titulo: 'Normales registradas', ancho: 11, formato: HORAS },
        { grupo: 'registro', titulo: 'Extra registradas', ancho: 11, formato: HORAS },
        { grupo: 'gps', titulo: 'Horario fichado', ancho: 27, ajustar: true },
        { grupo: 'gps', titulo: 'Horas fichadas', ancho: 9, formato: HORAS },
        { grupo: 'gps', titulo: 'Dif. con registro', ancho: 9, formato: DIF },
        { grupo: 'controlado', titulo: 'Horario controlado', ancho: 27, ajustar: true },
        { grupo: 'controlado', titulo: 'Normales controladas', ancho: 11, formato: HORAS },
        { grupo: 'controlado', titulo: 'Extra controladas', ancho: 11, formato: HORAS },
        { grupo: 'controlado', titulo: 'Controló', ancho: 20 },
        { grupo: 'pagar', titulo: 'Normales a pagar', ancho: 10, formato: HORAS },
        { grupo: 'pagar', titulo: 'Extra a pagar', ancho: 10, formato: HORAS },
        { grupo: 'pagar', titulo: 'Novedad pagable (h)', ancho: 10, formato: HORAS },
        { grupo: 'pagar', titulo: 'TOTAL A PAGAR (h)', ancho: 11, formato: HORAS, negrita: true },
        { grupo: 'estado', titulo: 'Novedad', ancho: 17 },
        { grupo: 'estado', titulo: 'Llegada tarde (min)', ancho: 12, formato: ENTERO },
        { grupo: 'estado', titulo: 'Control', ancho: 18, alinear: 'center' },
        { grupo: 'estado', titulo: 'Registro vs. fichada', ancho: 20 },
        { grupo: 'estado', titulo: 'Observación', ancho: 34, ajustar: true },
    ];
    const p = portada('Detalle por día', [
        { texto: 'Azul: lo que cargó el operario. Turquesa: lo que marcó el teléfono. Violeta: lo que definió quien controló (vacío si el día no se controló). Verde: lo que se paga; sin control, vale el registro.' },
    ], filtros, cols.length, emision);
    const h = encabezado(cols, { base: 'JORNADA', registro: 'REGISTRO DEL OPERARIO', gps: 'FICHADA GPS', controlado: 'CONTROLADO', pagar: 'A PAGAR', estado: 'NOVEDADES Y ESTADO' }, p.filas.length);

    const cuerpo: Celda[][] = [];
    const altos: Record<number, number> = {};
    const enc = p.filas.length;
    for (const g of agruparPorOperador(rows)) {
        for (const r of g.rows) {
            const c = controlDia(r);
            if (!c.conDatos) continue;
            const ev = evaluarFila(r);
            const reg = registroTrabajo(r);
            const causas = r.registro?.novedades?.map(n => n.causa).join(', ') || null;
            const horarioReg = reg ? formatTramos(reg.tramos) : causas;
            const horarioGps = r.gps ? formatTramos(r.gps.tramos, true) : null;
            const horarioCtrl = c.controlado ? (r.ajuste ? formatTramos(tramosAjuste(r.ajuste)) : 'No trabajó') : null;
            const lineas = Math.max(1, ...[horarioReg, horarioGps, horarioCtrl].map(x => Math.ceil((x?.length ?? 0) / 28)), Math.ceil(r.proyectos.join(', ').length / 32), Math.ceil((c.observacion?.length ?? 0) / 36));
            if (lineas > 1) altos[enc + 2 + cuerpo.length] = 14 * lineas + 2;
            cuerpo.push(fila(cols, [
                r.operatorName, fechaExcel(r.fecha), diaSemana(r.fecha),
                horarioReg, reg ? Array.from(new Set(reg.tramos.map(t => t.proyecto).filter(Boolean))).join(', ') : null,
                reg ? round2(reg.horas - reg.horasExtra) : null, reg ? reg.horasExtra : null,
                horarioGps, r.gps ? r.gps.horas : null, ev.diferencia,
                horarioCtrl, c.controlado ? c.normales : null, c.controlado ? c.extra : null, c.controlado ? c.controladoPor : null,
                c.normales, c.extra, c.novedad?.horas ?? 0, c.pagables,
                c.novedad ? NOVEDAD_INFO[c.novedad.tipo].label : null, r.llegadaTarde?.minutos ?? null,
                c.controlado ? 'CONTROLADO' : 'SIN CONTROLAR',
                reg || r.gps ? ESTADO_LABEL[ev.estado] : null,
                c.observacion,
            ], {
                ...(!esDiaHabil(r.fecha) ? { 2: { fondo: 'E2E8F0', negrita: true } } : {}),
                ...(ev.estado === 'diferencia' ? { 9: ALERTA } : {}),
                17: { fondo: COLOR.pagar.medio },
                // Las extra se destacan en cada grupo para poder compararlas de un vistazo
                ...(reg && reg.horasExtra > 0 ? { 6: { negrita: true, color: COLOR.registro.fuerte } } : {}),
                ...(c.controlado && c.extra > 0 ? { 12: { negrita: true, color: COLOR.controlado.fuerte } } : {}),
                ...(c.extra > 0 ? { 15: { negrita: true, color: COLOR.pagar.fuerte } } : {}),
                ...(c.novedad ? { 18: c.novedad.tipo === 'falta' ? MAL : { negrita: true } } : {}),
                ...(r.llegadaTarde ? { 19: MAL } : {}),
                20: c.controlado ? OK : ALERTA,
                ...(ev.conDiferencia ? { 21: ALERTA } : {}),
            }));
        }
    }
    const t = calcularLiquidacion(rows);
    const ctrl = calcularLiquidacion(rows.filter(r => controlDia(r).controlado));
    const total = filaTotal(cols, [
        'TOTAL', null, null, null, null, t.registroNormales, t.registroExtra, null, t.gps, t.diferenciaNeta,
        null, ctrl.normales, ctrl.extra, null, t.normales, t.extra, t.horasNovedades, t.pagables,
        null, t.minutosTarde, t.sinControlar ? `${t.sinControlar} sin controlar` : 'Todo controlado', `${t.conDiferencia} con diferencia`, null,
    ]);
    return {
        nombre: 'Detalle por día',
        colorPestana: COLOR.registro.fuerte,
        filas: [...p.filas, ...h.filas, ...cuerpo, total],
        anchos: cols.map(c => c.ancho),
        altos: { ...altos, ...p.altos, [enc]: 20, [enc + 1]: 34 },
        combinadas: [...p.combinadas, ...h.combinadas!],
        fijar: { filas: enc + 2, columnas: 3 },
        repetirFilas: [enc, enc + 1],
        filtro: cuerpo.length ? [enc + 1, 0, enc + 1 + cuerpo.length, cols.length - 1] : undefined,
    };
}

function hojaNovedades(rows: ControlHorarioRow[], filtros: FiltrosExcelControl, emision: string): Hoja {
    const cols: Columna[] = [
        { grupo: 'base', titulo: 'Novedad', ancho: 18, negrita: true },
        { grupo: 'base', titulo: 'Persona', ancho: 28 },
        { grupo: 'base', titulo: 'Fecha', ancho: 12, formato: FECHA, alinear: 'center' },
        { grupo: 'base', titulo: 'Día', ancho: 6, alinear: 'center' },
        { grupo: 'pagar', titulo: 'Horas pagables', ancho: 16, formato: HORAS },
        { grupo: 'ausencia', titulo: 'Tenía que entrar', ancho: 10, alinear: 'center' },
        { grupo: 'ausencia', titulo: 'Llegó', ancho: 10, alinear: 'center' },
        { grupo: 'ausencia', titulo: 'Minutos tarde', ancho: 10, formato: ENTERO },
        { grupo: 'estado', titulo: 'Origen', ancho: 26 },
        { grupo: 'estado', titulo: 'Control', ancho: 15, alinear: 'center' },
        { grupo: 'estado', titulo: 'Observación', ancho: 44, ajustar: true },
    ];
    const p = portada('Faltas, permisos, carpetas médicas y llegadas tarde', [
        { texto: 'Ordenado por tipo de novedad. Las faltas y los permisos no suman horas. "Sin controlar": la cargó el operario o sale del período de vacaciones, y nadie la confirmó todavía.' },
    ], filtros, cols.length, emision);
    const h = encabezado(cols, { base: 'NOVEDAD', pagar: 'A PAGAR', ausencia: 'LLEGADA TARDE', estado: 'DETALLE' }, p.filas.length);
    const orden = [...NOVEDAD_TIPOS, 'llegada_tarde'] as string[];
    // El ordenamiento es estable: dentro de cada tipo queda por persona y fecha
    const items = listarNovedades(rows).sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo));
    const cuerpo = items.map(n => {
        const tarde = n.tipo === 'llegada_tarde' ? n.row.llegadaTarde! : null;
        return fila(cols, [
            n.label, n.row.operatorName, fechaExcel(n.row.fecha), diaSemana(n.row.fecha), n.horas,
            tarde?.horaEsperada, tarde?.horaLlegada, tarde?.minutos, n.origen,
            n.controlado ? 'CONTROLADO' : 'SIN CONTROLAR', tarde ? tarde.observacion : n.detalle,
        ], {
            0: n.tipo === 'falta' || tarde ? MAL : n.horas ? OK : ALERTA,
            9: n.controlado ? OK : ALERTA,
        });
    });
    const enc = p.filas.length;
    const t = calcularLiquidacion(rows);
    return {
        nombre: 'Novedades',
        colorPestana: COLOR.ausencia.fuerte,
        filas: [
            ...p.filas, ...h.filas,
            ...(cuerpo.length ? cuerpo : [fila(cols, ['Sin novedades en el período'])]),
            filaTotal(cols, ['TOTAL', plural(items.length, 'novedad', 'novedades'), null, null, t.horasNovedades, null, plural(t.llegadasTarde, 'vez', 'veces'), t.minutosTarde]),
        ],
        anchos: cols.map(c => c.ancho),
        altos: { ...p.altos, [enc]: 20, [enc + 1]: 34 },
        combinadas: [...p.combinadas, ...h.combinadas!],
        fijar: { filas: enc + 2, columnas: 2 },
        repetirFilas: [enc, enc + 1],
        filtro: cuerpo.length ? [enc + 1, 0, enc + 1 + cuerpo.length, cols.length - 1] : undefined,
    };
}

function hojaProyectos(rows: ControlHorarioRow[], filtros: FiltrosExcelControl, emision: string): Hoja {
    const cols: Columna[] = [
        { grupo: 'base', titulo: 'Cliente', ancho: 32 },
        { grupo: 'base', titulo: 'Proyecto', ancho: 40 },
        { grupo: 'base', titulo: 'Código', ancho: 13 },
        { grupo: 'registro', titulo: 'Normales registradas', ancho: 12, formato: HORAS },
        { grupo: 'registro', titulo: 'Extra registradas', ancho: 12, formato: HORAS },
        { grupo: 'pagar', titulo: 'Normales a pagar', ancho: 12, formato: HORAS },
        { grupo: 'pagar', titulo: 'Extra a pagar', ancho: 12, formato: HORAS },
        { grupo: 'pagar', titulo: 'TOTAL (h)', ancho: 12, formato: HORAS, negrita: true },
        { grupo: 'estado', titulo: 'Personas', ancho: 52, ajustar: true },
    ];
    const p = portada('Horas por cliente y proyecto', [
        { texto: 'Las horas a pagar de cada día se reparten entre los proyectos según lo que cada uno tuvo en el registro (sin registro, según la fichada). No incluye carpetas médicas, vacaciones ni licencias.' },
    ], filtros, cols.length, emision);
    const h = encabezado(cols, { base: 'CLIENTE Y PROYECTO', registro: 'REGISTRO', pagar: 'CONTROLADAS / A PAGAR', estado: 'QUIÉNES TRABAJARON' }, p.filas.length);
    const items = horasPorProyecto(rows);
    const cuerpo: Celda[][] = [];
    const num = (x: { registroNormales: number; registroExtra: number; controladasNormales: number; controladasExtra: number }) =>
        [x.registroNormales, x.registroExtra, x.controladasNormales, x.controladasExtra, round2(x.controladasNormales + x.controladasExtra)];
    for (const c of agruparPorCliente(items)) {
        for (const x of c.proyectos) cuerpo.push(fila(cols, [c.cliente, x.proyecto, x.codigo, ...num(x), x.operadores.join(', ')]));
        cuerpo.push(fila(cols, [`Subtotal ${c.cliente}`, plural(c.proyectos.length, 'proyecto', 'proyectos'), null, ...num(c.total), null], {}, { negrita: true, fondo: 'E2E8F0' }));
    }
    const enc = p.filas.length;
    return {
        nombre: 'Proyectos y clientes',
        colorPestana: COLOR.controlado.fuerte,
        filas: [
            ...p.filas, ...h.filas,
            ...(cuerpo.length ? cuerpo : [fila(cols, ['Sin horas en el período'])]),
            filaTotal(cols, ['TOTAL', plural(items.length, 'proyecto', 'proyectos'), null, ...num(sumarHorasProyecto(items)), null]),
        ],
        anchos: cols.map(c => c.ancho),
        altos: { ...p.altos, [enc]: 20, [enc + 1]: 34 },
        combinadas: [...p.combinadas, ...h.combinadas!],
        fijar: { filas: enc + 2, columnas: 0 },
        repetirFilas: [enc, enc + 1],
    };
}

/** Hojas del informe (sin descargar), para poder probarlas. */
export function hojasControlHorario(rows: ControlHorarioRow[], filtros: FiltrosExcelControl, emitidoPor?: string | null, emitido = new Date()): Hoja[] {
    const zona = { timeZone: 'America/Argentina/Buenos_Aires' } as const;
    const hoy = emitido.toLocaleDateString('en-CA', zona);
    const emision = `Emitido el ${formatDate(hoy)} ${emitido.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, ...zona })}${emitidoPor ? ` por ${emitidoPor}` : ''}`;
    return [
        hojaLiquidacion(rows, filtros, emision, hoy),
        hojaDetalle(rows, filtros, emision),
        hojaNovedades(rows, filtros, emision),
        hojaProyectos(rows, filtros, emision),
    ];
}

export async function exportarControlHorarioExcel(rows: ControlHorarioRow[], filtros: FiltrosExcelControl, emitidoPor?: string | null): Promise<void> {
    const bytes = await generarLibro(hojasControlHorario(rows, filtros, emitidoPor));
    const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const persona = filtros.operador ? `_${filtros.operador.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_')}` : '';
    a.download = `Control_horario_${filtros.from}_${filtros.to}${persona}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
