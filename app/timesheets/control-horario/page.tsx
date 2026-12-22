'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, ClipboardCheck, FolderKanban, Printer, RefreshCw, ShieldAlert, UserRound, Users } from 'lucide-react';
import { AsistenciaNav } from '@/components/asistencia/AsistenciaNav';
import ModuleHeader from '@/components/ModuleHeader';
import { Button, EmptyState, ErrorState, LoadingState, SegmentedControl, useConfirmar } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { safeApiRequest } from '@/lib/offline';
import { useViewState } from '@/lib/hooks/useViewState';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { useHistoryStore } from '@/lib/store/useHistoryStore';
import { useAccessStore } from '@/lib/store/useAccessStore';
import ControlDiaPanel from '@/components/control-horario/ControlDiaPanel';
import HorasPorProyectoTabla from '@/components/control-horario/HorasPorProyectoTabla';
import InformeControlHorario from '@/components/control-horario/InformeControlHorario';
import ListaNovedades from '@/components/control-horario/ListaNovedades';
import ResumenEquipo from '@/components/control-horario/ResumenEquipo';
import VistaOperador from '@/components/control-horario/VistaOperador';
import { guardarDia, hoyAR, mesDe, moverQuincena, nombrePeriodo, quincenaDe, type DiaGuardado } from '@/components/control-horario/comun';
import { SIN_MIGRACION } from '@/lib/controlHorarioServer';
import { canUseControlHorario, controlAutomatico, fechasDelPeriodo, filaVacia, type ControlHorarioRow } from '@/lib/controlHorario';

type Vista = 'operador' | 'equipo' | 'proyectos';

export default function ControlHorarioPage() {
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [userLoaded, setUserLoaded] = useState(false);
    const [filters, setFilters] = useViewState('control-horario-quincena', {
        ...quincenaDe(hoyAR()),
        operatorId: '',
        vista: 'operador' as Vista,
    });
    const [rows, setRows] = useState<ControlHorarioRow[]>([]);
    const [disponible, setDisponible] = useState({ guardado: true, tramos: true });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [operators, setOperators] = useState<{ id: string; nombre: string }[]>([]);
    const [informeOpen, setInformeOpen] = useState(false);
    const [abierto, setAbierto] = useState<{ operatorId: string; fecha: string } | null>(null);
    const [buscarProyecto, setBuscarProyecto] = useState('');
    const [enBloque, setEnBloque] = useState(false);
    const [confirmar, dialogoConfirmar] = useConfirmar();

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
        safeApiRequest('/api/operators').then(r => r.json()).catch(() => []).then(ops => {
            setOperators(
                (Array.isArray(ops) ? ops : [])
                    .filter((o: any) => o?.id && o?.nombreCompleto && o.activo !== false)
                    .map((o: any) => ({ id: o.id, nombre: o.nombreCompleto }))
            );
        });
    }, [allowed]);

    // Se descarta la respuesta de un período que ya no es el elegido
    const pedido = useRef(0);
    const load = useCallback(async () => {
        if (!filters.from || !filters.to) return;
        const n = ++pedido.current;
        setLoading(true);
        setError(null);
        try {
            const res = await safeApiRequest(`/api/control-horario?${new URLSearchParams({ from: filters.from, to: filters.to })}`);
            const data = await res.json();
            if (n !== pedido.current) return;
            if (!res.ok) throw new Error(data?.error || 'No se pudo cargar el control horario');
            setRows(Array.isArray(data?.rows) ? data.rows : []);
            setDisponible({
                tramos: data?.tramosDisponibles !== false,
                guardado: ['ajustesDisponibles', 'tramosDisponibles', 'extrasDisponibles', 'novedadesDisponibles', 'llegadasDisponibles'].every(k => data?.[k] !== false),
            });
        } catch (err: any) {
            if (n !== pedido.current) return;
            // Sin filas viejas a la vista: podrían ser de otro período
            setRows([]);
            setError(err?.message || 'No se pudo cargar el control horario');
        } finally {
            if (n === pedido.current) setLoading(false);
        }
    }, [filters.from, filters.to]);

    useEffect(() => {
        if (allowed) load();
    }, [allowed, load]);

    const cambiarPeriodo = (p: { from?: string; to?: string }) => {
        setAbierto(null);
        setFilters(p);
    };

    const nombreDe = useCallback(
        (id: string) => rows.find(r => r.operatorId === id)?.operatorName || operators.find(o => o.id === id)?.nombre || '',
        [rows, operators]
    );

    /** Fila del día que se controla (vacía si ese día no tiene datos). */
    const filaAbierta = useMemo(
        () => abierto
            ? rows.find(r => r.operatorId === abierto.operatorId && r.fecha === abierto.fecha) ?? filaVacia(abierto.operatorId, nombreDe(abierto.operatorId), abierto.fecha)
            : null,
        [abierto, rows, nombreDe]
    );
    const fechas = useMemo(() => (filters.from && filters.to ? fechasDelPeriodo(filters.from, filters.to) : []), [filters.from, filters.to]);
    const posicion = abierto ? fechas.indexOf(abierto.fecha) : -1;

    const aplicarDia = useCallback((row: ControlHorarioRow, dia: DiaGuardado | null) => {
        const cambio = dia ?? { ajuste: null, novedad: null, llegadaTarde: null };
        setRows(prev => (prev.some(r => r.key === row.key) ? prev.map(r => (r.key === row.key ? { ...r, ...cambio } : r)) : [...prev, { ...row, ...cambio }]));
    }, []);

    const controlarBloque = async (dias: ControlHorarioRow[]) => {
        const ok = await confirmar({
            title: `Controlar ${dias.length} ${dias.length === 1 ? 'día' : 'días'} de ${dias[0].operatorName}`,
            message: 'Son días en los que el registro coincide con la fichada, o de vacaciones cargadas. Se guardan con el horario y las horas extra del registro. Después podés corregir cualquiera.',
            confirmLabel: 'Controlar',
            tone: 'primary',
        });
        if (!ok) return;
        setEnBloque(true);
        let fallas = 0;
        let ultimoError = '';
        for (const row of dias) {
            const payload = controlAutomatico(row);
            if (!payload) continue;
            try {
                aplicarDia(row, await guardarDia(row, payload));
            } catch (err: any) {
                fallas++;
                ultimoError = err?.message || '';
            }
        }
        setEnBloque(false);
        if (fallas) showToast(`${fallas} de ${dias.length} días no se guardaron. ${ultimoError}`, 'error');
        else showToast(`${dias.length} ${dias.length === 1 ? 'día controlado' : 'días controlados'}`, 'success');
    };

    const registerCommand = useCommandStore(s => s.registerCommand);
    const unregisterCommand = useCommandStore(s => s.unregisterCommand);
    useEffect(() => {
        if (!allowed) return;
        registerCommand({
            id: 'control-horario-informe',
            label: 'Informe de control horario (PDF o Excel)',
            category: 'Contextual',
            action: () => setInformeOpen(true),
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

    const periodo = nombrePeriodo(filters.from, filters.to);
    const elegirPersona = (operatorId: string) => setFilters({ operatorId, vista: 'operador' });
    const abrirDia = (row: ControlHorarioRow) => setAbierto({ operatorId: row.operatorId, fecha: row.fecha });

    return (
        <div className="flex-1 min-h-0 flex flex-col gap-3 px-2 md:px-3 pt-2 pb-20 lg:pb-2 overflow-y-auto lg:overflow-hidden">
            <AsistenciaNav className="shrink-0" />
            <ModuleHeader
                title="Control horario"
                className="mb-0 shrink-0"
                icon={<ClipboardCheck />}
                actions={[
                    { id: 'actualizar', label: 'Actualizar', icon: <RefreshCw />, onClick: load, variant: 'outline', hideLabelOnMobile: true },
                    { id: 'informe', label: 'Informe PDF / Excel', icon: <Printer />, onClick: () => setInformeOpen(true), variant: 'primary', disabled: loading || rows.length === 0 },
                ]}
            />

            <div className="surface p-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 shrink-0">
                <SegmentedControl<Vista>
                    label="Vista"
                    value={filters.vista}
                    onChange={vista => setFilters({ vista })}
                    options={[
                        { value: 'operador', label: 'Persona', icon: <UserRound /> },
                        { value: 'equipo', label: 'Equipo', icon: <Users /> },
                        { value: 'proyectos', label: 'Proyectos', icon: <FolderKanban /> },
                    ]}
                />
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label="Quincena anterior" title="Quincena anterior" onClick={() => cambiarPeriodo(moverQuincena(filters.from || hoyAR(), -1))}>
                        <ChevronLeft />
                    </Button>
                    <span className="text-[13px] font-semibold text-slate-900 dark:text-slate-50 min-w-[210px] text-center">{periodo ?? 'Período personalizado'}</span>
                    <Button variant="ghost" size="icon-sm" aria-label="Quincena siguiente" title="Quincena siguiente" onClick={() => cambiarPeriodo(moverQuincena(filters.from || hoyAR(), 1))}>
                        <ChevronRight />
                    </Button>
                </div>
                <div className="flex items-center gap-2">
                    <input type="date" aria-label="Desde" className="input h-9 w-[145px]" value={filters.from} max={filters.to || undefined} onChange={e => cambiarPeriodo({ from: e.target.value })} />
                    <span className="text-[13px] text-slate-500 dark:text-slate-400">al</span>
                    <input type="date" aria-label="Hasta" className="input h-9 w-[145px]" value={filters.to} min={filters.from || undefined} onChange={e => cambiarPeriodo({ to: e.target.value })} />
                </div>
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => cambiarPeriodo(quincenaDe(hoyAR()))}>Esta quincena</Button>
                    <Button variant="ghost" size="sm" onClick={() => cambiarPeriodo(mesDe(filters.from || hoyAR()))}>Mes completo</Button>
                </div>
            </div>

            {!disponible.guardado && (
                <div className="surface p-3 flex items-start gap-2 text-[13px] text-warning-800 dark:text-warning-200 shrink-0" role="status">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    {SIN_MIGRACION}
                </div>
            )}

            {loading ? (
                <div className="surface flex-1"><LoadingState label="Cargando jornadas…" /></div>
            ) : error ? (
                <div className="surface flex-1"><ErrorState title="No se pudo cargar el control horario" description={error} onRetry={load} /></div>
            ) : filters.vista === 'operador' ? (
                <VistaOperador
                    rows={rows}
                    operadores={operators}
                    operatorId={filters.operatorId}
                    from={filters.from}
                    to={filters.to}
                    controlando={abierto ? `${abierto.operatorId}|${abierto.fecha}` : null}
                    guardadoDisponible={disponible.guardado && !enBloque}
                    onElegir={elegirPersona}
                    onAbrir={abrirDia}
                    onControlarBloque={controlarBloque}
                />
            ) : filters.vista === 'equipo' ? (
                <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto space-y-3">
                    <section className="surface overflow-hidden">
                        <ResumenEquipo rows={rows} onElegir={elegirPersona} />
                    </section>
                    <section className="surface overflow-hidden">
                        <h2 className="px-4 py-3 text-[13px] font-semibold text-slate-900 dark:text-slate-50 border-b border-border">Faltas, permisos, carpetas médicas y llegadas tarde</h2>
                        <ListaNovedades rows={rows} mostrarPersona onAbrir={abrirDia} />
                    </section>
                </div>
            ) : (
                <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
                    <section className="surface overflow-hidden">
                        <div className="p-3 border-b border-border">
                            <input type="search" aria-label="Buscar cliente o proyecto" placeholder="Buscar cliente o proyecto…" className="input h-9 max-w-sm" value={buscarProyecto} onChange={e => setBuscarProyecto(e.target.value)} />
                        </div>
                        <HorasPorProyectoTabla rows={rows} buscar={buscarProyecto} />
                    </section>
                </div>
            )}

            <ControlDiaPanel
                row={filaAbierta}
                tramosDisponibles={disponible.tramos}
                guardadoDisponible={disponible.guardado}
                onClose={() => setAbierto(null)}
                onSaved={dia => filaAbierta && aplicarDia(filaAbierta, dia)}
                onNavegar={delta => {
                    const fecha = fechas[posicion + delta];
                    if (abierto && fecha) setAbierto({ ...abierto, fecha });
                }}
                puedeAnterior={posicion > 0}
                puedeSiguiente={posicion >= 0 && posicion < fechas.length - 1}
            />
            <InformeControlHorario
                open={informeOpen}
                onClose={() => setInformeOpen(false)}
                rows={rows}
                from={filters.from}
                to={filters.to}
                operatorId={filters.vista === 'operador' ? filters.operatorId : ''}
                emitidoPor={currentUser?.nombreCompleto || null}
            />
            {dialogoConfirmar}
        </div>
    );
}
