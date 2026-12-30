'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, format, startOfWeek } from 'date-fns';
import { es } from 'date-fns/locale';
import { CalendarRange, ChevronLeft, ChevronRight, FolderPlus, Plus, Repeat, Save, Trash2, Users } from 'lucide-react';
import { Badge, Button, ConfirmDialogBase, Dialog, EmptyState, ErrorState, Input, ListaBuscable, LoadingState, Panel, SegmentedControl } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { safeApiRequest } from '@/lib/offline';
import { usePlanningStore } from '@/lib/store/usePlanningStore';
import { cn } from '@/lib/cn';
import { esFeriado, feriadoEn, seTrabaja } from '@/lib/feriados';
import { useFeriados } from '@/lib/store/useFeriadosStore';

/**
 * Pestaña Semana de la Agenda del equipo: se eligen los proyectos a planificar en la semana y se asigna gente por día,
 * viendo la disponibilidad de cada persona (libre, en otro proyecto o de vacaciones).
 *
 * No tiene datos propios: escribe en las mismas agendas diarias (`Planning.blocks`) que la pestaña Agenda, a través del
 * mismo borrador (`usePlanningStore`), así ambas pestañas muestran lo mismo. "Guardar semana" guarda los días que
 * cambiaron. Los proyectos elegidos para la semana se recuerdan en este navegador.
 */

interface Persona {
    id: string;
    nombreCompleto: string;
}
interface Proyecto {
    id: string;
    nombre: string;
    codigoProyecto?: string | null;
    cliente?: string | null;
    estado?: string;
}
interface Bloque {
    projectId: string | null;
    projectName: string;
    startTime?: string;
    endTime?: string;
    note?: string;
    operatorIds: string[];
    operatorNames: string[];
    isNoteOnly?: boolean;
    [k: string]: unknown;
}
interface Vacacion {
    operatorId: string;
    desde: string;
    hasta: string;
}

const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const claveSeleccion = (lunes: string) => `agenda-semana:${lunes}`;
const nombreProyecto = (p: Proyecto) => (p.codigoProyecto ? `${p.codigoProyecto} | ${p.nombre}` : p.nombre);
const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
const bloquesDeTrabajo = (blocks: Bloque[]) => blocks.filter((b) => !b.isNoteOnly && b.projectId);

/** Lunes de la semana a planificar por defecto: la actual, o la próxima si ya es fin de semana. */
function lunesInicial(): string {
    const hoy = new Date();
    const lunes = startOfWeek(hoy, { weekStartsOn: 1 });
    return iso(hoy.getDay() === 0 || hoy.getDay() === 6 ? addDays(lunes, 7) : lunes);
}

function leerSeleccion(lunes: string): string[] {
    try {
        const v = JSON.parse(localStorage.getItem(claveSeleccion(lunes)) || '[]');
        return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
        return [];
    }
}

/** Nombre corto para las celdas: "Juan Pérez García" → "Juan P." */
function nombreCorto(nombre: string) {
    const partes = nombre.trim().split(/\s+/);
    return partes.length > 1 ? `${partes[0]} ${partes[1][0]}.` : partes[0] || nombre;
}

type Estado = { tipo: 'libre' } | { tipo: 'vacaciones'; hasta: string } | { tipo: 'ocupado'; proyectos: string[] };

/** Nombre del feriado o día no laborable, debajo del encabezado del día. */
function NombreFeriado({ fecha }: { fecha: string }) {
    const f = feriadoEn(fecha);
    if (!f) return null;
    const texto = seTrabaja(f) ? `No laborable: ${f.nombre}` : f.nombre;
    return (
        <span className="block max-w-[140px] truncate font-normal normal-case text-info-700 dark:text-info-300" title={texto}>
            {texto}
        </span>
    );
}

export default function SemanaPanel({ personas, proyectos }: { personas: Persona[]; proyectos: Proyecto[] }) {
    const blocksByDate = usePlanningStore((s) => s.blocksByDate) as Record<string, Bloque[]>;
    const setBlocksForDate = usePlanningStore((s) => s.setBlocksForDate);

    useFeriados(); // vuelve a dibujar cuando llegan los feriados
    const [lunes, setLunes] = useState(lunesInicial);
    const [conFinDeSemana, setConFinDeSemana] = useState<'habiles' | 'todos'>('habiles');
    const [seleccion, setSeleccion] = useState<string[]>([]);
    const [servidor, setServidor] = useState<Record<string, Bloque[]> | null>(null);
    const [vacaciones, setVacaciones] = useState<Vacacion[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    const [eligiendo, setEligiendo] = useState(false);
    const [celda, setCelda] = useState<{ projectId: string; fecha: string } | null>(null);
    const [quitando, setQuitando] = useState<string | null>(null);
    const [filtroDisp, setFiltroDisp] = useState<'todos' | 'libres'>('todos');

    const semana = useMemo(() => Array.from({ length: 7 }, (_, i) => iso(addDays(new Date(`${lunes}T12:00:00`), i))), [lunes]);
    const dias = conFinDeSemana === 'todos' ? semana : semana.slice(0, 5);
    const domingo = semana[6];

    // Agendas guardadas de la semana + vacaciones que la tocan
    const cargar = useCallback(async () => {
        setServidor(null);
        setError(null);
        try {
            const [rp, rv] = await Promise.all([
                safeApiRequest(`/api/planning?desde=${lunes}&hasta=${domingo}&t=${Date.now()}`),
                safeApiRequest(`/api/planning/vacaciones?desde=${lunes}&hasta=${domingo}`),
            ]);
            const dp = await rp.json();
            if (!rp.ok) throw new Error(dp.error || 'No se pudo cargar la semana');
            const dv = rv.ok ? await rv.json() : { periodos: [] };

            const guardado: Record<string, Bloque[]> = {};
            for (const f of semana) guardado[f] = [];
            for (const p of dp.plannings || []) guardado[p.fecha] = Array.isArray(p.blocks) ? p.blocks : [];

            // El borrador compartido con la pestaña Agenda: los días que no tienen borrador arrancan de lo guardado
            const borrador = usePlanningStore.getState().blocksByDate;
            for (const f of semana) if (borrador[f] === undefined) setBlocksForDate(f, guardado[f]);

            // Proyectos elegidos para la semana + los que ya tienen gente asignada
            const conGente = new Set<string>();
            for (const f of semana) for (const b of bloquesDeTrabajo((borrador[f] ?? guardado[f]) as Bloque[])) conGente.add(b.projectId as string);
            const previos = leerSeleccion(lunes);
            const union = [...previos, ...Array.from(conGente).filter((id) => !previos.includes(id))];
            setSeleccion(union);

            setVacaciones(dv.periodos || []);
            setServidor(guardado);
            if (semana.slice(5).some((f) => bloquesDeTrabajo(guardado[f]).length > 0)) setConFinDeSemana('todos');
        } catch (e: any) {
            setError(e.message || 'No se pudo cargar la semana');
        }
    }, [lunes, domingo, semana, setBlocksForDate]);

    useEffect(() => {
        cargar();
    }, [cargar]);

    const guardarSeleccion = (ids: string[]) => {
        setSeleccion(ids);
        try {
            localStorage.setItem(claveSeleccion(lunes), JSON.stringify(ids));
        } catch {
            /* sin almacenamiento: la selección dura hasta recargar */
        }
    };

    const bloquesDe = useCallback((fecha: string): Bloque[] => blocksByDate[fecha] ?? servidor?.[fecha] ?? [], [blocksByDate, servidor]);

    const nombrePorId = useMemo(() => new Map(personas.map((p) => [p.id, p.nombreCompleto])), [personas]);
    const proyectoPorId = useMemo(() => new Map(proyectos.map((p) => [p.id, p])), [proyectos]);

    const etiquetaProyecto = useCallback(
        (id: string) => {
            const p = proyectoPorId.get(id);
            if (p) return nombreProyecto(p);
            for (const f of semana) {
                const b = bloquesDe(f).find((x) => x.projectId === id);
                if (b?.projectName) return b.projectName;
            }
            return 'Proyecto';
        },
        [proyectoPorId, semana, bloquesDe]
    );

    /** Estado de cada persona cada día. */
    const estados = useMemo(() => {
        const m = new Map<string, Map<string, Estado>>();
        for (const f of semana) {
            const delDia = new Map<string, Estado>();
            for (const v of vacaciones) if (v.desde <= f && v.hasta >= f) delDia.set(v.operatorId, { tipo: 'vacaciones', hasta: v.hasta });
            for (const b of bloquesDeTrabajo(bloquesDe(f))) {
                for (const id of b.operatorIds || []) {
                    const actual = delDia.get(id);
                    if (actual?.tipo === 'vacaciones') continue;
                    const pid = b.projectId as string;
                    if (actual?.tipo === 'ocupado') {
                        if (!actual.proyectos.includes(pid)) actual.proyectos.push(pid);
                    } else delDia.set(id, { tipo: 'ocupado', proyectos: [pid] });
                }
            }
            m.set(f, delDia);
        }
        return m;
    }, [semana, vacaciones, bloquesDe]);

    const estadoDe = (fecha: string, operatorId: string): Estado => estados.get(fecha)?.get(operatorId) ?? { tipo: 'libre' };

    const asignadosEn = (fecha: string, projectId: string) => {
        const ids = new Set<string>();
        for (const b of bloquesDe(fecha)) if (!b.isNoteOnly && b.projectId === projectId) for (const id of b.operatorIds || []) ids.add(id);
        return Array.from(ids);
    };

    const diasConCambios = servidor ? semana.filter((f) => blocksByDate[f] !== undefined && !igual(blocksByDate[f], servidor[f])) : [];

    // ---- Edición (sobre el borrador compartido) ----

    const nuevoBloque = (projectId: string, operatorIds: string[]): Bloque => ({
        projectId,
        projectName: etiquetaProyecto(projectId),
        startTime: '08:00',
        endTime: '',
        note: '',
        operatorIds,
        operatorNames: operatorIds.map((id) => nombrePorId.get(id) || ''),
        isNoteOnly: false,
    });

    /** Deja exactamente a `ids` asignados al proyecto ese día. */
    const fijarAsignados = (fecha: string, projectId: string, ids: string[]) => {
        const actuales = bloquesDe(fecha);
        const delProyecto = actuales.filter((b) => !b.isNoteOnly && b.projectId === projectId);
        const quedan = new Set(ids);
        let siguientes: Bloque[];
        if (delProyecto.length === 0) {
            siguientes = ids.length ? [...actuales, nuevoBloque(projectId, ids)] : actuales;
        } else {
            // Se quitan de todos los bloques del proyecto y los nuevos van al primero
            const yaEstan = new Set(delProyecto.flatMap((b) => b.operatorIds || []));
            const nuevos = ids.filter((id) => !yaEstan.has(id));
            const primero = delProyecto[0];
            siguientes = actuales
                .map((b) => {
                    if (b.isNoteOnly || b.projectId !== projectId) return b;
                    const opIds = (b.operatorIds || []).filter((id) => quedan.has(id)).concat(b === primero ? nuevos : []);
                    return { ...b, operatorIds: opIds, operatorNames: opIds.map((id) => nombrePorId.get(id) || '') };
                })
                // Un bloque que queda sin gente y sin nota no dice nada: se saca
                .filter((b) => b.isNoteOnly || b.projectId !== projectId || b.operatorIds.length > 0 || !!(b.note || '').trim());
        }
        if (!igual(siguientes, actuales)) setBlocksForDate(fecha, siguientes);
    };

    const alternar = (fecha: string, projectId: string, operatorId: string) => {
        const ids = asignadosEn(fecha, projectId);
        fijarAsignados(fecha, projectId, ids.includes(operatorId) ? ids.filter((id) => id !== operatorId) : [...ids, operatorId]);
    };

    const cambiarHorario = (fecha: string, projectId: string, campo: 'startTime' | 'endTime', valor: string) => {
        const actuales = bloquesDe(fecha);
        const i = actuales.findIndex((b) => !b.isNoteOnly && b.projectId === projectId);
        if (i < 0) return;
        const siguientes = [...actuales];
        siguientes[i] = { ...siguientes[i], [campo]: valor };
        setBlocksForDate(fecha, siguientes);
    };

    /** Copia la gente de ese día al resto de los días visibles (sin los feriados ni quien esté de vacaciones). */
    const repetirEnLaSemana = (fecha: string, projectId: string) => {
        const ids = asignadosEn(fecha, projectId);
        let omitidos = 0;
        let dobles = 0;
        const feriados: string[] = [];
        for (const f of dias) {
            if (f === fecha) continue;
            if (esFeriado(f)) {
                feriados.push(cabeceraDia(f).fecha);
                continue;
            }
            const disponibles = ids.filter((id) => estadoDe(f, id).tipo !== 'vacaciones');
            omitidos += ids.length - disponibles.length;
            dobles += disponibles.filter((id) => {
                const e = estadoDe(f, id);
                return e.tipo === 'ocupado' && e.proyectos.some((x) => x !== projectId);
            }).length;
            fijarAsignados(f, projectId, disponibles);
        }
        const avisos = [
            feriados.length ? `Sin copiar al feriado del ${feriados.join(' y ')}` : '',
            omitidos ? `${omitidos} ${omitidos === 1 ? 'asignación quedó afuera' : 'asignaciones quedaron afuera'} por vacaciones` : '',
            dobles ? `${dobles} ${dobles === 1 ? 'quedó' : 'quedaron'} en dos proyectos el mismo día (en amarillo)` : '',
        ].filter(Boolean);
        showToast(avisos.length ? `Copiado a la semana. ${avisos.join('. ')}` : 'Copiado a toda la semana', avisos.length ? 'info' : 'success');
    };

    const quitarProyecto = (projectId: string) => {
        for (const f of semana) fijarAsignados(f, projectId, []);
        guardarSeleccion(seleccion.filter((id) => id !== projectId));
        setQuitando(null);
    };

    const guardar = async () => {
        if (!servidor || diasConCambios.length === 0) return;
        setGuardando(true);
        const fallas: string[] = [];
        const guardados: Record<string, Bloque[]> = {};
        for (const f of diasConCambios) {
            const blocks = bloquesDe(f);
            try {
                const res = await safeApiRequest('/api/planning', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fecha: f, blocks }),
                });
                if (!res.ok) {
                    const err = await res.json().catch(() => ({}));
                    fallas.push(err.error || `No se pudo guardar el ${format(new Date(`${f}T12:00:00`), 'dd/MM')}`);
                } else guardados[f] = blocks;
            } catch {
                fallas.push(`No se pudo guardar el ${format(new Date(`${f}T12:00:00`), 'dd/MM')}`);
            }
        }
        setServidor((s) => (s ? { ...s, ...guardados } : s));
        setGuardando(false);
        const n = Object.keys(guardados).length;
        if (fallas.length) showToast(`${n ? `Se guardaron ${n} ${n === 1 ? 'día' : 'días'}. ` : ''}${fallas.join(' · ')}`, 'error');
        else showToast(`Semana guardada (${n} ${n === 1 ? 'día' : 'días'})`, 'success');
    };

    // ---- Vista ----

    const titulo = `${format(new Date(`${lunes}T12:00:00`), "d 'de' MMM", { locale: es })} al ${format(new Date(`${dias[dias.length - 1]}T12:00:00`), "d 'de' MMM yyyy", { locale: es })}`;
    const hoy = iso(new Date());
    const cabeceraDia = (f: string) => {
        const d = new Date(`${f}T12:00:00`);
        const dia = format(d, 'EEE', { locale: es });
        return { dia: dia.charAt(0).toUpperCase() + dia.slice(1).replace('.', ''), fecha: format(d, 'dd/MM') };
    };
    const libresEn = (f: string) => personas.filter((p) => estadoDe(f, p.id).tipo === 'libre').length;

    // Los feriados no cuentan como días disponibles, pero se puede asignar gente igual (guardias, urgencias)
    const laborables = dias.filter((f) => !esFeriado(f));
    const personasDisp = filtroDisp === 'libres' ? personas.filter((p) => laborables.some((f) => estadoDe(f, p.id).tipo === 'libre')) : personas;

    const opcionesProyecto = useMemo(() => {
        const elegidos = new Set(seleccion);
        return [...proyectos].sort((a, b) => Number(elegidos.has(b.id)) - Number(elegidos.has(a.id)) || nombreProyecto(a).localeCompare(nombreProyecto(b)));
    }, [proyectos, seleccion]);

    const moverSemana = (n: number) => setLunes((l) => iso(addDays(new Date(`${l}T12:00:00`), 7 * n)));

    const celdaProyecto = celda ? celda.projectId : '';
    const celdaFecha = celda ? celda.fecha : '';
    const bloquesCelda = celda ? bloquesDe(celdaFecha).filter((b) => !b.isNoteOnly && b.projectId === celdaProyecto) : [];
    const asignadosCelda = celda ? asignadosEn(celdaFecha, celdaProyecto) : [];

    return (
        <div className="space-y-5">
            {/* Semana y acciones */}
            <Panel>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="flex items-center gap-2">
                        <Button variant="ghost" size="icon" aria-label="Semana anterior" onClick={() => moverSemana(-1)} icon={<ChevronLeft />} />
                        <div className="min-w-0">
                            <h2 className="text-heading text-foreground">Semana del {titulo}</h2>
                            <p className="text-xs text-muted-foreground">
                                {seleccion.length} {seleccion.length === 1 ? 'proyecto' : 'proyectos'} · {personas.length} personas
                            </p>
                        </div>
                        <Button variant="ghost" size="icon" aria-label="Semana siguiente" onClick={() => moverSemana(1)} icon={<ChevronRight />} />
                        {lunes !== lunesInicial() && (
                            <Button variant="ghost" size="sm" onClick={() => setLunes(lunesInicial())}>
                                Volver a esta semana
                            </Button>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <SegmentedControl
                            label="Días a mostrar"
                            value={conFinDeSemana}
                            onChange={(v) => setConFinDeSemana(v as 'habiles' | 'todos')}
                            options={[
                                { value: 'habiles', label: 'Lun a Vie' },
                                { value: 'todos', label: 'Lun a Dom' },
                            ]}
                        />
                        <Button variant="secondary" icon={<FolderPlus />} onClick={() => setEligiendo(true)} disabled={!servidor}>
                            Elegir proyectos
                        </Button>
                        <Button icon={<Save />} onClick={guardar} isLoading={guardando} disabled={!servidor || diasConCambios.length === 0}>
                            {diasConCambios.length ? `Guardar semana (${diasConCambios.length} ${diasConCambios.length === 1 ? 'día' : 'días'})` : 'Guardar semana'}
                        </Button>
                    </div>
                </div>
            </Panel>

            {error ? (
                <Panel>
                    <ErrorState title="No se pudo cargar la semana" description={error} onRetry={cargar} />
                </Panel>
            ) : !servidor ? (
                <Panel>
                    <LoadingState label="Cargando la semana…" />
                </Panel>
            ) : (
                <>
                    {/* Proyectos × días */}
                    <Panel title="Proyectos de la semana" description="Tocá un día para asignar gente. Lo que asignes acá aparece en la pestaña Agenda de cada día." padded={false}>
                        {seleccion.length === 0 ? (
                            <EmptyState
                                icon={<CalendarRange />}
                                title="Todavía no elegiste proyectos para esta semana"
                                description="Elegí los proyectos que vas a planificar y después asigná la gente de cada día."
                                action={
                                    <Button icon={<FolderPlus />} onClick={() => setEligiendo(true)}>
                                        Elegir proyectos
                                    </Button>
                                }
                            />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[720px] border-collapse text-sm">
                                    <thead>
                                        <tr>
                                            <th scope="col" className="sticky left-0 z-10 bg-card text-left px-4 py-2 w-[220px] min-w-[180px]">
                                                Proyecto
                                            </th>
                                            {dias.map((f) => {
                                                const c = cabeceraDia(f);
                                                return (
                                                    <th key={f} scope="col" className={cn('text-left px-2 py-2', f === hoy && 'text-primary')}>
                                                        <span className="block">
                                                            {c.dia} {c.fecha}
                                                        </span>
                                                        <span className="block font-normal normal-case text-muted-foreground">
                                                            {esFeriado(f) ? 'Feriado' : `${libresEn(f)} ${libresEn(f) === 1 ? 'libre' : 'libres'}`}
                                                        </span>
                                                        <NombreFeriado fecha={f} />
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {seleccion.map((pid) => (
                                            <tr key={pid} className="border-t border-border align-top">
                                                <td className="sticky left-0 z-10 bg-card text-left px-4 py-2">
                                                    <div className="flex items-start gap-1">
                                                        <span className="min-w-0 flex-1 text-[13px] text-foreground line-clamp-2">{etiquetaProyecto(pid)}</span>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            aria-label={`Quitar ${etiquetaProyecto(pid)} de la semana`}
                                                            onClick={() => (semana.some((f) => asignadosEn(f, pid).length > 0) ? setQuitando(pid) : quitarProyecto(pid))}
                                                            icon={<Trash2 />}
                                                        />
                                                    </div>
                                                </td>
                                                {dias.map((f) => {
                                                    const ids = asignadosEn(f, pid);
                                                    return (
                                                        <td key={f} className="px-1.5 py-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => setCelda({ projectId: pid, fecha: f })}
                                                                aria-label={`Asignar gente a ${etiquetaProyecto(pid)} el ${cabeceraDia(f).dia} ${cabeceraDia(f).fecha}`}
                                                                className="w-full min-h-[44px] rounded-lg border border-dashed border-border p-1.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5"
                                                            >
                                                                {ids.length === 0 ? (
                                                                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                                                        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Asignar
                                                                    </span>
                                                                ) : (
                                                                    <span className="flex flex-wrap gap-1">
                                                                        {ids.map((id) => {
                                                                            const e = estadoDe(f, id);
                                                                            const tone = e.tipo === 'vacaciones' ? 'danger' : e.tipo === 'ocupado' && e.proyectos.length > 1 ? 'warning' : 'brand';
                                                                            const nombre = nombrePorId.get(id) || 'Sin nombre';
                                                                            return (
                                                                                <Badge key={id} tone={tone}>
                                                                                    <span title={nombre}>{nombreCorto(nombre)}</span>
                                                                                </Badge>
                                                                            );
                                                                        })}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Panel>

                    {/* Personas × días */}
                    <Panel
                        title="Disponibilidad del equipo"
                        description="Quién está libre, en qué proyecto o de vacaciones cada día."
                        padded={false}
                        actions={
                            <SegmentedControl
                                label="Personas a mostrar"
                                value={filtroDisp}
                                onChange={(v) => setFiltroDisp(v as 'todos' | 'libres')}
                                options={[
                                    { value: 'todos', label: 'Todos' },
                                    { value: 'libres', label: 'Con días libres' },
                                ]}
                            />
                        }
                    >
                        {personas.length === 0 ? (
                            <EmptyState icon={<Users />} title="No hay operadores activos" description="Los operadores y supervisores activos aparecen acá." />
                        ) : personasDisp.length === 0 ? (
                            <EmptyState icon={<Users />} title="Nadie tiene días libres esta semana" action={<Button variant="secondary" onClick={() => setFiltroDisp('todos')}>Ver a todos</Button>} />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[720px] border-collapse text-sm">
                                    <thead>
                                        <tr>
                                            <th scope="col" className="sticky left-0 z-10 bg-card text-left px-4 py-2 w-[220px] min-w-[180px]">
                                                Persona
                                            </th>
                                            {dias.map((f) => {
                                                const c = cabeceraDia(f);
                                                return (
                                                    <th key={f} scope="col" className={cn('text-left px-2 py-2', f === hoy && 'text-primary')}>
                                                        {c.dia} {c.fecha}
                                                        <NombreFeriado fecha={f} />
                                                    </th>
                                                );
                                            })}
                                            <th scope="col" className="text-right px-4 py-2">
                                                Días libres
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {personasDisp.map((p) => {
                                            const libres = laborables.filter((f) => estadoDe(f, p.id).tipo === 'libre').length;
                                            return (
                                                <tr key={p.id} className="border-t border-border align-top">
                                                    <td className="sticky left-0 z-10 bg-card text-left px-4 py-2 text-[13px] text-foreground">
                                                        {p.nombreCompleto}
                                                    </td>
                                                    {dias.map((f) => {
                                                        const e = estadoDe(f, p.id);
                                                        return (
                                                            <td key={f} className="px-2 py-1.5">
                                                                {e.tipo === 'libre' && esFeriado(f) ? (
                                                                    <Badge tone="neutral">Feriado</Badge>
                                                                ) : e.tipo === 'libre' ? (
                                                                    <Badge tone="success" dot>
                                                                        Libre
                                                                    </Badge>
                                                                ) : e.tipo === 'vacaciones' ? (
                                                                    <Badge tone="danger">Vacaciones</Badge>
                                                                ) : (
                                                                    <span className="flex flex-wrap gap-1">
                                                                        {e.proyectos.map((pid) => {
                                                                            const etiqueta = etiquetaProyecto(pid);
                                                                            return (
                                                                                <Badge key={pid} tone={e.proyectos.length > 1 ? 'warning' : 'neutral'}>
                                                                                    <span title={etiqueta} className="block max-w-[120px] truncate">
                                                                                        {proyectoPorId.get(pid)?.codigoProyecto || etiqueta}
                                                                                    </span>
                                                                                </Badge>
                                                                            );
                                                                        })}
                                                                    </span>
                                                                )}
                                                            </td>
                                                        );
                                                    })}
                                                    <td className="px-4 py-1.5 text-right tabular-nums">
                                                        <span className={cn(libres === 0 ? 'text-muted-foreground' : 'text-success-700 dark:text-success-300 font-medium')}>{libres}</span>
                                                        <span className="text-muted-foreground"> / {laborables.length}</span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Panel>
                </>
            )}

            {/* Elegir proyectos de la semana */}
            <Dialog
                open={eligiendo}
                onClose={() => setEligiendo(false)}
                title="Proyectos de la semana"
                description="Marcá los proyectos que vas a planificar. Quitar uno con gente asignada se hace desde la grilla."
                size="md"
                footer={<Button onClick={() => setEligiendo(false)}>Listo</Button>}
            >
                <ListaBuscable
                    items={opcionesProyecto}
                    getId={(p) => p.id}
                    getTexto={(p) => `${nombreProyecto(p)} ${p.cliente || ''}`}
                    isDisabled={(p) => seleccion.includes(p.id) && semana.some((f) => asignadosEn(f, p.id).length > 0)}
                    onToggle={(p) => guardarSeleccion(seleccion.includes(p.id) ? seleccion.filter((id) => id !== p.id) : [...seleccion, p.id])}
                    placeholder="Buscar proyecto o cliente…"
                    emptyMessage="Ningún proyecto coincide con la búsqueda"
                    listClassName="max-h-[50vh] overflow-y-auto space-y-0.5 overscroll-contain"
                    renderItem={(p) => {
                        const marcado = seleccion.includes(p.id);
                        const conGente = marcado && semana.some((f) => asignadosEn(f, p.id).length > 0);
                        return (
                            <label className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm', conGente ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-muted', marcado && 'bg-primary/5')}>
                                <input
                                    type="checkbox"
                                    className="w-4 h-4 shrink-0"
                                    checked={marcado}
                                    disabled={conGente}
                                    onChange={() => guardarSeleccion(marcado ? seleccion.filter((id) => id !== p.id) : [...seleccion, p.id])}
                                />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] text-foreground">{nombreProyecto(p)}</span>
                                    {p.cliente && <span className="block truncate text-xs text-muted-foreground">{p.cliente}</span>}
                                </span>
                                {conGente && <Badge tone="brand">Con gente</Badge>}
                            </label>
                        );
                    }}
                />
            </Dialog>

            {/* Asignar gente a un proyecto un día */}
            <Dialog
                open={!!celda}
                onClose={() => setCelda(null)}
                title={celda ? etiquetaProyecto(celdaProyecto) : ''}
                description={celda ? `${cabeceraDia(celdaFecha).dia} ${cabeceraDia(celdaFecha).fecha} · ${asignadosCelda.length} ${asignadosCelda.length === 1 ? 'persona asignada' : 'personas asignadas'}` : undefined}
                size="md"
                footer={
                    <>
                        <Button variant="secondary" icon={<Repeat />} disabled={!celda || dias.length < 2} onClick={() => celda && repetirEnLaSemana(celdaFecha, celdaProyecto)}>
                            Repetir en toda la semana
                        </Button>
                        <Button onClick={() => setCelda(null)}>Listo</Button>
                    </>
                }
            >
                {celda && (
                    <div className="space-y-4">
                        {bloquesCelda.length > 0 && (
                            <div className="grid grid-cols-2 gap-3">
                                <Input label="Inicio" type="time" value={bloquesCelda[0].startTime || ''} onChange={(e) => cambiarHorario(celdaFecha, celdaProyecto, 'startTime', e.target.value)} />
                                <Input label="Fin" type="time" value={bloquesCelda[0].endTime || ''} onChange={(e) => cambiarHorario(celdaFecha, celdaProyecto, 'endTime', e.target.value)} />
                                {bloquesCelda.length > 1 && (
                                    <p className="col-span-2 text-xs text-muted-foreground">Este proyecto tiene {bloquesCelda.length} bloques ese día: acá se edita el horario del primero. El resto, en la pestaña Agenda.</p>
                                )}
                            </div>
                        )}
                        <ListaBuscable
                            items={personas}
                            getId={(p) => p.id}
                            getTexto={(p) => p.nombreCompleto}
                            isDisabled={(p) => !asignadosCelda.includes(p.id) && estadoDe(celdaFecha, p.id).tipo === 'vacaciones'}
                            onToggle={(p) => alternar(celdaFecha, celdaProyecto, p.id)}
                            aria-label="Buscar persona"
                            listClassName="max-h-[45vh] overflow-y-auto space-y-0.5 overscroll-contain"
                            renderItem={(p) => {
                                const marcado = asignadosCelda.includes(p.id);
                                const e = estadoDe(celdaFecha, p.id);
                                const otros = e.tipo === 'ocupado' ? e.proyectos.filter((x) => x !== celdaProyecto) : [];
                                const bloqueado = !marcado && e.tipo === 'vacaciones';
                                return (
                                    <label className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm', bloqueado ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-muted', marcado && 'bg-primary/5')}>
                                        <input type="checkbox" className="w-4 h-4 shrink-0" checked={marcado} disabled={bloqueado} onChange={() => alternar(celdaFecha, celdaProyecto, p.id)} />
                                        <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{p.nombreCompleto}</span>
                                        {e.tipo === 'vacaciones' ? (
                                            <Badge tone="danger">
                                                Vacaciones hasta el {e.hasta.slice(8, 10)}/{e.hasta.slice(5, 7)}
                                                {marcado ? ' · sacalo' : ''}
                                            </Badge>
                                        ) : otros.length > 0 ? (
                                            <Badge tone="warning">
                                                <span className="block max-w-[160px] truncate" title={otros.map(etiquetaProyecto).join(', ')}>
                                                    En {otros.map((x) => proyectoPorId.get(x)?.codigoProyecto || etiquetaProyecto(x)).join(', ')}
                                                </span>
                                            </Badge>
                                        ) : marcado ? null : (
                                            <Badge tone="success" dot>
                                                Libre
                                            </Badge>
                                        )}
                                    </label>
                                );
                            }}
                        />
                    </div>
                )}
            </Dialog>

            <ConfirmDialogBase
                open={!!quitando}
                onCancel={() => setQuitando(null)}
                onConfirm={() => quitando && quitarProyecto(quitando)}
                title="Quitar proyecto de la semana"
                message={quitando ? `${etiquetaProyecto(quitando)} tiene gente asignada esta semana.` : undefined}
                detail="Se sacan sus asignaciones de todos los días. Los cambios quedan sin guardar hasta que toques Guardar semana."
                confirmLabel="Quitar"
                tone="danger"
            />
        </div>
    );
}
