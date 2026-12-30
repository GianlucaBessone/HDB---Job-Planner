'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { Button, Dialog, SegmentedControl } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { exportarControlHorarioExcel } from '@/lib/controlHorarioExcel';
import { formatDate } from '@/lib/formatDate';
import { useFeriados } from '@/lib/store/useFeriadosStore';
import {
    agruparPorCliente,
    agruparPorOperador,
    calcularLiquidacion,
    controlDia,
    diasHabilesSinDatos,
    diaSemana,
    ESTADO_LABEL,
    evaluarFila,
    formatDiferencia,
    formatHoras,
    formatRango,
    horasPorProyecto,
    JORNADA_HORAS,
    listarNovedades,
    NOVEDAD_INFO,
    NOVEDAD_TIPOS,
    registroTrabajo,
    round2,
    sumarHorasProyecto,
    TOLERANCIA_MINUTOS,
    tramosAjuste,
    type ControlHorarioRow,
    type ItemNovedad,
} from '@/lib/controlHorario';
import { hoyAR, nombrePeriodo } from './comun';

interface Props {
    open: boolean;
    onClose: () => void;
    /** Filas de todo el equipo en el período. */
    rows: ControlHorarioRow[];
    from: string;
    to: string;
    /** Persona elegida en la vista: el informe se abre solo con ella. */
    operatorId: string;
    emitidoPor?: string | null;
}

const PRINT_ROOT_ID = 'control-horario-print-root';

export default function InformeControlHorario({ open, onClose, rows: todas, from, to, operatorId, emitidoPor }: Props) {
    const [mounted, setMounted] = React.useState(false);
    const [formato, setFormato] = React.useState<'pdf' | 'excel'>('pdf');
    const [exportando, setExportando] = React.useState(false);
    const [persona, setPersona] = React.useState('');
    React.useEffect(() => setMounted(true), []);
    React.useEffect(() => { if (open) setPersona(todas.some(r => r.operatorId === operatorId) ? operatorId : ''); }, [open, operatorId]); // eslint-disable-line react-hooks/exhaustive-deps

    const personas = agruparPorOperador(todas);
    const rows = persona ? todas.filter(r => r.operatorId === persona) : todas;
    const operador = persona ? personas.find(p => p.operatorId === persona)?.nombre ?? null : null;
    const filtros = { from, to, operador };

    const descargarExcel = async () => {
        setExportando(true);
        try {
            await exportarControlHorarioExcel(rows, filtros, emitidoPor);
            showToast('Informe descargado en Excel', 'success');
        } catch (err) {
            console.error(err);
            showToast('No se pudo generar el Excel', 'error');
        } finally {
            setExportando(false);
        }
    };

    React.useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
                e.preventDefault();
                window.print();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    if (!open) return null;

    const emitido = new Date();

    return (
        <>
            <style
                dangerouslySetInnerHTML={{
                    __html: `
                @media print {
                    @page { size: A4 landscape; margin: 10mm; }
                    html, body { height: auto !important; overflow: visible !important; background: white !important; }
                    body.modal-open { position: static !important; top: auto !important; }
                    body > *:not(#${PRINT_ROOT_ID}) { display: none !important; }
                    #${PRINT_ROOT_ID} {
                        display: block !important;
                        color: black;
                        -webkit-print-color-adjust: exact;
                        print-color-adjust: exact;
                    }
                    #${PRINT_ROOT_ID} thead { display: table-header-group; }
                    #${PRINT_ROOT_ID} tfoot { display: table-row-group; }
                    #${PRINT_ROOT_ID} tr { break-inside: avoid; }
                    #${PRINT_ROOT_ID} .informe-seccion { break-inside: auto; }
                    #${PRINT_ROOT_ID} .informe-salto { break-before: page; }
                    .dark #${PRINT_ROOT_ID}, .dark #${PRINT_ROOT_ID} * {
                        color: black !important;
                        border-color: #94a3b8 !important;
                    }
                    .dark #${PRINT_ROOT_ID} * { background-color: transparent !important; }
                }
            `,
                }}
            />
            {/* Copia para imprimir: directo en <body>, fuera del diálogo con scroll */}
            {mounted &&
                createPortal(
                    <div id={PRINT_ROOT_ID} className="hidden">
                        <DocumentoControlHorario rows={rows} filtros={filtros} emitidoPor={emitidoPor} emitido={emitido} paraImprimir />
                    </div>,
                    document.body
                )}

            <Dialog
                open={open}
                onClose={onClose}
                size="full"
                icon={<div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-200 flex items-center justify-center"><FileText className="w-[18px] h-[18px]" /></div>}
                title="Informe de control horario"
                description="Elegí a quién incluir y el formato: PDF (A4 horizontal) o Excel (liquidación, detalle por día, novedades y proyectos en hojas separadas)."
                bodyClassName="bg-surface-sunken p-4 sm:p-6"
                footer={
                    <>
                        <select aria-label="A quién incluir" className="input h-9 w-auto max-w-[240px]" value={persona} onChange={e => setPersona(e.target.value)}>
                            <option value="">Todo el equipo</option>
                            {personas.map(p => <option key={p.operatorId} value={p.operatorId}>{p.nombre}</option>)}
                        </select>
                        <SegmentedControl<'pdf' | 'excel'>
                            label="Formato del informe"
                            className="mr-auto"
                            value={formato}
                            onChange={setFormato}
                            options={[
                                { value: 'pdf', label: 'PDF', icon: <FileText /> },
                                { value: 'excel', label: 'Excel', icon: <FileSpreadsheet /> },
                            ]}
                        />
                        <Button variant="secondary" onClick={onClose}>Cerrar</Button>
                        {formato === 'pdf' ? (
                            <Button icon={<Printer />} onClick={() => window.print()}>Imprimir o guardar PDF</Button>
                        ) : (
                            <Button icon={<FileSpreadsheet />} onClick={descargarExcel} isLoading={exportando}>Descargar Excel</Button>
                        )}
                    </>
                }
            >
                <div className="bg-card text-slate-800 dark:text-slate-100 p-6 sm:p-8 rounded-xl border border-border mx-auto max-w-[1200px] overflow-x-auto">
                    <DocumentoControlHorario rows={rows} filtros={filtros} emitidoPor={emitidoPor} emitido={emitido} />
                </div>
            </Dialog>
        </>
    );
}

// ── Documento ────────────────────────────────────────────────────────

const TABLE = 'w-full text-left text-[11px] border-collapse border border-slate-300 dark:border-slate-600';
const THEAD_ROW = 'bg-slate-100 dark:bg-slate-700/60 border-b border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200';
const TH = 'py-1 px-1.5 border-r border-slate-300 dark:border-slate-600 font-semibold align-bottom';
const TD = 'py-1 px-1.5 border-r border-slate-200 dark:border-slate-700 align-top';
const NUM = 'text-right tabular-nums whitespace-nowrap';
/** Primera columna de un grupo (registro, fichada, controlado, a pagar). */
const GRUPO = 'border-l-2 border-l-slate-500 dark:border-l-slate-400';
const MARCA = 'bg-warning-50 dark:bg-warning-900/20';
const PAGAR = 'bg-success-50 dark:bg-success-900/20';
const TOTAL_ROW = 'bg-slate-100 dark:bg-slate-700/60 border-t-2 border-slate-400 dark:border-slate-500 font-semibold';
const CUERPO = 'divide-y divide-slate-200 dark:divide-slate-700';

const h = (n: number | null | undefined) => (n ? formatHoras(n) : '—');
const n0 = (n: number) => n || '—';

interface Filtros {
    from: string;
    to: string;
    operador: string | null;
}

function DocumentoControlHorario({ rows, filtros, emitidoPor, emitido, paraImprimir = false }: {
    rows: ControlHorarioRow[];
    filtros: Filtros;
    emitidoPor?: string | null;
    emitido: Date;
    paraImprimir?: boolean;
}) {
    const total = calcularLiquidacion(rows);
    const grupos = agruparPorOperador(rows).filter(g => calcularLiquidacion(g.rows).dias > 0);
    const periodo = nombrePeriodo(filtros.from, filtros.to);

    return (
        <div className={paraImprimir ? 'text-slate-900 text-xs space-y-5' : 'text-xs space-y-5 min-w-[960px]'}>
            <header className="flex items-start justify-between gap-6 border-b-2 border-slate-800 dark:border-slate-400 pb-3">
                <div>
                    <p className="text-lg font-semibold text-slate-900 dark:text-slate-50">HDB Servicios Eléctricos</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">Sistema de Gestión Integral · Recursos Humanos</p>
                </div>
                <div className="text-right">
                    <p className="text-sm font-semibold uppercase text-slate-900 dark:text-slate-50">Informe de control horario</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                        {periodo ? `${periodo}: ` : 'Período: '}<strong>{formatDate(filtros.from)}</strong> al <strong>{formatDate(filtros.to)}</strong> · {filtros.operador || 'Todo el equipo'}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Emitido el {formatDate(emitido)} a las {emitido.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                        {emitidoPor ? ` por ${emitidoPor}` : ''}
                    </p>
                </div>
            </header>

            {total.sinControlar > 0 && (
                <p className={`border border-warning-400 px-3 py-2 font-semibold ${MARCA}`}>
                    Atención: {total.sinControlar === 1 ? 'hay 1 jornada sin controlar. En ese día valen' : `hay ${total.sinControlar} jornadas sin controlar. En esos días valen`} las horas del registro del operario (0 h si fichó pero no cargó el registro).
                </p>
            )}

            <section className="informe-seccion space-y-2">
                <Titulo>1. Horas a pagar</Titulo>
                <TablaLiquidacion grupos={grupos} from={filtros.from} to={filtros.to} />
            </section>

            <section className="informe-seccion space-y-2">
                <Titulo>2. Faltas, permisos, carpetas médicas y llegadas tarde</Titulo>
                <Novedades rows={rows} />
            </section>

            <section className="informe-seccion space-y-2">
                <Titulo>3. Horas por cliente y proyecto</Titulo>
                <TablaProyectos rows={rows} />
            </section>

            <section className="informe-seccion informe-salto space-y-3">
                <Titulo>4. Detalle por día: registro, fichada y controlado</Titulo>
                {grupos.map(g => <TablaDetalle key={g.operatorId} nombre={g.nombre} rows={g.rows} />)}
            </section>

            <section className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 border-t border-slate-300 dark:border-slate-600 pt-3">
                <p className="font-semibold text-slate-800 dark:text-slate-100">Criterios</p>
                <p>
                    Horas en decimales (8,50 = 8 h 30 min). Registro: lo que cargó el operario, sin devoluciones. Fichada: suma de las fichadas GPS cerradas del día.
                    Controlado: horario y horas extra que definió quien controló. A pagar: lo controlado o, si el día no se controló, lo registrado, más las horas pagables de la novedad.
                </p>
                <p>
                    Las horas extra no están incluidas en las normales. Las faltas y los permisos no suman horas; la carpeta médica, las vacaciones y la licencia paga se proponen por jornada de {JORNADA_HORAS} h.
                    Se marca una diferencia cuando el registro y la fichada difieren en {TOLERANCIA_MINUTOS} minutos o más, o cuando falta una de las dos.
                </p>
            </section>

            <section className="grid grid-cols-2 gap-16 pt-10 text-[11px] text-slate-600 dark:text-slate-300">
                <Firma label="Responsable del control" />
                <Firma label={filtros.operador || 'Supervisión / Recursos Humanos'} />
            </section>

            <footer className="pt-3 border-t border-slate-300 dark:border-slate-600 text-center text-[11px] text-slate-600 dark:text-slate-300">
                Documento emitido por el Sistema de Gestión Integral (SGI) — HDB Servicios Eléctricos
            </footer>
        </div>
    );
}

// ── 1. Horas a pagar ─────────────────────────────────────────────────

function TablaLiquidacion({ grupos, from, to }: { grupos: { operatorId: string; nombre: string; rows: ControlHorarioRow[] }[]; from: string; to: string }) {
    useFeriados();
    const hoy = hoyAR();
    const filas = grupos.map(g => ({ nombre: g.nombre, t: calcularLiquidacion(g.rows), sinDatos: diasHabilesSinDatos(g.rows, from, to, hoy).length }));
    const total = calcularLiquidacion(grupos.flatMap(g => g.rows));
    const celdas = (t: typeof total, sinDatos: number) => (
        <>
            <td className={`${TD} ${NUM} ${GRUPO}`}>{h(t.registroNormales)}</td>
            <td className={`${TD} ${NUM}`}>{h(t.registroExtra)}</td>
            <td className={`${TD} ${NUM} ${GRUPO}`}>{h(t.gps)}</td>
            <td className={`${TD} ${NUM} ${GRUPO} ${PAGAR}`}>{h(t.normales)}</td>
            <td className={`${TD} ${NUM} ${PAGAR}`}>{h(t.extra)}</td>
            <td className={`${TD} ${NUM} ${PAGAR}`}>{h(t.novedades.carpeta_medica.horas)}</td>
            <td className={`${TD} ${NUM} ${PAGAR}`}>{h(t.novedades.vacaciones.horas)}</td>
            <td className={`${TD} ${NUM} ${PAGAR}`}>{h(t.novedades.licencia_paga.horas)}</td>
            <td className={`${TD} ${NUM} ${PAGAR} font-semibold`}>{h(t.pagables)}</td>
            <td className={`${TD} ${NUM} ${GRUPO}`}>{n0(t.novedades.falta.dias)}</td>
            <td className={`${TD} ${NUM}`}>{n0(t.novedades.permiso.dias)}</td>
            <td className={`${TD} ${NUM}`}>{t.llegadasTarde ? `${t.llegadasTarde} (${t.minutosTarde} min)` : '—'}</td>
            <td className={`${TD} ${NUM} ${GRUPO} ${t.sinControlar ? `${MARCA} font-semibold` : ''}`}>{n0(t.sinControlar)}</td>
            <td className={`py-1 px-1.5 align-top ${NUM} ${sinDatos ? MARCA : ''}`}>{n0(sinDatos)}</td>
        </>
    );
    return (
        <table className={TABLE}>
            <thead>
                <tr className={THEAD_ROW}>
                    <th rowSpan={2} className={TH}>Persona</th>
                    <th colSpan={2} className={`${TH} ${GRUPO} text-center`}>REGISTRO</th>
                    <th rowSpan={2} className={`${TH} ${GRUPO} text-right`}>FICHADA GPS</th>
                    <th colSpan={6} className={`${TH} ${GRUPO} text-center`}>HORAS A PAGAR</th>
                    <th colSpan={3} className={`${TH} ${GRUPO} text-center`}>AUSENCIAS (días)</th>
                    <th colSpan={2} className={`${TH} ${GRUPO} text-center`}>DÍAS A REVISAR</th>
                </tr>
                <tr className={THEAD_ROW}>
                    <th className={`${TH} ${GRUPO} text-right`}>Normales</th>
                    <th className={`${TH} text-right`}>Extra</th>
                    <th className={`${TH} ${GRUPO} text-right`}>Normales</th>
                    <th className={`${TH} text-right`}>Extra</th>
                    <th className={`${TH} text-right`}>Carpeta méd.</th>
                    <th className={`${TH} text-right`}>Vacaciones</th>
                    <th className={`${TH} text-right`}>Licencia</th>
                    <th className={`${TH} text-right`}>TOTAL</th>
                    <th className={`${TH} ${GRUPO} text-right`}>Faltas</th>
                    <th className={`${TH} text-right`}>Permisos</th>
                    <th className={`${TH} text-right`}>Lleg. tarde</th>
                    <th className={`${TH} ${GRUPO} text-right`}>Sin controlar</th>
                    <th className="py-1 px-1.5 font-semibold align-bottom text-right">Sin datos</th>
                </tr>
            </thead>
            <tbody className={CUERPO}>
                {filas.map(f => <tr key={f.nombre}><td className={`${TD} font-medium`}>{f.nombre}</td>{celdas(f.t, f.sinDatos)}</tr>)}
            </tbody>
            {filas.length > 1 && (
                <tfoot>
                    <tr className={TOTAL_ROW}><td className={TD}>Total ({filas.length} personas)</td>{celdas(total, filas.reduce((a, f) => a + f.sinDatos, 0))}</tr>
                </tfoot>
            )}
        </table>
    );
}

// ── 2. Novedades ─────────────────────────────────────────────────────

function Novedades({ rows }: { rows: ControlHorarioRow[] }) {
    const items = listarNovedades(rows);
    if (items.length === 0) return <Vacio>Sin faltas, permisos, carpetas médicas ni llegadas tarde en el período.</Vacio>;
    const grupos: { titulo: string; items: ItemNovedad[]; pagable: boolean }[] = [
        ...NOVEDAD_TIPOS.map(t => ({ titulo: NOVEDAD_INFO[t].plural, items: items.filter(i => i.tipo === t), pagable: NOVEDAD_INFO[t].pagable })),
        { titulo: 'Llegadas tarde', items: items.filter(i => i.tipo === 'llegada_tarde'), pagable: false },
    ].filter(g => g.items.length > 0);
    return (
        <table className={TABLE}>
            <thead>
                <tr className={THEAD_ROW}>
                    <th className={TH}>Fecha</th>
                    <th className={TH}>Persona</th>
                    <th className={`${TH} text-right`}>Horas pagables</th>
                    <th className={TH}>Detalle</th>
                    <th className="py-1 px-1.5 font-semibold align-bottom">Control</th>
                </tr>
            </thead>
            <tbody className={CUERPO}>
                {grupos.map(g => (
                    <React.Fragment key={g.titulo}>
                        <tr className="bg-slate-50 dark:bg-slate-800/60 font-semibold">
                            <td colSpan={2} className={TD}>{g.titulo} ({g.items.length})</td>
                            <td className={`${TD} ${NUM}`}>{g.pagable ? formatHoras(g.items.reduce((a, i) => a + (i.horas ?? 0), 0)) : g.titulo === 'Llegadas tarde' ? '' : formatHoras(0)}</td>
                            <td colSpan={2} />
                        </tr>
                        {g.items.map(i => (
                            <tr key={i.row.key}>
                                <td className={`${TD} whitespace-nowrap`}>{diaSemana(i.row.fecha)} {formatDate(i.row.fecha)}</td>
                                <td className={TD}>{i.row.operatorName}</td>
                                <td className={`${TD} ${NUM}`}>{i.horas === null ? '—' : formatHoras(i.horas)}</td>
                                <td className={TD}>{i.detalle || i.origen}</td>
                                <td className={`py-1 px-1.5 align-top ${i.controlado ? '' : MARCA}`}>{i.controlado ? 'Controlado' : 'Sin controlar'}</td>
                            </tr>
                        ))}
                    </React.Fragment>
                ))}
            </tbody>
        </table>
    );
}

// ── 3. Proyectos y clientes ──────────────────────────────────────────

function TablaProyectos({ rows }: { rows: ControlHorarioRow[] }) {
    const items = horasPorProyecto(rows);
    if (items.length === 0) return <Vacio>Sin horas por proyecto en el período.</Vacio>;
    const celdas = (x: ReturnType<typeof sumarHorasProyecto>) => (
        <>
            <td className={`${TD} ${NUM} ${GRUPO}`}>{h(x.registroNormales)}</td>
            <td className={`${TD} ${NUM}`}>{h(x.registroExtra)}</td>
            <td className={`${TD} ${NUM} ${GRUPO}`}>{h(x.controladasNormales)}</td>
            <td className={`${TD} ${NUM}`}>{h(x.controladasExtra)}</td>
            <td className={`py-1 px-1.5 align-top ${NUM} font-semibold`}>{h(round2(x.controladasNormales + x.controladasExtra))}</td>
        </>
    );
    return (
        <table className={TABLE}>
            <thead>
                <tr className={THEAD_ROW}>
                    <th rowSpan={2} className={TH}>Cliente / proyecto</th>
                    <th colSpan={2} className={`${TH} ${GRUPO} text-center`}>REGISTRADAS</th>
                    <th colSpan={3} className={`${TH} ${GRUPO} text-center`}>CONTROLADAS</th>
                </tr>
                <tr className={THEAD_ROW}>
                    <th className={`${TH} ${GRUPO} text-right`}>Normales</th>
                    <th className={`${TH} text-right`}>Extra</th>
                    <th className={`${TH} ${GRUPO} text-right`}>Normales</th>
                    <th className={`${TH} text-right`}>Extra</th>
                    <th className="py-1 px-1.5 font-semibold text-right">Total</th>
                </tr>
            </thead>
            <tbody className={CUERPO}>
                {agruparPorCliente(items).map(c => (
                    <React.Fragment key={c.cliente}>
                        <tr className="bg-slate-50 dark:bg-slate-800/60 font-semibold"><td className={TD}>{c.cliente}</td>{celdas(c.total)}</tr>
                        {c.proyectos.map(p => <tr key={p.clave}><td className={`${TD} pl-5`}>{p.proyecto}{p.codigo ? ` (${p.codigo})` : ''}</td>{celdas(p)}</tr>)}
                    </React.Fragment>
                ))}
            </tbody>
            <tfoot><tr className={TOTAL_ROW}><td className={TD}>Total</td>{celdas(sumarHorasProyecto(items))}</tr></tfoot>
        </table>
    );
}

// ── 4. Detalle por día ───────────────────────────────────────────────

function Horario({ tramos }: { tramos: { ingreso: string | null; egreso: string | null }[] }) {
    return <>{tramos.map((t, i) => <span key={i} className="block whitespace-nowrap tabular-nums">{formatRango(t.ingreso, t.egreso, !t.egreso)}</span>)}</>;
}

function TablaDetalle({ nombre, rows }: { nombre: string; rows: ControlHorarioRow[] }) {
    const t = calcularLiquidacion(rows);
    const ctrl = calcularLiquidacion(rows.filter(r => controlDia(r).controlado));
    return (
        <table className={TABLE}>
            <thead>
                <tr className="bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-50">
                    <th colSpan={14} className="py-1.5 px-2 text-xs font-semibold">{nombre}</th>
                </tr>
                <tr className={THEAD_ROW}>
                    <th rowSpan={2} className={TH}>Fecha</th>
                    <th colSpan={3} className={`${TH} ${GRUPO} text-center`}>REGISTRO</th>
                    <th colSpan={3} className={`${TH} ${GRUPO} text-center`}>FICHADA GPS</th>
                    <th colSpan={3} className={`${TH} ${GRUPO} text-center`}>CONTROLADO</th>
                    <th colSpan={3} className={`${TH} ${GRUPO} text-center`}>A PAGAR</th>
                    <th rowSpan={2} className={`py-1 px-1.5 font-semibold align-bottom ${GRUPO}`}>Novedad y observaciones</th>
                </tr>
                <tr className={THEAD_ROW}>
                    <th className={`${TH} ${GRUPO}`}>Horario</th>
                    <th className={`${TH} text-right`}>Norm.</th>
                    <th className={`${TH} text-right`}>Extra</th>
                    <th className={`${TH} ${GRUPO}`}>Horario</th>
                    <th className={`${TH} text-right`}>Horas</th>
                    <th className={`${TH} text-right`}>Dif.</th>
                    <th className={`${TH} ${GRUPO}`}>Horario</th>
                    <th className={`${TH} text-right`}>Norm.</th>
                    <th className={`${TH} text-right`}>Extra</th>
                    <th className={`${TH} ${GRUPO} text-right`}>Norm.</th>
                    <th className={`${TH} text-right`}>Extra</th>
                    <th className={`${TH} text-right`}>Total</th>
                </tr>
            </thead>
            <tbody className={CUERPO}>
                {rows.filter(r => controlDia(r).conDatos).map(r => {
                    const c = controlDia(r);
                    const ev = evaluarFila(r);
                    const reg = registroTrabajo(r);
                    const notas = [
                        c.novedad ? `${NOVEDAD_INFO[c.novedad.tipo].label}${NOVEDAD_INFO[c.novedad.tipo].pagable ? ` (${formatHoras(c.novedad.horas)} h)` : ''}` : null,
                        r.llegadaTarde ? `Llegada tarde +${r.llegadaTarde.minutos} min` : null,
                        ev.conDiferencia ? ESTADO_LABEL[ev.estado] : null,
                        c.observacion,
                    ].filter(Boolean).join(' · ');
                    return (
                        <tr key={r.key}>
                            <td className={`${TD} whitespace-nowrap`}>{diaSemana(r.fecha)} {formatDate(r.fecha).slice(0, 5)}</td>
                            <td className={`${TD} ${GRUPO}`}>{reg ? <Horario tramos={reg.tramos} /> : r.registro?.novedades?.map(n => n.causa).join(', ') || '—'}</td>
                            <td className={`${TD} ${NUM}`}>{reg ? h(round2(reg.horas - reg.horasExtra)) : '—'}</td>
                            <td className={`${TD} ${NUM}`}>{h(reg?.horasExtra)}</td>
                            <td className={`${TD} ${GRUPO}`}>{r.gps ? <Horario tramos={r.gps.tramos} /> : '—'}</td>
                            <td className={`${TD} ${NUM}`}>{h(r.gps?.horas)}</td>
                            <td className={`${TD} ${NUM} ${ev.estado === 'diferencia' ? `${MARCA} font-semibold` : ''}`}>{ev.diferencia === null ? '—' : formatDiferencia(ev.diferencia)}</td>
                            {c.controlado ? (
                                <>
                                    <td className={`${TD} ${GRUPO}`}>{r.ajuste ? <Horario tramos={tramosAjuste(r.ajuste)} /> : 'No trabajó'}</td>
                                    <td className={`${TD} ${NUM}`}>{h(c.normales)}</td>
                                    <td className={`${TD} ${NUM}`}>{h(c.extra)}</td>
                                </>
                            ) : (
                                <td colSpan={3} className={`${TD} ${GRUPO} ${MARCA} text-center`}>Sin controlar</td>
                            )}
                            <td className={`${TD} ${NUM} ${GRUPO} ${PAGAR}`}>{h(c.normales)}</td>
                            <td className={`${TD} ${NUM} ${PAGAR}`}>{h(c.extra)}</td>
                            <td className={`${TD} ${NUM} ${PAGAR} font-semibold`}>{h(c.pagables)}</td>
                            <td className={`py-1 px-1.5 align-top ${GRUPO}`}>{notas}</td>
                        </tr>
                    );
                })}
            </tbody>
            <tfoot>
                <tr className={TOTAL_ROW}>
                    <td className={TD}>Total</td>
                    <td className={`${TD} ${GRUPO}`} />
                    <td className={`${TD} ${NUM}`}>{h(t.registroNormales)}</td>
                    <td className={`${TD} ${NUM}`}>{h(t.registroExtra)}</td>
                    <td className={`${TD} ${GRUPO}`} />
                    <td className={`${TD} ${NUM}`}>{h(t.gps)}</td>
                    <td className={`${TD} ${NUM}`}>{formatDiferencia(t.diferenciaNeta)}</td>
                    <td className={`${TD} ${GRUPO}`} />
                    <td className={`${TD} ${NUM}`}>{h(ctrl.normales)}</td>
                    <td className={`${TD} ${NUM}`}>{h(ctrl.extra)}</td>
                    <td className={`${TD} ${NUM} ${GRUPO}`}>{h(t.normales)}</td>
                    <td className={`${TD} ${NUM}`}>{h(t.extra)}</td>
                    <td className={`${TD} ${NUM}`}>{h(t.pagables)}</td>
                    <td className={`py-1 px-1.5 ${GRUPO}`}>{t.horasNovedades ? `Incluye ${formatHoras(t.horasNovedades)} h de novedades` : ''}</td>
                </tr>
            </tfoot>
        </table>
    );
}

function Titulo({ children }: { children: React.ReactNode }) {
    return <h3 className="text-xs font-semibold uppercase text-slate-900 dark:text-slate-50">{children}</h3>;
}

function Vacio({ children }: { children: React.ReactNode }) {
    return <p className="p-3 border border-slate-200 dark:border-slate-700 text-center text-slate-600 dark:text-slate-300">{children}</p>;
}

function Firma({ label }: { label: string }) {
    return (
        <div className="text-center">
            <div className="border-t border-slate-500 pt-1.5">{label}</div>
            <div className="mt-0.5">Firma y aclaración</div>
        </div>
    );
}
