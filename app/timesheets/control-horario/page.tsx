'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AsistenciaNav } from '@/components/asistencia/AsistenciaNav';
import { AlertTriangle, Check, ClipboardCheck, Clock, FilterX, Loader2, MapPin, PenLine, Plus, Printer, RefreshCw, ShieldAlert, ClipboardList, X } from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, LoadingState, Pagination, SegmentedControl, Stat, Textarea } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { safeApiRequest } from '@/lib/offline';
import { formatDate } from '@/lib/formatDate';
import { useViewState } from '@/lib/hooks/useViewState';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { cn } from '@/lib/cn';
import { useHistoryStore } from '@/lib/store/useHistoryStore';
import { useAccessStore } from '@/lib/store/useAccessStore';
import InformeControlHorario from '@/components/control-horario/InformeControlHorario';
import {
    bloques,
    calcularTotales,
    canUseControlHorario,
    ESTADO_LABEL,
    evaluarFila,
    formatDiferencia,
    formatHoras,
    formatRango,
    horasEntre,
    horasTramos,
    minutosEntre,
    tramosAjuste,
    validarTramos,
    TOLERANCIA_MINUTOS,
    type AjusteDia,
    type TramoDia,
    type TramoHorario,
    type LlegadaTardeDia,
    type ControlHorarioRow,
    type EstadoControl,
} from '@/lib/controlHorario';

const PAGE_SIZE = 50;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const ESTADO_TONE: Record<EstadoControl, 'neutral' | 'warning' | 'danger' | 'info'> = {
    ok: 'neutral',
    diferencia: 'warning',
    sin_gps: 'danger',
    sin_registro: 'warning',
    gps_abierta: 'info',
};

function hoyAR() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

function inicioDeMes() {
    return `${hoyAR().slice(0, 8)}01`;
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
function diaSemana(fecha: string) {
    const d = new Date(`${fecha}T12:00:00`);
    return isNaN(d.getTime()) ? '' : DIAS[d.getDay()];
}

export default function ControlHorarioPage() {
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [userLoaded, setUserLoaded] = useState(false);
    const [filters, setFilters] = useViewState('control-horario-filters', {
        from: inicioDeMes(),
        to: hoyAR(),
        operatorId: '',
        projectId: '',
        vista: 'todas' as 'todas' | 'diferencias' | 'tarde',
    });
    const [rows, setRows] = useState<ControlHorarioRow[]>([]);
    const [ajustesDisponibles, setAjustesDisponibles] = useState(true);
    const [tramosDisponibles, setTramosDisponibles] = useState(true);
    const [llegadasDisponibles, setLlegadasDisponibles] = useState(true);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [operators, setOperators] = useState<{ id: string; nombre: string }[]>([]);
    const [projects, setProjects] = useState<{ id: string; nombre: string; extra?: string | null }[]>([]);
    const [page, setPage] = useState(1);
    const [informeOpen, setInformeOpen] = useState(false);
    const [editing, setEditing] = useState<ControlHorarioRow | null>(null);
    const [marcandoTarde, setMarcandoTarde] = useState<ControlHorarioRow | null>(null);

    useEffect(() => {
        try {
            const stored = localStorage.getItem('currentUser');
            if (stored) setCurrentUser(JSON.parse(stored));
        } catch { /* sin sesión local */ }
        setUserLoaded(true);
    }, []);

    const permisosEspeciales = useAccessStore(s => s.permisos);
    const allowed = canUseControlHorario(currentUser?.role, permisosEspeciales);

    // Título de las migas de pan (el historial guarda el último segmento de la URL)
    const setTitle = useHistoryStore(s => s.setTitle);
    useEffect(() => {
        const t = setTimeout(() => setTitle('/timesheets/control-horario', 'Control horario'), 0);
        return () => clearTimeout(t);
    }, [setTitle]);

    useEffect(() => {
        if (!allowed) return;
        Promise.all([
            safeApiRequest('/api/operators').then(r => r.json()).catch(() => []),
            safeApiRequest('/api/projects').then(r => r.json()).catch(() => []),
        ]).then(([ops, projs]) => {
            setOperators(
                (Array.isArray(ops) ? ops : [])
                    .filter((o: any) => o?.id && o?.nombreCompleto && o.activo !== false)
                    .map((o: any) => ({ id: o.id, nombre: o.nombreCompleto }))
                    .sort((a: any, b: any) => a.nombre.localeCompare(b.nombre, 'es'))
            );
            setProjects(
                (Array.isArray(projs) ? projs : [])
                    .filter((p: any) => p?.id && p?.nombre)
                    .map((p: any) => ({ id: p.id, nombre: p.nombre, extra: p.codigoProyecto || p.cliente || null }))
            );
        });
    }, [allowed]);

    const load = useCallback(async () => {
        if (!filters.from || !filters.to) return;
        setLoading(true);
        setError(null);
        try {
            const params = new URLSearchParams({ from: filters.from, to: filters.to });
            if (filters.operatorId) params.set('operatorId', filters.operatorId);
            if (filters.projectId) params.set('projectId', filters.projectId);
            const res = await safeApiRequest(`/api/control-horario?${params.toString()}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data?.error || 'No se pudo cargar el control horario');
            setRows(Array.isArray(data?.rows) ? data.rows : []);
            setAjustesDisponibles(data?.ajustesDisponibles !== false);
            setTramosDisponibles(data?.tramosDisponibles !== false);
            setLlegadasDisponibles(data?.llegadasDisponibles !== false);
            setPage(1);
        } catch (err: any) {
            setError(err?.message || 'No se pudo cargar el control horario');
        } finally {
            setLoading(false);
        }
    }, [filters.from, filters.to, filters.operatorId, filters.projectId]);

    useEffect(() => {
        if (allowed) load();
    }, [allowed, load]);

    const visibles = useMemo(() => {
        if (filters.vista === 'diferencias') return rows.filter(r => evaluarFila(r).conDiferencia);
        if (filters.vista === 'tarde') return rows.filter(r => r.llegadaTarde || evaluarFila(r).llegadaTardePosible);
        return rows;
    }, [rows, filters.vista]);
    const totales = useMemo(() => calcularTotales(rows), [rows]);
    const pageRows = visibles.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const hayFiltros = !!(filters.operatorId || filters.projectId || filters.vista !== 'todas');

    const limpiarFiltros = () => {
        setFilters({ operatorId: '', projectId: '', vista: 'todas' });
        setPage(1);
    };

    const actualizarAjuste = (key: string, ajuste: AjusteDia | null) => {
        setRows(prev => prev.map(r => (r.key === key ? { ...r, ajuste } : r)));
    };

    const actualizarLlegadaTarde = (key: string, llegadaTarde: LlegadaTardeDia | null) => {
        setRows(prev => prev.map(r => (r.key === key ? { ...r, llegadaTarde } : r)));
    };

    const registerCommand = useCommandStore(s => s.registerCommand);
    const unregisterCommand = useCommandStore(s => s.unregisterCommand);
    const latest = useRef({ abrirInforme: () => setInformeOpen(true) });
    useEffect(() => {
        if (!allowed) return;
        registerCommand({
            id: 'control-horario-informe',
            label: 'Informe de control horario (PDF o Excel)',
            category: 'Contextual',
            action: () => latest.current.abrirInforme(),
        });
        return () => unregisterCommand('control-horario-informe');
    }, [allowed, registerCommand, unregisterCommand]);

    if (!userLoaded) return <LoadingState label="Cargando…" />;

    if (!allowed) {
        return (
            <div className="w-full">
                <ModuleHeader title="Control horario" icon={<ClipboardCheck />} />
                <div className="surface">
                    <EmptyState
                        icon={<ShieldAlert />}
                        title="No tenés permisos para ver el control horario"
                        description="Esta vista es solo para supervisores y administradores."
                    />
                </div>
            </div>
        );
    }

    const operadorNombre = operators.find(o => o.id === filters.operatorId)?.nombre || null;
    const proyectoNombre = projects.find(p => p.id === filters.projectId)?.nombre || null;

    return (
        <div className="w-full space-y-5">
            <AsistenciaNav />
            <ModuleHeader
                title="Control horario"
                description="Cruce del registro de tiempos con la fichada GPS y ajuste manual por jornada"
                icon={<ClipboardCheck />}
                actions={[
                    { id: 'actualizar', label: 'Actualizar', icon: <RefreshCw />, onClick: load, variant: 'outline', hideLabelOnMobile: true },
                    { id: 'informe', label: 'Informe PDF / Excel', icon: <Printer />, onClick: () => setInformeOpen(true), variant: 'primary', disabled: loading || rows.length === 0 },
                ]}
            />

            {/* Filtros */}
            <div className="surface p-4">
                <div className="grid grid-cols-2 lg:grid-cols-[160px_160px_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
                    <Field label="Desde" htmlFor="ch-desde">
                        <input
                            id="ch-desde"
                            type="date"
                            className="input"
                            value={filters.from}
                            max={filters.to || undefined}
                            onChange={e => setFilters({ from: e.target.value })}
                        />
                    </Field>
                    <Field label="Hasta" htmlFor="ch-hasta">
                        <input
                            id="ch-hasta"
                            type="date"
                            className="input"
                            value={filters.to}
                            min={filters.from || undefined}
                            onChange={e => setFilters({ to: e.target.value })}
                        />
                    </Field>
                    <Field label="Operador" className="col-span-2 lg:col-span-1">
                        <SearchableSelect
                            options={operators}
                            value={filters.operatorId}
                            onChange={v => setFilters({ operatorId: v })}
                            placeholder="Todos los operadores"
                            searchPlaceholder="Buscar operador…"
                            allowClear
                        />
                    </Field>
                    <Field label="Proyecto" className="col-span-2 lg:col-span-1">
                        <SearchableSelect
                            options={projects}
                            value={filters.projectId}
                            onChange={v => setFilters({ projectId: v })}
                            placeholder="Todos los proyectos"
                            searchPlaceholder="Buscar proyecto…"
                            allowClear
                        />
                    </Field>
                    <div className="col-span-2 lg:col-span-1 flex items-center gap-2">
                        <SegmentedControl
                            label="Jornadas a mostrar"
                            value={filters.vista}
                            onChange={v => { setFilters({ vista: v }); setPage(1); }}
                            options={[
                                { value: 'todas', label: 'Todas' },
                                { value: 'diferencias', label: `Con diferencias (${totales.filasConDiferencia})` },
                                { value: 'tarde', label: `Llegadas tarde (${totales.llegadasTarde + totales.llegadasTardeSinRevisar})` },
                            ]}
                        />
                        {hayFiltros && (
                            <Button variant="ghost" size="sm" icon={<FilterX />} onClick={limpiarFiltros}>
                                Limpiar
                            </Button>
                        )}
                    </div>
                </div>
                {filters.projectId && (
                    <p className="text-caption text-slate-500 dark:text-slate-400 mt-3">
                        Se muestran las jornadas completas de quienes trabajaron en el proyecto: el control horario es por operador y día.
                    </p>
                )}
            </div>

            {!ajustesDisponibles && (
                <div className="surface p-4 flex items-start gap-3 border-warning-300 dark:border-warning-800 bg-warning-50 dark:bg-warning-950/40" role="status">
                    <AlertTriangle className="w-4 h-4 mt-0.5 text-warning-700 dark:text-warning-300 shrink-0" />
                    <p className="text-[13px] text-warning-800 dark:text-warning-200">
                        Los ajustes manuales todavía no están habilitados: falta crear la tabla de ajustes en la base de datos. El cruce se puede consultar e imprimir igual.
                    </p>
                </div>
            )}

            {!llegadasDisponibles && (
                <div className="surface p-4 flex items-start gap-3 border-warning-300 dark:border-warning-800 bg-warning-50 dark:bg-warning-950/40" role="status">
                    <AlertTriangle className="w-4 h-4 mt-0.5 text-warning-700 dark:text-warning-300 shrink-0" />
                    <p className="text-[13px] text-warning-800 dark:text-warning-200">
                        Las llegadas tarde todavía no se pueden marcar: falta crear la tabla de llegadas tarde en la base de datos.
                    </p>
                </div>
            )}

            {/* Indicadores */}
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                <Stat label="Horas registro" value={formatHoras(totales.horasRegistro)} hint={`${formatHoras(totales.horasExtra)} extra · ${totales.dias} jornadas`} />
                <Stat label="Horas fichada GPS" value={formatHoras(totales.horasGps)} hint={totales.gpsAbiertas ? `${totales.gpsAbiertas} sin cierre` : 'Fichadas cerradas'} />
                <Stat
                    label="Diferencia neta"
                    value={formatDiferencia(totales.diferenciaNeta)}
                    hint="GPS − registro"
                    tone={Math.abs(totales.diferenciaNeta) > 0.25 ? 'warning' : 'neutral'}
                />
                <Stat
                    label="Jornadas con diferencia"
                    value={totales.filasConDiferencia}
                    hint={`${totales.sinGps} sin fichada · ${totales.sinRegistro} sin registro`}
                    tone={totales.filasConDiferencia > 0 ? 'warning' : 'success'}
                />
                <Stat
                    label="Llegadas tarde"
                    value={totales.llegadasTarde}
                    hint={totales.llegadasTardeSinRevisar ? `${totales.llegadasTardeSinRevisar} por revisar` : 'Ninguna por revisar'}
                    tone={totales.llegadasTardeSinRevisar > 0 ? 'warning' : 'neutral'}
                />
                <Stat label="Horas finales" value={formatHoras(totales.horasFinales)} hint={`${totales.ajustes} ${totales.ajustes === 1 ? 'ajuste' : 'ajustes'} cargados`} />
            </div>

            {/* Tabla */}
            <div className="surface overflow-hidden">
                {loading ? (
                    <LoadingState label="Cargando control horario…" />
                ) : error ? (
                    <ErrorState description={error} onRetry={load} />
                ) : visibles.length === 0 ? (
                    <EmptyState
                        icon={<ClipboardCheck />}
                        title={rows.length === 0 ? 'No hay jornadas en el período' : filters.vista === 'tarde' ? 'No hay llegadas tarde' : 'No hay jornadas con diferencias'}
                        description={
                            rows.length === 0
                                ? 'No hay registros de tiempo ni fichadas GPS con estos filtros.'
                                : filters.vista === 'tarde'
                                    ? `Ninguna fichada GPS entra ${TOLERANCIA_MINUTOS} minutos o más después del ingreso registrado.`
                                    : `Todas las jornadas del período difieren menos de ${TOLERANCIA_MINUTOS} minutos.`
                        }
                        action={hayFiltros ? <Button variant="secondary" icon={<FilterX />} onClick={limpiarFiltros}>Limpiar filtros</Button> : undefined}
                    />
                ) : (
                    <>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="border-b border-border">
                                        <th className="px-4 py-2">Operador</th>
                                        <th className="px-3 py-2">Fecha</th>
                                        <th className="px-3 py-2">Horario (registro)</th>
                                        <th className="px-3 py-2 text-right">Horas (registro)</th>
                                        <th className="px-3 py-2">Fichada GPS</th>
                                        <th className="px-3 py-2 text-right">Horas GPS</th>
                                        <th className="px-3 py-2 text-right">Dif.</th>
                                        <th className="px-3 pr-4 py-2">Ingreso / egreso (ajuste)</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {pageRows.map(row => (
                                        <FilaControl
                                            key={row.key}
                                            row={row}
                                            ajustesDisponibles={ajustesDisponibles}
                                            tramosDisponibles={tramosDisponibles}
                                            llegadasDisponibles={llegadasDisponibles}
                                            onSaved={a => actualizarAjuste(row.key, a)}
                                            onEdit={() => setEditing(row)}
                                            onLlegadaTarde={() => setMarcandoTarde(row)}
                                        />
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <Pagination page={page} pageSize={PAGE_SIZE} total={visibles.length} onPageChange={setPage} />
                    </>
                )}
            </div>

            <p className="text-caption text-slate-500 dark:text-slate-400">
                Se marcan para revisión las jornadas cuyas horas GPS y de registro difieren en 15 minutos o más, o cuyo ingreso o egreso difiere en 15 minutos o más.
                En las jornadas cortadas cada registro y cada fichada se ven por separado y, si los dos tienen los mismos tramos, también se compara el horario del corte.
                Desde la columna de ajuste se puede marcar cualquier jornada como llegada tarde (cuenta en el informe de desempeño); se sugiere cuando la fichada GPS entra 15 minutos o más después del ingreso registrado.
                El ajuste se guarda al salir del campo; en una jornada cortada lleva un ingreso y un egreso por tramo, para no contar el corte. Las horas finales son las del ajuste o, si no hay, las del registro.
            </p>

            <AjusteDialog
                row={editing}
                tramosDisponibles={tramosDisponibles}
                llegadasDisponibles={llegadasDisponibles}
                onClose={() => setEditing(null)}
                onSaved={(key, a) => { actualizarAjuste(key, a); setEditing(null); }}
                onLlegadaTarde={r => { setEditing(null); setMarcandoTarde(r); }}
            />

            <LlegadaTardeDialog
                row={marcandoTarde}
                onClose={() => setMarcandoTarde(null)}
                onSaved={(key, l) => { actualizarLlegadaTarde(key, l); setMarcandoTarde(null); }}
            />

            <InformeControlHorario
                open={informeOpen}
                onClose={() => setInformeOpen(false)}
                rows={rows}
                filtros={{ from: filters.from, to: filters.to, operador: operadorNombre, proyecto: proyectoNombre }}
                emitidoPor={currentUser?.nombreCompleto}
            />
        </div>
    );
}

// ── Persistencia del ajuste ──────────────────────────────────────────

async function guardarAjuste(row: ControlHorarioRow, tramos: TramoHorario[], observacion: string | null): Promise<AjusteDia> {
    const res = await safeApiRequest('/api/control-horario', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            operatorId: row.operatorId,
            fecha: row.fecha,
            horaIngreso: tramos[0]?.ingreso,
            horaEgreso: tramos[tramos.length - 1]?.egreso,
            tramos,
            observacion,
        }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'No se pudo guardar el ajuste');
    if (res.headers.get('X-Offline-Response')) throw new Error('Sin conexión: el ajuste no se guardó.');
    return data;
}

async function quitarAjuste(row: ControlHorarioRow): Promise<void> {
    const params = new URLSearchParams({ operatorId: row.operatorId, fecha: row.fecha });
    const res = await safeApiRequest(`/api/control-horario?${params.toString()}`, { method: 'DELETE' });
    if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'No se pudo quitar el ajuste');
    }
}

const TRAMO_VACIO: TramoHorario = { ingreso: '', egreso: '' };

/** Bloques cerrados de una lista de registros o fichadas (une los contiguos). */
function bloquesCerrados(tramos: TramoDia[] | undefined): TramoHorario[] {
    return bloques(tramos ?? []).filter((b): b is TramoHorario => !!b.egreso);
}

/** Bloques reales de la jornada según el registro (o la fichada, si no hay registro). */
function bloquesBase(row: ControlHorarioRow): TramoHorario[] {
    return bloquesCerrados(row.registro?.tramos.length ? row.registro.tramos : row.gps?.tramos);
}

/** Tramos con los que arranca la celda de ajuste: los del ajuste o vacíos, tantos como bloques tenga la jornada. */
function tramosIniciales(row: ControlHorarioRow, tramosDisponibles: boolean): TramoHorario[] {
    if (row.ajuste) return tramosAjuste(row.ajuste);
    const n = tramosDisponibles ? Math.max(1, bloquesBase(row).length) : 1;
    return Array.from({ length: n }, () => ({ ...TRAMO_VACIO }));
}

/** Sin la columna de tramos el ajuste es uno solo: del primer ingreso al último egreso. */
function unirSiHaceFalta(tramos: TramoHorario[], tramosDisponibles: boolean): TramoHorario[] {
    if (tramosDisponibles || tramos.length <= 1) return tramos.map(t => ({ ...t }));
    return [{ ingreso: tramos[0].ingreso, egreso: tramos[tramos.length - 1].egreso }];
}

const tramoCompleto = (t: TramoHorario) => HORA.test(t.ingreso) && HORA.test(t.egreso);
const mismosTramos = (a: TramoHorario[], b: TramoHorario[]) =>
    a.length === b.length && a.every((t, i) => t.ingreso === b[i].ingreso && t.egreso === b[i].egreso);

// ── Fila ─────────────────────────────────────────────────────────────

const MARCA_HORA = 'font-semibold text-warning-800 dark:text-warning-200';

/** Un registro o una fichada del día, en su propio renglón. */
function LineaTramo({
    tramo,
    marcaIngreso = false,
    marcaEgreso = false,
    mostrarHoras,
}: {
    tramo: TramoDia;
    marcaIngreso?: boolean;
    marcaEgreso?: boolean;
    mostrarHoras: boolean;
}) {
    return (
        <span className="block" title={tramo.proyecto || undefined}>
            <span className={cn(marcaIngreso && MARCA_HORA)}>{tramo.ingreso || '—'}</span>
            {' – '}
            <span className={cn(marcaEgreso && MARCA_HORA, !tramo.egreso && 'text-info-700 dark:text-info-300')}>{tramo.egreso || 'sin cierre'}</span>
            {mostrarHoras && tramo.egreso && <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> · {formatHoras(tramo.horas)} h</span>}
            {tramo.extra && <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> · extra</span>}
        </span>
    );
}

function FilaControl({
    row,
    ajustesDisponibles,
    tramosDisponibles,
    llegadasDisponibles,
    onSaved,
    onEdit,
    onLlegadaTarde,
}: {
    row: ControlHorarioRow;
    ajustesDisponibles: boolean;
    tramosDisponibles: boolean;
    llegadasDisponibles: boolean;
    onSaved: (a: AjusteDia | null) => void;
    onEdit: () => void;
    onLlegadaTarde: () => void;
}) {
    const ev = evaluarFila(row);
    const { registro, gps, ajuste } = row;
    const claveInicial = JSON.stringify(tramosIniciales(row, tramosDisponibles));
    const [tramos, setTramos] = useState<TramoHorario[]>(() => JSON.parse(claveInicial));
    const [estado, setEstado] = useState<'idle' | 'saving' | 'saved'>('idle');

    useEffect(() => {
        setTramos(JSON.parse(claveInicial));
    }, [claveInicial]);

    const persistir = async () => {
        if (estado === 'saving') return;
        const vacios = tramos.every(t => !t.ingreso && !t.egreso);
        try {
            if (vacios) {
                if (!ajuste) return;
                setEstado('saving');
                await quitarAjuste(row);
                onSaved(null);
                showToast('Ajuste quitado', 'success');
            } else {
                if (ajuste && mismosTramos(tramos, tramosAjuste(ajuste))) return;
                if (!tramos.every(tramoCompleto)) return; // espera a que estén todos
                const error = validarTramos(tramos);
                if (error) {
                    showToast(error, 'error');
                    return;
                }
                setEstado('saving');
                const nuevo = await guardarAjuste(row, tramos, ajuste?.observacion ?? null);
                onSaved(nuevo);
            }
            setEstado('saved');
            setTimeout(() => setEstado(s => (s === 'saved' ? 'idle' : s)), 2000);
        } catch (err: any) {
            setEstado('idle');
            showToast(err?.message || 'No se pudo guardar el ajuste', 'error');
        }
    };

    // Guardar cuando el foco sale de la celda (no al pasar de ingreso a egreso ni entre tramos)
    const onBlurCelda = (e: React.FocusEvent<HTMLDivElement>) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        persistir();
    };

    const setTramo = (i: number, campo: keyof TramoHorario, valor: string) =>
        setTramos(prev => prev.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));

    const marca = ev.conDiferencia && ev.estado !== 'gps_abierta';
    const borradorValido = tramos.every(tramoCompleto) && !validarTramos(tramos);
    const horasAjusteBorrador = borradorValido ? horasTramos(tramos) : null;
    const ajusteDifiere = horasAjusteBorrador !== null && registro && Math.abs(horasAjusteBorrador - registro.horas) > 0.25;
    const deshabilitado = !ajustesDisponibles || estado === 'saving';
    const variosRegistros = (registro?.tramos.length ?? 0) > 1;
    const variasFichadas = (gps?.tramos.length ?? 0) > 1;
    const etiquetaDia = `${row.operatorName} el ${formatDate(row.fecha)}`;

    return (
        <tr className={cn(marca && 'bg-warning-50/70 dark:bg-warning-950/20')}>
            <td className="px-4 py-2 align-top">
                <div className="flex items-start gap-2">
                    <span
                        className={cn('mt-1.5 w-1.5 h-1.5 rounded-full shrink-0', marca ? 'bg-warning-500' : 'bg-transparent')}
                        aria-hidden="true"
                    />
                    <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.operatorName}</p>
                        {row.proyectos.length > 0 && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[220px]" title={row.proyectos.join(', ')}>
                                {row.proyectos.join(', ')}
                            </p>
                        )}
                    </div>
                </div>
            </td>
            <td className="px-3 py-2 align-top whitespace-nowrap tabular-nums">
                {formatDate(row.fecha)}
                <span className="block text-xs text-slate-500 dark:text-slate-400">{diaSemana(row.fecha)}</span>
            </td>
            <td className="px-3 py-2 align-top whitespace-nowrap tabular-nums">
                {registro ? (
                    <>
                        {variosRegistros ? (
                            registro.tramos.map((t, i) => <LineaTramo key={i} tramo={t} mostrarHoras />)
                        ) : (
                            <span>{formatRango(registro.ingreso, registro.egreso)}</span>
                        )}
                        {registro.causas.length > 0 && (
                            <span className="block text-xs text-slate-500 dark:text-slate-400">{registro.causas.join(', ')}</span>
                        )}
                        {variosRegistros && (
                            <span className="block text-xs text-slate-500 dark:text-slate-400">
                                {ev.jornadaCortada ? 'Jornada cortada · ' : ''}{registro.registros} registros
                            </span>
                        )}
                    </>
                ) : (
                    <span className="text-slate-400">—</span>
                )}
            </td>
            <td className="px-3 py-2 align-top text-right tabular-nums">
                {registro ? (
                    <>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{formatHoras(registro.horas)}</span>
                        {registro.horasExtra > 0 && (
                            <span className="block text-xs text-slate-500 dark:text-slate-400">{formatHoras(registro.horasExtra)} extra</span>
                        )}
                    </>
                ) : (
                    <span className="text-slate-400">—</span>
                )}
            </td>
            <td className="px-3 py-2 align-top whitespace-nowrap tabular-nums">
                {gps ? (
                    <>
                        {variasFichadas ? (
                            gps.tramos.map((t, i) => (
                                <LineaTramo
                                    key={i}
                                    tramo={t}
                                    mostrarHoras
                                    marcaIngreso={!!t.ingreso && ev.gpsMarcado.ingresos.includes(t.ingreso)}
                                    marcaEgreso={!!t.egreso && ev.gpsMarcado.egresos.includes(t.egreso)}
                                />
                            ))
                        ) : (
                            <>
                                <span className={cn(ev.ingresoDifiere && MARCA_HORA)}>{gps.ingreso || '—'}</span>
                                {' – '}
                                <span className={cn(ev.egresoDifiere && MARCA_HORA, gps.abierta && !gps.egreso && 'text-info-700 dark:text-info-300')}>
                                    {gps.abierta && !gps.egreso ? 'sin cierre' : gps.egreso || '—'}
                                </span>
                            </>
                        )}
                        {variasFichadas && (
                            <span className="block text-xs text-slate-500 dark:text-slate-400">
                                {gps.fichadas} fichadas{gps.abierta ? ' · una sin cierre' : ''}
                            </span>
                        )}
                    </>
                ) : (
                    <span className="text-slate-400">—</span>
                )}
            </td>
            <td className="px-3 py-2 align-top text-right tabular-nums">
                {gps ? <span className="font-semibold text-slate-900 dark:text-slate-100">{formatHoras(gps.horas)}</span> : <span className="text-slate-400">—</span>}
            </td>
            <td className="px-3 py-2 align-top text-right whitespace-nowrap">
                {ev.diferencia !== null && (
                    <span className={cn('block tabular-nums font-semibold', ev.estado === 'diferencia' ? 'text-warning-800 dark:text-warning-200' : 'text-slate-500 dark:text-slate-400')}>
                        {formatDiferencia(ev.diferencia)}
                    </span>
                )}
                {ev.corteDifiere && <Badge tone="warning" className="mt-1">Corte difiere</Badge>}
                {ev.estado !== 'ok' && ev.estado !== 'diferencia' && (
                    <Badge tone={ESTADO_TONE[ev.estado]} className={ev.diferencia !== null ? 'mt-1' : undefined}>{ESTADO_LABEL[ev.estado]}</Badge>
                )}
            </td>
            <td className="px-3 pr-4 py-1.5 align-top">
                <div className="flex items-start gap-1.5">
                    <div className="space-y-1" onBlur={onBlurCelda}>
                        {tramos.map((t, i) => (
                            <div key={i} className="flex items-center gap-1.5">
                                <input
                                    type="time"
                                    aria-label={`Ingreso ajustado${tramos.length > 1 ? ` del tramo ${i + 1}` : ''} de ${etiquetaDia}`}
                                    className="input h-8 w-[104px] px-2 tabular-nums"
                                    value={t.ingreso}
                                    disabled={deshabilitado}
                                    onChange={e => setTramo(i, 'ingreso', e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') persistir(); }}
                                />
                                <input
                                    type="time"
                                    aria-label={`Egreso ajustado${tramos.length > 1 ? ` del tramo ${i + 1}` : ''} de ${etiquetaDia}`}
                                    className="input h-8 w-[104px] px-2 tabular-nums"
                                    value={t.egreso}
                                    disabled={deshabilitado}
                                    onChange={e => setTramo(i, 'egreso', e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') persistir(); }}
                                />
                            </div>
                        ))}
                    </div>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Más opciones del ajuste"
                        title={ajuste?.observacion ? `Observación: ${ajuste.observacion}` : 'Tramos, copiar horario, observación o quitar'}
                        disabled={deshabilitado}
                        onClick={onEdit}
                    >
                        <PenLine className={cn(ajuste?.observacion && 'text-brand-600 dark:text-brand-300')} />
                    </Button>
                    {llegadasDisponibles && (
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={row.llegadaTarde ? 'Ver o quitar la llegada tarde' : 'Marcar llegada tarde'}
                            title={
                                row.llegadaTarde
                                    ? `Llegada tarde: +${row.llegadaTarde.minutos} min`
                                    : ev.llegadaTardePosible
                                        ? `La fichada GPS entró ${ev.minutosTarde} min después del ingreso registrado: marcar llegada tarde`
                                        : 'Marcar llegada tarde'
                            }
                            onClick={onLlegadaTarde}
                        >
                            <Clock
                                className={cn(
                                    row.llegadaTarde ? 'text-danger-600 dark:text-danger-400' : ev.llegadaTardePosible && 'text-warning-600 dark:text-warning-400'
                                )}
                            />
                        </Button>
                    )}
                    <span className="w-4 h-4 mt-2 shrink-0 text-slate-400" aria-live="polite">
                        {estado === 'saving' && <Loader2 className="w-4 h-4 animate-spin" aria-label="Guardando" />}
                        {estado === 'saved' && <Check className="w-4 h-4 text-success-600 dark:text-success-400" aria-label="Guardado" />}
                    </span>
                </div>
                {(horasAjusteBorrador !== null || ajuste?.ajustadoPorNombre) && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 whitespace-nowrap">
                        {horasAjusteBorrador !== null && (
                            <>
                                <span className={cn('font-semibold tabular-nums', ajusteDifiere ? 'text-warning-800 dark:text-warning-200' : 'text-slate-700 dark:text-slate-200')}>
                                    {formatHoras(horasAjusteBorrador)} h
                                </span>
                                {registro && <span className="tabular-nums"> · {formatDiferencia(horasAjusteBorrador - registro.horas)} vs. registro</span>}
                            </>
                        )}
                        {ajuste?.ajustadoPorNombre && <span> · {ajuste.ajustadoPorNombre}</span>}
                    </p>
                )}
                {row.llegadaTarde ? (
                    <button
                        type="button"
                        className="block mt-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
                        title={[
                            `Ingreso registrado ${row.llegadaTarde.horaEsperada}, llegó ${row.llegadaTarde.horaLlegada}`,
                            row.llegadaTarde.marcadoPorNombre ? `Marcó ${row.llegadaTarde.marcadoPorNombre}` : '',
                            row.llegadaTarde.observacion || '',
                        ].filter(Boolean).join(' · ')}
                        disabled={!llegadasDisponibles}
                        onClick={onLlegadaTarde}
                    >
                        <Badge tone="danger" dot>Llegada tarde · +{row.llegadaTarde.minutos} min</Badge>
                    </button>
                ) : ev.llegadaTardePosible && llegadasDisponibles ? (
                    <button
                        type="button"
                        className="block mt-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title="La fichada GPS entró después del ingreso registrado. Tocá para marcar la llegada tarde."
                        onClick={onLlegadaTarde}
                    >
                        <Badge tone="warning">¿Llegada tarde? +{ev.minutosTarde} min</Badge>
                    </button>
                ) : null}
            </td>
        </tr>
    );
}

// ── Diálogo de ajuste ────────────────────────────────────────────────

function AjusteDialog({
    row,
    tramosDisponibles,
    llegadasDisponibles,
    onClose,
    onSaved,
    onLlegadaTarde,
}: {
    row: ControlHorarioRow | null;
    tramosDisponibles: boolean;
    llegadasDisponibles: boolean;
    onClose: () => void;
    onSaved: (key: string, a: AjusteDia | null) => void;
    onLlegadaTarde: (row: ControlHorarioRow) => void;
}) {
    const [tramos, setTramos] = useState<TramoHorario[]>([{ ...TRAMO_VACIO }]);
    const [observacion, setObservacion] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!row) return;
        const base = row.ajuste ? tramosAjuste(row.ajuste) : bloquesBase(row);
        setTramos(base.length ? unirSiHaceFalta(base, tramosDisponibles) : [{ ...TRAMO_VACIO }]);
        setObservacion(row.ajuste?.observacion || '');
    }, [row, tramosDisponibles]);

    if (!row) return null;

    const error = tramos.every(tramoCompleto) ? validarTramos(tramos) : 'Completá ingreso y egreso';
    const valido = !error;
    const horas = valido ? horasTramos(tramos) : null;
    const bloquesRegistro = bloquesCerrados(row.registro?.tramos);
    const bloquesGps = row.gps?.abierta ? [] : bloquesCerrados(row.gps?.tramos);
    const usar = (b: TramoHorario[]) => setTramos(unirSiHaceFalta(b, tramosDisponibles));
    const ev = evaluarFila(row);

    const setTramo = (i: number, campo: keyof TramoHorario, valor: string) =>
        setTramos(prev => prev.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));

    const guardar = async () => {
        if (!valido) return;
        setSaving(true);
        try {
            const a = await guardarAjuste(row, tramos, observacion.trim() || null);
            onSaved(row.key, a);
            showToast('Ajuste guardado', 'success');
        } catch (err: any) {
            showToast(err?.message || 'No se pudo guardar el ajuste', 'error');
        } finally {
            setSaving(false);
        }
    };

    const quitar = async () => {
        setSaving(true);
        try {
            await quitarAjuste(row);
            onSaved(row.key, null);
            showToast('Ajuste quitado', 'success');
        } catch (err: any) {
            showToast(err?.message || 'No se pudo quitar el ajuste', 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog
            open={!!row}
            onClose={onClose}
            dismissible={!saving}
            size="md"
            title="Ajuste de jornada"
            description={`${row.operatorName} · ${formatDate(row.fecha)}`}
            footer={
                <>
                    {row.ajuste && (
                        <Button variant="danger-ghost" onClick={quitar} disabled={saving} className="sm:mr-auto">
                            Quitar ajuste
                        </Button>
                    )}
                    <Button variant="secondary" onClick={onClose} disabled={saving}>Cancelar</Button>
                    <Button onClick={guardar} isLoading={saving} disabled={!valido}>Guardar ajuste</Button>
                </>
            }
        >
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-[13px]">
                    <div className="rounded-xl border border-border p-3">
                        <p className="text-caption text-slate-500 dark:text-slate-400">Registro</p>
                        {row.registro ? (
                            <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {row.registro.tramos.map((t, i) => <LineaTramo key={i} tramo={t} mostrarHoras={row.registro!.tramos.length > 1} />)}
                                <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{formatHoras(row.registro.horas)} h en total</span>
                            </div>
                        ) : (
                            <p className="font-semibold text-slate-900 dark:text-slate-100">Sin registro</p>
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            icon={<ClipboardList />}
                            className="mt-1 -ml-2"
                            disabled={bloquesRegistro.length === 0}
                            onClick={() => usar(bloquesRegistro)}
                        >
                            Usar este horario
                        </Button>
                    </div>
                    <div className="rounded-xl border border-border p-3">
                        <p className="text-caption text-slate-500 dark:text-slate-400">Fichada GPS</p>
                        {row.gps ? (
                            <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {row.gps.tramos.map((t, i) => <LineaTramo key={i} tramo={t} mostrarHoras={row.gps!.tramos.length > 1} />)}
                                <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{formatHoras(row.gps.horas)} h en total</span>
                            </div>
                        ) : (
                            <p className="font-semibold text-slate-900 dark:text-slate-100">Sin fichada</p>
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            icon={<MapPin />}
                            className="mt-1 -ml-2"
                            disabled={bloquesGps.length === 0}
                            onClick={() => usar(bloquesGps)}
                        >
                            Usar este horario
                        </Button>
                    </div>
                </div>

                <div className="space-y-2">
                    {tramos.map((t, i) => (
                        <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-3 items-start">
                            <Field label={tramos.length > 1 ? `Ingreso tramo ${i + 1}` : 'Ingreso'} htmlFor={`ajuste-ingreso-${i}`} required>
                                <input
                                    id={`ajuste-ingreso-${i}`}
                                    type="time"
                                    className="input tabular-nums"
                                    value={t.ingreso}
                                    onChange={e => setTramo(i, 'ingreso', e.target.value)}
                                    data-autofocus={i === 0 ? true : undefined}
                                />
                            </Field>
                            <Field
                                label={tramos.length > 1 ? `Egreso tramo ${i + 1}` : 'Egreso'}
                                htmlFor={`ajuste-egreso-${i}`}
                                required
                                hint={tramoCompleto(t) && t.ingreso !== t.egreso ? `${formatHoras(horasEntre(t.ingreso, t.egreso))} h` : undefined}
                            >
                                <input id={`ajuste-egreso-${i}`} type="time" className="input tabular-nums" value={t.egreso} onChange={e => setTramo(i, 'egreso', e.target.value)} />
                            </Field>
                            {tramos.length > 1 ? (
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Quitar tramo ${i + 1}`}
                                    title="Quitar tramo"
                                    className="mt-6"
                                    onClick={() => setTramos(prev => prev.filter((_, j) => j !== i))}
                                >
                                    <X />
                                </Button>
                            ) : (
                                <span className="w-9" aria-hidden="true" />
                            )}
                        </div>
                    ))}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        {tramosDisponibles ? (
                            <Button
                                variant="ghost"
                                size="sm"
                                icon={<Plus />}
                                className="-ml-2"
                                disabled={tramos.length >= 6}
                                onClick={() => setTramos(prev => [...prev, { ...TRAMO_VACIO }])}
                            >
                                Agregar tramo (jornada cortada)
                            </Button>
                        ) : (
                            <p className="text-caption text-slate-500 dark:text-slate-400">
                                Para ajustar jornadas cortadas por tramos falta crear la columna de tramos en la base de datos.
                            </p>
                        )}
                        <p className="text-[13px] tabular-nums text-slate-700 dark:text-slate-200">
                            {horas !== null ? (
                                <>
                                    <span className="font-semibold">{formatHoras(horas)} h</span>
                                    {tramos.length > 1 ? ' sin contar el corte' : ''}
                                </>
                            ) : (
                                <span className="text-slate-500 dark:text-slate-400">{error}</span>
                            )}
                        </p>
                    </div>
                </div>

                <Textarea
                    label="Observación"
                    hint="Opcional. Sale en el informe impreso."
                    value={observacion}
                    maxLength={500}
                    onChange={e => setObservacion(e.target.value)}
                    placeholder="Ej.: olvidó fichar la salida; confirmado con el supervisor de obra"
                />

                {llegadasDisponibles && (
                    <div className="rounded-xl border border-border p-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[13px]">
                            <p className="font-medium text-slate-900 dark:text-slate-100">Llegada tarde</p>
                            <p className="text-caption text-slate-500 dark:text-slate-400">
                                {row.llegadaTarde
                                    ? `Marcada: ingreso registrado ${row.llegadaTarde.horaEsperada}, llegó ${row.llegadaTarde.horaLlegada} (+${row.llegadaTarde.minutos} min).`
                                    : ev.llegadaTardePosible
                                        ? `La fichada GPS entró ${ev.minutosTarde} min después del ingreso registrado.`
                                        : 'No está marcada. Cuenta en el informe de desempeño.'}
                            </p>
                        </div>
                        <Button variant="secondary" size="sm" icon={<Clock />} disabled={saving} onClick={() => onLlegadaTarde(row)}>
                            {row.llegadaTarde ? 'Ver o quitar' : 'Marcar llegada tarde'}
                        </Button>
                    </div>
                )}
            </div>
        </Dialog>
    );
}

// ── Llegada tarde ────────────────────────────────────────────────────

async function guardarLlegadaTarde(row: ControlHorarioRow, horaEsperada: string, horaLlegada: string, observacion: string | null): Promise<LlegadaTardeDia> {
    const res = await safeApiRequest('/api/control-horario/llegada-tarde', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operatorId: row.operatorId, fecha: row.fecha, horaEsperada, horaLlegada, observacion }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'No se pudo marcar la llegada tarde');
    if (res.headers.get('X-Offline-Response')) throw new Error('Sin conexión: la llegada tarde no se guardó.');
    return data;
}

async function quitarLlegadaTarde(row: ControlHorarioRow): Promise<void> {
    const params = new URLSearchParams({ operatorId: row.operatorId, fecha: row.fecha });
    const res = await safeApiRequest(`/api/control-horario/llegada-tarde?${params.toString()}`, { method: 'DELETE' });
    if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'No se pudo quitar la llegada tarde');
    }
}

interface SugerenciaTarde {
    esperada: string;
    llegada: string;
    minutos: number;
    fuente: string;
}

/**
 * Llegadas tarde posibles: al inicio de la jornada y, en una jornada cortada, a la vuelta de cada corte
 * (cuando la fichada GPS o el ajuste tienen los mismos tramos que el registro).
 */
function sugerenciasTarde(row: ControlHorarioRow): SugerenciaTarde[] {
    const reg = bloquesCerrados(row.registro?.tramos);
    const fuentes: { fuente: string; tramos: { ingreso: string }[] }[] = [];
    if (row.ajuste) fuentes.push({ fuente: 'ajuste', tramos: tramosAjuste(row.ajuste) });
    if (row.gps) fuentes.push({ fuente: 'GPS', tramos: bloques(row.gps.tramos) });
    const out: SugerenciaTarde[] = [];
    for (const { fuente, tramos } of fuentes) {
        reg.forEach((r, i) => {
            // Sin los mismos tramos solo se compara el primer ingreso del día
            if (i > 0 && tramos.length !== reg.length) return;
            const llegada = tramos[i]?.ingreso;
            const minutos = llegada ? minutosEntre(r.ingreso, llegada) : null;
            if (!llegada || minutos === null || minutos <= 0) return;
            if (out.some(s => s.esperada === r.ingreso && s.llegada === llegada)) return;
            out.push({ esperada: r.ingreso, llegada, minutos, fuente: reg.length > 1 ? `${fuente}, ${i === 0 ? 'ingreso' : `vuelta del corte ${i}`}` : fuente });
        });
    }
    return out;
}

function LlegadaTardeDialog({
    row,
    onClose,
    onSaved,
}: {
    row: ControlHorarioRow | null;
    onClose: () => void;
    onSaved: (key: string, l: LlegadaTardeDia | null) => void;
}) {
    const [esperada, setEsperada] = useState('');
    const [llegada, setLlegada] = useState('');
    const [observacion, setObservacion] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!row) return;
        const primera = sugerenciasTarde(row)[0];
        setEsperada(row.llegadaTarde?.horaEsperada || primera?.esperada || row.registro?.ingreso || '');
        setLlegada(row.llegadaTarde?.horaLlegada || primera?.llegada || '');
        setObservacion(row.llegadaTarde?.observacion || '');
    }, [row]);

    if (!row) return null;

    const minutos = HORA.test(esperada) && HORA.test(llegada) ? minutosEntre(esperada, llegada) : null;
    const valido = minutos !== null && minutos > 0;

    const guardar = async () => {
        if (!valido) return;
        setSaving(true);
        try {
            const l = await guardarLlegadaTarde(row, esperada, llegada, observacion.trim() || null);
            onSaved(row.key, l);
            showToast(row.llegadaTarde ? 'Llegada tarde actualizada' : 'Llegada tarde marcada', 'success');
        } catch (err: any) {
            showToast(err?.message || 'No se pudo marcar la llegada tarde', 'error');
        } finally {
            setSaving(false);
        }
    };

    const quitar = async () => {
        setSaving(true);
        try {
            await quitarLlegadaTarde(row);
            onSaved(row.key, null);
            showToast('Llegada tarde quitada', 'success');
        } catch (err: any) {
            showToast(err?.message || 'No se pudo quitar la llegada tarde', 'error');
        } finally {
            setSaving(false);
        }
    };

    const fuentes: { label: string; tramos: TramoDia[] | null; vacio: string }[] = [
        { label: 'Registro', tramos: row.registro?.tramos ?? null, vacio: 'Sin registro' },
        { label: 'Fichada GPS', tramos: row.gps?.tramos ?? null, vacio: 'Sin fichada' },
        ...(row.ajuste ? [{ label: 'Ajuste', tramos: tramosAjuste(row.ajuste).map(t => ({ ...t, horas: 0, proyecto: null })), vacio: '' }] : []),
    ];
    const sugerencias = sugerenciasTarde(row);

    return (
        <Dialog
            open={!!row}
            onClose={onClose}
            dismissible={!saving}
            size="md"
            title={row.llegadaTarde ? 'Llegada tarde' : 'Marcar llegada tarde'}
            description={`${row.operatorName} · ${formatDate(row.fecha)}`}
            footer={
                <>
                    {row.llegadaTarde && (
                        <Button variant="danger-ghost" onClick={quitar} disabled={saving} className="sm:mr-auto">
                            No fue llegada tarde
                        </Button>
                    )}
                    <Button variant="secondary" onClick={onClose} disabled={saving}>Cancelar</Button>
                    <Button onClick={guardar} isLoading={saving} disabled={!valido}>
                        {row.llegadaTarde ? 'Guardar' : 'Marcar llegada tarde'}
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <div className={cn('grid gap-3 text-[13px]', fuentes.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2')}>
                    {fuentes.map(f => (
                        <div key={f.label} className="rounded-xl border border-border p-3">
                            <p className="text-caption text-slate-500 dark:text-slate-400">{f.label}</p>
                            <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {f.tramos?.length ? f.tramos.map((t, i) => <LineaTramo key={i} tramo={t} mostrarHoras={false} />) : f.vacio}
                            </div>
                        </div>
                    ))}
                </div>

                {sugerencias.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-caption text-slate-500 dark:text-slate-400">Usar:</span>
                        {sugerencias.map(s => (
                            <Button
                                key={`${s.esperada}-${s.llegada}`}
                                variant={s.esperada === esperada && s.llegada === llegada ? 'secondary' : 'ghost'}
                                size="sm"
                                onClick={() => { setEsperada(s.esperada); setLlegada(s.llegada); }}
                            >
                                <span className="tabular-nums">{s.esperada} → {s.llegada}</span>
                                <span className="text-slate-500 dark:text-slate-400">+{s.minutos} min ({s.fuente})</span>
                            </Button>
                        ))}
                    </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                    <Field label="Tenía que entrar" htmlFor="tarde-esperada" required hint="Ingreso registrado o vuelta del corte">
                        <input id="tarde-esperada" type="time" className="input tabular-nums" value={esperada} onChange={e => setEsperada(e.target.value)} />
                    </Field>
                    <Field
                        label="Llegó"
                        htmlFor="tarde-llegada"
                        required
                        hint={minutos !== null ? (minutos > 0 ? `${minutos} min tarde` : 'Tiene que ser después del ingreso registrado') : undefined}
                    >
                        <input id="tarde-llegada" type="time" className="input tabular-nums" value={llegada} onChange={e => setLlegada(e.target.value)} data-autofocus />
                    </Field>
                </div>

                <Textarea
                    label="Observación"
                    hint="Opcional. La ve quien arme el informe de desempeño."
                    value={observacion}
                    maxLength={500}
                    onChange={e => setObservacion(e.target.value)}
                    placeholder="Ej.: avisó que había paro de transporte"
                />

                <p className="text-caption text-slate-500 dark:text-slate-400">
                    Marcar la llegada tarde no cambia las horas del día. Si también hay que corregir las horas, cargá un ajuste.
                </p>
            </div>
        </Dialog>
    );
}
