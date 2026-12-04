'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Eye, KeyRound, RotateCcw, Save, Search, ShieldCheck, Smartphone, UserCog } from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import { Badge, Button, Dialog, EmptyState, ErrorState, Input, LoadingState, Panel } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { ViewsSection } from '@/components/configuracion/secciones';
import AccesosDialog from '@/components/operators/AccesosDialog';
import { api } from '@/components/presupuestosServicio/cliente';
import { useViewState } from '@/lib/hooks/useViewState';
import { useAcceso, useAccessStore } from '@/lib/store/useAccessStore';
import { parseClave, getFuncion } from '@/lib/permisos';
import { DEFAULT_VIEWS } from '@/lib/viewAccess';
import { cn } from '@/lib/cn';

/**
 * Ajustes → Accesos (auditoría, P18): un solo lugar para el control de accesos. El rol da los accesos por defecto
 * (funciones en `lib/permisos.ts`, vistas en `lib/viewAccess.ts`); acá se ajustan por rol y, por persona, con
 * excepciones. Las mismas reglas las aplica el servidor.
 */
type Tab = 'funciones' | 'vistas' | 'excepciones' | 'dispositivos';

const ROL_LABEL: Record<string, string> = { admin: 'Administrador', supervisor: 'Supervisor', qa: 'Calidad', vendedor: 'Vendedor', operador: 'Operador' };

interface FuncionMatriz {
    id: string;
    label: string;
    description: string;
    porDefecto: Record<string, boolean>;
}
interface Matriz {
    roles: string[];
    grupos: { grupo: string; funciones: FuncionMatriz[] }[];
    ajustes: { rol: string; funcionId: string; permitido: boolean; actualizadoPorNombre: string | null; updatedAt: string }[];
    fijasAdmin: string[];
    editable: boolean;
    disponible: boolean;
}

const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function AccesosPage() {
    const { puede, cargado } = useAcceso();
    const verFunciones = puede('config.accesos') || puede('usuarios.accesos');
    const tabs = [
        ...(verFunciones ? [{ id: 'funciones', label: 'Funciones por rol', icon: <ShieldCheck /> }] : []),
        ...(puede('config.vistas') ? [{ id: 'vistas', label: 'Vistas por rol', icon: <Eye /> }] : []),
        ...(puede('usuarios.accesos') ? [{ id: 'excepciones', label: 'Excepciones por persona', icon: <UserCog /> }] : []),
        ...(puede('usuarios.gestionar') ? [{ id: 'dispositivos', label: 'Dispositivos', icon: <Smartphone /> }] : []),
    ];
    const [{ tab: tabGuardada }, setVista] = useViewState('accesos-vista', { tab: 'funciones' as Tab });
    const tab: Tab | null = tabs.some((t) => t.id === tabGuardada) ? tabGuardada : ((tabs[0]?.id as Tab) ?? null);

    if (!cargado) return <LoadingState label="Cargando accesos…" />;

    return (
        <div className="w-full space-y-5">
            <ModuleHeader
                title="Accesos"
                description="El rol da los accesos por defecto; cada persona puede tener excepciones"
                icon={<KeyRound className="w-5 h-5" />}
                tabs={tabs}
                activeTabId={tab ?? undefined}
                onTabChange={(id) => setVista({ tab: id as Tab })}
            />
            {!tab && <EmptyState icon={<KeyRound />} title="Sin acceso" description="No tenés funciones de administración de accesos." />}
            {tab === 'funciones' && <FuncionesPorRol />}
            {tab === 'vistas' && (
                <Panel>
                    <ViewsSection />
                </Panel>
            )}
            {tab === 'excepciones' && <Excepciones />}
            {tab === 'dispositivos' && <Dispositivos />}
        </div>
    );
}

// ── Matriz de funciones por rol ─────────────────────────────────────────────

function FuncionesPorRol() {
    const [matriz, setMatriz] = useState<Matriz | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [cambios, setCambios] = useState<Map<string, boolean>>(new Map());
    const [busqueda, setBusqueda] = useState('');
    const [soloAjustadas, setSoloAjustadas] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const cargarAccesos = useAccessStore((s) => s.cargar);

    const cargar = useCallback(async () => {
        try {
            setMatriz(await api<Matriz>('/api/accesos/roles'));
            setCambios(new Map());
        } catch (e: any) {
            setError(e.message || 'No se pudo cargar');
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const ajuste = useMemo(() => new Map((matriz?.ajustes ?? []).map((a) => [`${a.rol}|${a.funcionId}`, a])), [matriz]);

    if (error) return <ErrorState title="No se pudieron cargar las funciones por rol" description={error} />;
    if (!matriz) return <LoadingState label="Cargando funciones…" />;

    const guardado = (f: FuncionMatriz, rol: string) => ajuste.get(`${rol}|${f.id}`)?.permitido ?? f.porDefecto[rol];
    const valor = (f: FuncionMatriz, rol: string) => cambios.get(`${rol}|${f.id}`) ?? guardado(f, rol);
    const fija = (f: FuncionMatriz, rol: string) => rol === 'admin' && matriz.fijasAdmin.includes(f.id);
    const alternar = (f: FuncionMatriz, rol: string) => {
        const k = `${rol}|${f.id}`;
        const nuevo = !valor(f, rol);
        setCambios((prev) => {
            const n = new Map(prev);
            if (nuevo === guardado(f, rol)) n.delete(k);
            else n.set(k, nuevo);
            return n;
        });
    };
    const restablecer = (f: FuncionMatriz) => {
        setCambios((prev) => {
            const n = new Map(prev);
            for (const rol of matriz.roles) {
                if (fija(f, rol)) continue;
                const k = `${rol}|${f.id}`;
                if (f.porDefecto[rol] === guardado(f, rol)) n.delete(k);
                else n.set(k, f.porDefecto[rol]);
            }
            return n;
        });
    };

    const guardar = async () => {
        setGuardando(true);
        try {
            const lista = Array.from(cambios.entries()).map(([k, permitido]) => {
                const [rol, funcionId] = k.split('|');
                return { rol, funcionId, permitido };
            });
            const r = await api<{ cambiados: number }>('/api/accesos/roles', { method: 'PUT', json: { cambios: lista } });
            showToast(r.cambiados === 1 ? '1 acceso cambiado' : `${r.cambiados} accesos cambiados`);
            await cargar();
            // La sesión propia también toma los cambios (si afectan a su rol)
            const u = useAccessStore.getState();
            if (u.userId) await cargarAccesos({ id: u.userId, role: u.role });
        } catch (e: any) {
            showToast(e.message || 'No se pudo guardar', 'error');
        } finally {
            setGuardando(false);
        }
    };

    const q = normalize(busqueda.trim());
    const grupos = matriz.grupos
        .map((g) => ({
            ...g,
            funciones: g.funciones.filter(
                (f) =>
                    (!q || normalize(`${g.grupo} ${f.label} ${f.description}`).includes(q)) &&
                    (!soloAjustadas || matriz.roles.some((r) => valor(f, r) !== f.porDefecto[r]))
            ),
        }))
        .filter((g) => g.funciones.length > 0);
    const totalAjustes = matriz.ajustes.length;

    return (
        <div className="space-y-3">
            {!matriz.disponible && (
                <p className="text-sm text-danger-700 dark:text-danger-300">Falta aplicar la migración de funciones por rol: por ahora rigen los roles del código.</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-80">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                    <input type="search" className="input !pl-9" placeholder="Buscar función…" aria-label="Buscar función" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                </div>
                <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-border bg-card text-[13px] cursor-pointer select-none">
                    <input type="checkbox" className="accent-primary" checked={soloAjustadas} onChange={(e) => setSoloAjustadas(e.target.checked)} />
                    Solo las cambiadas respecto del original ({totalAjustes})
                </label>
                <span className="flex-1" />
                {!matriz.editable && <Badge tone="neutral">Solo lectura: cambiar la matriz requiere "Administrar funciones por rol"</Badge>}
            </div>

            <div className="rounded-xl border border-border bg-card overflow-x-auto">
                <table className="w-full text-left">
                    <thead>
                        <tr>
                            <th scope="col">Función</th>
                            {matriz.roles.map((r) => (
                                <th key={r} scope="col" className="text-center w-28">{ROL_LABEL[r] ?? r}</th>
                            ))}
                            <th scope="col" className="w-10"><span className="sr-only">Restablecer</span></th>
                        </tr>
                    </thead>
                    {grupos.map((g) => (
                        <tbody key={g.grupo}>
                            <tr>
                                <td colSpan={matriz.roles.length + 2} className="bg-surface-sunken text-xs font-semibold text-muted-foreground uppercase tracking-wide">{g.grupo}</td>
                            </tr>
                            {g.funciones.map((f) => {
                                const distinta = matriz.roles.some((r) => valor(f, r) !== f.porDefecto[r]);
                                return (
                                    <tr key={f.id}>
                                        <td>
                                            <span className="block text-[13px] font-medium text-foreground">{f.label}</span>
                                            <span className="block text-xs text-muted-foreground">{f.description}</span>
                                        </td>
                                        {matriz.roles.map((r) => {
                                            const v = valor(f, r);
                                            const cambiada = v !== f.porDefecto[r];
                                            const pendiente = cambios.has(`${r}|${f.id}`);
                                            const a = ajuste.get(`${r}|${f.id}`);
                                            return (
                                                <td key={r} className={cn('text-center', pendiente && 'bg-warning-50 dark:bg-warning-950/30')}>
                                                    <input
                                                        type="checkbox"
                                                        className="w-4 h-4 accent-primary disabled:opacity-50"
                                                        aria-label={`${f.label}: ${ROL_LABEL[r] ?? r}`}
                                                        checked={v}
                                                        disabled={!matriz.editable || fija(f, r)}
                                                        title={
                                                            fija(f, r)
                                                                ? 'El administrador siempre administra los accesos'
                                                                : cambiada
                                                                  ? `Original: ${f.porDefecto[r] ? 'sí' : 'no'}${a?.actualizadoPorNombre ? ` · cambió ${a.actualizadoPorNombre}` : ''}`
                                                                  : undefined
                                                        }
                                                        onChange={() => alternar(f, r)}
                                                    />
                                                    {cambiada && <span className="block text-[11px] leading-tight text-warning-700 dark:text-warning-300">cambiado</span>}
                                                </td>
                                            );
                                        })}
                                        <td>
                                            {matriz.editable && distinta && (
                                                <button type="button" className="btn btn-ghost btn-sm" title="Volver a lo original" aria-label={`Restablecer ${f.label}`} onClick={() => restablecer(f)}>
                                                    <RotateCcw aria-hidden="true" />
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    ))}
                </table>
            </div>

            {cambios.size > 0 && (
                <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-warning-200 dark:border-warning-900 bg-card px-4 py-3 shadow-lg">
                    <span className="text-[13px] text-foreground flex-1">{cambios.size === 1 ? '1 cambio sin guardar' : `${cambios.size} cambios sin guardar`}. Rigen para todas las personas de ese rol (salvo sus excepciones), en menos de un minuto.</span>
                    <Button variant="ghost" onClick={() => setCambios(new Map())} disabled={guardando}>Descartar</Button>
                    <Button icon={<Save />} onClick={guardar} isLoading={guardando}>Guardar</Button>
                </div>
            )}
        </div>
    );
}

// ── Excepciones por persona ─────────────────────────────────────────────────

interface PersonaExcepciones {
    operator: { id: string; nombreCompleto: string; role: string; activo: boolean };
    permisos: { clave: string; efecto: string; otorgadoPorNombre: string | null; createdAt: string }[];
}

function nombreClave(clave: string): string {
    const p = parseClave(clave);
    if (!p) return clave;
    if (p.tipo === 'funcion') return getFuncion(p.id)?.label ?? p.id;
    return `Pantalla: ${DEFAULT_VIEWS.find((v) => v.key === p.id)?.label ?? p.id}`;
}

function Excepciones() {
    const [personas, setPersonas] = useState<PersonaExcepciones[] | null>(null);
    const [todas, setTodas] = useState<{ id: string; nombreCompleto: string; role: string }[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [editando, setEditando] = useState<{ id: string; nombreCompleto: string; role: string } | null>(null);
    const [otra, setOtra] = useState('');
    const userId = useAccessStore((s) => s.userId);

    const cargar = useCallback(async () => {
        try {
            const [r, ops] = await Promise.all([
                api<{ personas: PersonaExcepciones[] }>('/api/accesos/excepciones'),
                api<any[]>('/api/operators').catch(() => []),
            ]);
            setPersonas(r.personas);
            setTodas((Array.isArray(ops) ? ops : []).filter((o) => o.activo).map((o) => ({ id: o.id, nombreCompleto: o.nombreCompleto, role: o.role })).sort((a, b) => a.nombreCompleto.localeCompare(b.nombreCompleto, 'es')));
        } catch (e: any) {
            setError(e.message || 'No se pudo cargar');
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    if (error) return <ErrorState title="No se pudieron cargar las excepciones" description={error} />;
    if (!personas) return <LoadingState label="Cargando excepciones…" />;

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <select className="input h-9 w-full sm:w-72" aria-label="Elegir persona para agregar excepciones" value={otra} onChange={(e) => setOtra(e.target.value)}>
                    <option value="">Agregar excepciones a…</option>
                    {todas.map((o) => <option key={o.id} value={o.id}>{o.nombreCompleto} ({ROL_LABEL[o.role] ?? o.role})</option>)}
                </select>
                <Button variant="secondary" size="sm" disabled={!otra} onClick={() => { const o = todas.find((x) => x.id === otra); if (o) setEditando(o); }}>
                    Editar accesos
                </Button>
            </div>
            {personas.length === 0 ? (
                <EmptyState icon={<UserCog />} title="Nadie tiene excepciones" description="Todas las personas tienen exactamente lo que da su rol." />
            ) : (
                <Panel padded={false}>
                    <ul className="divide-y divide-border">
                        {personas.map((p) => {
                            const permitidas = p.permisos.filter((x) => x.efecto === 'permitir');
                            const denegadas = p.permisos.filter((x) => x.efecto === 'denegar');
                            return (
                                <li key={p.operator.id} className="px-4 py-3 space-y-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Link href={`/personas/${p.operator.id}?tab=accesos&desde=%2Faccesos`} className="text-[13px] font-medium text-foreground hover:underline">{p.operator.nombreCompleto}</Link>
                                        <Badge tone="neutral">{ROL_LABEL[p.operator.role] ?? p.operator.role}</Badge>
                                        {!p.operator.activo && <Badge tone="neutral">Inactivo</Badge>}
                                        <span className="flex-1" />
                                        <Button variant="ghost" size="sm" icon={<UserCog />} onClick={() => setEditando({ id: p.operator.id, nombreCompleto: p.operator.nombreCompleto, role: p.operator.role })}>
                                            Editar
                                        </Button>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {permitidas.map((x) => <span key={x.clave} title={x.otorgadoPorNombre ? `Otorgó ${x.otorgadoPorNombre}` : undefined}><Badge tone="success">+ {nombreClave(x.clave)}</Badge></span>)}
                                        {denegadas.map((x) => <span key={x.clave} title={x.otorgadoPorNombre ? `Quitó ${x.otorgadoPorNombre}` : undefined}><Badge tone="danger">− {nombreClave(x.clave)}</Badge></span>)}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </Panel>
            )}
            <AccesosDialog
                operator={editando}
                currentUserId={userId ?? undefined}
                onClose={() => { setEditando(null); setOtra(''); cargar(); }}
            />
        </div>
    );
}

// ── Dispositivos (E13) ──────────────────────────────────────────────────────

const PALABRA_CONFIRMACION = 'RESETEAR';

/**
 * Liberar el dispositivo de fichado de todas las personas. Antes era un botón en el encabezado de Usuarios; es una
 * acción masiva y riesgosa (todos vuelven a validar su teléfono al fichar), así que pide escribir la confirmación. El
 * reseteo de una sola persona sigue en su edición.
 */
function Dispositivos() {
    const [personas, setPersonas] = useState<{ total: number; conDispositivo: number } | null>(null);
    const [abierto, setAbierto] = useState(false);
    const [texto, setTexto] = useState('');
    const [enviando, setEnviando] = useState(false);

    const cargar = useCallback(async () => {
        try {
            const ops = await api<any[]>('/api/operators');
            const activos = (Array.isArray(ops) ? ops : []).filter((o) => o.activo);
            setPersonas({ total: activos.length, conDispositivo: activos.filter((o) => !!o.primaryDeviceId).length });
        } catch {
            setPersonas({ total: 0, conDispositivo: 0 });
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const resetear = async () => {
        setEnviando(true);
        try {
            await api('/api/operators/reset-devices', { method: 'POST' });
            showToast('Se liberaron los dispositivos de todas las personas');
            setAbierto(false);
            setTexto('');
            cargar();
        } catch (e: any) {
            showToast(e.message || 'No se pudieron resetear los dispositivos', 'error');
        } finally {
            setEnviando(false);
        }
    };

    return (
        <Panel title="Dispositivos de fichado" description="Cada persona ficha desde el teléfono que validó la primera vez">
            <div className="space-y-3">
                <p className="text-sm text-foreground">
                    {personas
                        ? `${personas.conDispositivo} de ${personas.total} personas activas tienen un dispositivo validado.`
                        : 'Contando dispositivos…'}
                </p>
                <p className="text-sm text-muted-foreground">
                    Para liberar el teléfono de una sola persona (cambio de equipo, pérdida), usá "Resetear" en su edición, en Usuarios y accesos.
                    Liberar todos obliga a cada persona a validar de nuevo su teléfono la próxima vez que ficha.
                </p>
                <Button variant="danger" icon={<Smartphone />} onClick={() => setAbierto(true)}>
                    Liberar los dispositivos de todos
                </Button>
            </div>
            <Dialog
                open={abierto}
                onClose={() => { if (!enviando) { setAbierto(false); setTexto(''); } }}
                size="sm"
                title="¿Liberar los dispositivos de todos?"
                description="Cada persona va a tener que validar de nuevo su teléfono la próxima vez que fiche. Queda registrado en Auditoría."
                footer={
                    <>
                        <Button variant="secondary" onClick={() => { setAbierto(false); setTexto(''); }} disabled={enviando}>Cancelar</Button>
                        <Button variant="danger" onClick={resetear} isLoading={enviando} disabled={texto.trim().toUpperCase() !== PALABRA_CONFIRMACION}>
                            Liberar todos
                        </Button>
                    </>
                }
            >
                <Input label={`Escribí ${PALABRA_CONFIRMACION} para confirmar`} value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off" />
            </Dialog>
        </Panel>
    );
}
