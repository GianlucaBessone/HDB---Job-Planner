'use client';

/**
 * Editor de un dataset en página propia (`/datasets/nuevo`, `/datasets/[id]`).
 *
 * - **Consulta**: panel de datos (tablas, columnas y variables del diccionario) | editor SQL con validación en vivo
 *   y autocompletado (o el constructor visual) y el resultado de la prueba | propiedades del dataset.
 * - **Programación**: cuándo se ejecuta solo (`EditorProgramacion`).
 *
 * Ctrl+Enter prueba, Ctrl+S guarda. Con cambios sin guardar, salir pide confirmación. Quien solo tiene
 * `datasets.usar` lo ve en modo lectura (puede probar la consulta, no cambiarla).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CalendarClock, CheckCircle2, Code2, Database, PanelLeftClose, PanelLeftOpen, Play, Save, Workflow } from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import { Button, ErrorState, Field, Input, LoadingState, Select, SegmentedControl, Spinner, Switch, Textarea, useConfirmar } from '@/components/ui';
import PersonaSelect from '@/components/ui/PersonaSelect';
import { showToast } from '@/components/Toast';
import { cn } from '@/lib/cn';
import { useAcceso } from '@/lib/store/useAccessStore';
import { useHistoryStore } from '@/lib/store/useHistoryStore';
import { tomarBorradorDataset, type BorradorDataset } from '@/lib/datos/borradorDataset';
import { construirSQLDesdeVisual, type DefinicionVisual } from '@/lib/datos/consultaVisual';
import { describirProgramacion, errorProgramacion, programacionDeDataset, proximaEjecucion, type Programacion } from '@/lib/datos/programacion';
import { tipoLegible } from '@/lib/datos/diccionarioSQL';
import type { ProblemaSQL, RevisionSQL } from '@/lib/datos/validarEditor';
import type { VariableDefinicion } from '@/lib/datos/variables';
import { ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import { errorDeRespuesta, type CategoriaDataset, type Operador } from '../tipos';
import type { EditorSQLHandle, TablaEsquema } from './EditorSQL';
import EditorProgramacion, { type ValorProgramacion } from './EditorProgramacion';
import PanelDatos, { VARIABLES_SISTEMA, type TablaDatos } from './PanelDatos';
import Resultados, { type ErrorPrueba, type ResultadoPrueba } from './Resultados';
import VisualBuilder from '../VisualBuilder';

// CodeMirror solo en el navegador (y en su propio fragmento: no carga en el listado).
const EditorSQL = dynamic(() => import('./EditorSQL'), {
    ssr: false,
    loading: () => <div className="flex h-full items-center justify-center"><Spinner className="h-5 w-5" /></div>,
});

type Pestana = 'consulta' | 'programacion';

interface Formulario {
    nombre: string;
    descripcion: string;
    categoriaId: string;
    responsableId: string;
    habilitado: boolean;
    modoConsulta: 'SQL' | 'Visual';
    consultaSQL: string;
    definicionVisual: any;
    variables: VariableDefinicion[];
    timeoutSegundos: number;
    limiteRegistros: number;
    programacion: Programacion | null;
    programacionActiva: boolean;
    zonaHoraria: string;
}

interface Meta {
    id: string;
    codigoDataset: string;
    estado: string;
    kpis: number;
    graficos: number;
}

const VISUAL_VACIA = { tablas: [], relaciones: [], campos: [], filtros: [], agrupaciones: [], ordenamiento: [] };

function formularioDesde(d: any | null): Formulario {
    return {
        nombre: d?.nombre ?? '',
        descripcion: d?.descripcion ?? '',
        categoriaId: d?.categoriaId ?? '',
        responsableId: d?.responsableId ?? '',
        habilitado: d?.habilitado !== false,
        modoConsulta: d?.modoConsulta === 'Visual' ? 'Visual' : 'SQL',
        consultaSQL: d?.consultaSQL ?? '',
        definicionVisual: d?.definicionVisual ?? VISUAL_VACIA,
        variables: Array.isArray(d?.variables) ? d.variables : [],
        timeoutSegundos: d?.timeoutSegundos ?? 30,
        limiteRegistros: d?.limiteRegistros ?? 10000,
        programacion: d ? programacionDeDataset(d) : null,
        programacionActiva: d?.programacionActiva !== false,
        zonaHoraria: d?.zonaHoraria || ZONA_HORARIA_PREDETERMINADA,
    };
}

const huella = (f: Formulario) => JSON.stringify(f);

interface Props {
    /** Editar un dataset existente. Sin id, es uno nuevo. */
    datasetId?: string;
}

export default function EditorDataset({ datasetId }: Props) {
    const router = useRouter();
    const pathname = usePathname();
    const setTituloRuta = useHistoryStore(s => s.setTitle);
    const acceso = useAcceso();
    const puedeGestionar = acceso.puede('datasets.gestionar');
    const soloLectura = acceso.cargado && !puedeGestionar;
    const [confirmar, dialogoConfirmar] = useConfirmar();

    const [form, setForm] = useState<Formulario>(() => formularioDesde(null));
    const [original, setOriginal] = useState<string>(() => huella(formularioDesde(null)));
    const [meta, setMeta] = useState<Meta | null>(null);
    // La miga de pan muestra el código del dataset (o "Nuevo"), no su id interno.
    const codigoMeta = meta?.codigoDataset;
    useEffect(() => {
        if (pathname) setTituloRuta(pathname, codigoMeta ?? (datasetId ? 'Dataset' : 'Nuevo'));
    }, [pathname, codigoMeta, datasetId, setTituloRuta]);
    const [cargando, setCargando] = useState(true);
    const [errorCarga, setErrorCarga] = useState<string | null>(null);
    const [pestana, setPestana] = useState<Pestana>('consulta');
    const [guardando, setGuardando] = useState(false);
    const [panelDatos, setPanelDatos] = useState(true);

    const [categorias, setCategorias] = useState<CategoriaDataset[]>([]);
    const [operadores, setOperadores] = useState<Operador[]>([]);
    const [diccionario, setDiccionario] = useState<any[]>([]);
    const [cargandoDiccionario, setCargandoDiccionario] = useState(true);
    const [errorDiccionario, setErrorDiccionario] = useState<string | null>(null);

    const [revision, setRevision] = useState<{ texto: string; resultado: RevisionSQL } | null>(null);
    const [validando, setValidando] = useState(false);
    const [resultado, setResultado] = useState<ResultadoPrueba | null>(null);
    const [errorPrueba, setErrorPrueba] = useState<ErrorPrueba | null>(null);
    const [probando, setProbando] = useState(false);
    const [limitePrueba, setLimitePrueba] = useState(10);

    const editor = useRef<EditorSQLHandle>(null);
    const sucio = !cargando && !errorCarga && huella(form) !== original;
    const cambiar = useCallback(<K extends keyof Formulario>(campo: K, valor: Formulario[K]) => setForm(f => ({ ...f, [campo]: valor })), []);

    // ── Carga ──────────────────────────────────────────────────────────────
    // "?duplicar=" y "?borrador=1" se leen una sola vez por montaje (el borrador se consume al leerlo y la URL se
    // limpia): así una segunda carga, como la doble ejecución de efectos de React en desarrollo, no los pierde.
    const origenURL = useRef<{ duplicar: string | null; borrador: BorradorDataset | null } | null>(null);
    useEffect(() => {
        let vivo = true;
        const cargar = async () => {
            setCargando(true);
            setErrorCarga(null);
            try {
                if (!origenURL.current) {
                    const params = new URLSearchParams(window.location.search);
                    origenURL.current = {
                        duplicar: datasetId ? null : params.get('duplicar'),
                        borrador: !datasetId && params.get('borrador') === '1' ? tomarBorradorDataset() : null,
                    };
                    if (!datasetId && (params.has('duplicar') || params.has('borrador'))) window.history.replaceState(null, '', window.location.pathname);
                }
                const { duplicar, borrador } = origenURL.current;
                const idOrigen = datasetId ?? duplicar;
                let datos: any = null;
                if (idOrigen) {
                    const res = await fetch(`/api/datasets/${idOrigen}`);
                    if (!res.ok) throw new Error(await errorDeRespuesta(res, 'No se pudo abrir el dataset'));
                    datos = await res.json();
                }
                if (!vivo) return;
                if (datasetId && datos) {
                    setMeta({
                        id: datos.id,
                        codigoDataset: datos.codigoDataset,
                        estado: datos.estado,
                        kpis: datos.kpisAsociados?.length ?? 0,
                        graficos: datos.graficosAsociados?.length ?? 0,
                    });
                }
                let inicial = formularioDesde(datos);
                if (!datasetId && datos) inicial = { ...inicial, nombre: `${datos.nombre} (copia)` };
                if (borrador) inicial = { ...inicial, nombre: borrador.nombre, descripcion: borrador.descripcion, modoConsulta: 'SQL', consultaSQL: borrador.consultaSQL };
                setForm(inicial);
                // Un duplicado o un borrador ya son cambios sin guardar.
                setOriginal(datasetId ? huella(inicial) : huella(formularioDesde(null)));
            } catch (e) {
                if (vivo) setErrorCarga(e instanceof Error ? e.message : 'No se pudo abrir el dataset');
            } finally {
                if (vivo) setCargando(false);
            }
        };
        cargar();
        return () => { vivo = false; };
    }, [datasetId]);

    useEffect(() => {
        fetch('/api/datasets/categorias').then(r => (r.ok ? r.json() : [])).then(setCategorias).catch(() => setCategorias([]));
        fetch('/api/operators')
            .then(r => (r.ok ? r.json() : []))
            .then((lista: Operador[]) => setOperadores(lista.filter(o => o.activo !== false)))
            .catch(() => setOperadores([]));
        fetch('/api/diccionario-datos?incluirOcultas=false&incluirCampos=true')
            .then(async r => {
                if (r.status === 403) throw new Error('No tenés acceso al diccionario de datos: escribí los nombres a mano.');
                if (!r.ok) throw new Error('No se pudo cargar el diccionario.');
                return r.json();
            })
            .then((datos: any[]) => setDiccionario(
                // Las tablas y columnas protegidas no se pueden usar en datasets: no se ofrecen.
                (Array.isArray(datos) ? datos : [])
                    .filter(t => !t.protegida)
                    .map(t => ({ ...t, campos: (t.campos ?? []).filter((c: any) => !c.protegida) }))
            ))
            .catch(e => setErrorDiccionario(e.message))
            .finally(() => setCargandoDiccionario(false));
    }, []);

    const tablasDatos: TablaDatos[] = useMemo(() => diccionario.map(t => ({
        nombreTabla: t.nombreTabla,
        descripcion: t.descripcion ?? null,
        cantidadRegistros: t.cantidadRegistros ?? null,
        campos: (t.campos ?? []).map((c: any) => ({
            nombreCampo: c.nombreCampo,
            tipo: tipoLegible(c.tipoDato).texto,
            descripcion: c.descripcion ?? null,
            clave: c.esClavePrimaria ? 'PK' : c.esClaveForanea ? 'FK' : null,
        })),
    })), [diccionario]);
    const esquema: TablaEsquema[] = useMemo(() => tablasDatos.map(t => ({ nombreTabla: t.nombreTabla, campos: t.campos })), [tablasDatos]);
    const nombresVariables = useMemo(
        () => [...VARIABLES_SISTEMA.map(v => v.nombre), ...form.variables.filter(v => v.tipo === 'personalizada' && v.nombre).map(v => v.nombre)],
        [form.variables]
    );

    // ── Validación en vivo (solo SQL) ──────────────────────────────────────
    useEffect(() => {
        if (cargando || form.modoConsulta !== 'SQL') return;
        const texto = form.consultaSQL;
        if (!texto.trim()) { setRevision(null); return; }
        const control = new AbortController();
        const espera = setTimeout(async () => {
            setValidando(true);
            try {
                const res = await fetch('/api/datasets/validar', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ sql: texto, variables: form.variables, zonaHoraria: form.zonaHoraria }),
                    signal: control.signal,
                });
                if (res.ok) setRevision({ texto, resultado: await res.json() });
            } catch { /* cancelada o sin conexión: queda la revisión anterior */ }
            finally { if (!control.signal.aborted) setValidando(false); }
        }, 500);
        return () => { clearTimeout(espera); control.abort(); };
    }, [form.consultaSQL, form.variables, form.zonaHoraria, form.modoConsulta, cargando]);

    // Las marcas solo valen para el texto que se revisó (si se siguió escribiendo, se esperan las nuevas).
    const revisionActual = revision && revision.texto === form.consultaSQL ? revision.resultado : null;
    const problemas: ProblemaSQL[] = revisionActual?.problemas ?? [];

    // ── Probar ─────────────────────────────────────────────────────────────
    const probar = useCallback(async (opciones: { muestraTabla?: string; limite?: number } = {}) => {
        const visual = form.modoConsulta === 'Visual';
        if (!opciones.muestraTabla) {
            if (!visual && !form.consultaSQL.trim()) { showToast('Escribí una consulta para probarla', 'info'); return; }
            if (visual && !(form.definicionVisual?.campos?.length > 0)) { showToast('Elegí al menos un campo en el constructor', 'info'); return; }
        }
        setPestana('consulta');
        setProbando(true);
        setErrorPrueba(null);
        try {
            const res = await fetch('/api/datasets/test', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(opciones.muestraTabla
                    ? { muestraTabla: opciones.muestraTabla }
                    : {
                          sql: form.consultaSQL,
                          modoConsulta: form.modoConsulta,
                          definicionVisual: form.definicionVisual,
                          variables: form.variables,
                          zonaHoraria: form.zonaHoraria,
                          limite: opciones.limite ?? limitePrueba,
                      }),
            });
            const datos = await res.json().catch(() => ({}));
            if (!res.ok) {
                setResultado(null);
                setErrorPrueba({ mensaje: datos.error || 'No se pudo ejecutar la consulta', sugerencia: datos.sugerencia ?? null });
                return;
            }
            setResultado({ ...datos, origen: opciones.muestraTabla ? `Muestra de ${opciones.muestraTabla}` : 'Consulta' });
        } catch {
            setResultado(null);
            setErrorPrueba({ mensaje: 'No se pudo conectar con el servidor' });
        } finally {
            setProbando(false);
        }
    }, [form, limitePrueba]);

    // ── Guardar ────────────────────────────────────────────────────────────
    const errorProg = form.programacion ? errorProgramacion(form.programacion) : null;
    const motivoNoGuardar = useMemo(() => {
        if (!form.nombre.trim()) return 'Falta el nombre del dataset';
        if (form.modoConsulta === 'SQL' && !form.consultaSQL.trim()) return 'Falta la consulta';
        if (form.modoConsulta === 'Visual' && !(form.definicionVisual?.campos?.length > 0)) return 'Elegí al menos un campo en el constructor';
        if (revisionActual && !revisionActual.valido) return 'La consulta tiene errores';
        if (errorProg) return `Programación: ${errorProg}`;
        if (form.programacion && form.programacionActiva && !proximaEjecucion(form.programacion, form.zonaHoraria)) {
            return 'La programación no tiene ejecuciones futuras: revisá la fecha o pausala';
        }
        return null;
    }, [form, revisionActual, errorProg]);

    const guardar = useCallback(async () => {
        if (soloLectura || guardando) return;
        if (motivoNoGuardar) {
            showToast(motivoNoGuardar, 'error');
            if (motivoNoGuardar.startsWith('Programación') || motivoNoGuardar.startsWith('La programación')) setPestana('programacion');
            return;
        }
        setGuardando(true);
        try {
            const cuerpo = {
                nombre: form.nombre.trim(),
                descripcion: form.descripcion.trim() || null,
                categoriaId: form.categoriaId || null,
                responsableId: form.responsableId || null,
                habilitado: form.habilitado,
                modoConsulta: form.modoConsulta,
                consultaSQL: form.consultaSQL,
                definicionVisual: form.modoConsulta === 'Visual' ? form.definicionVisual : (meta ? undefined : null),
                variables: form.variables,
                timeoutSegundos: form.timeoutSegundos,
                limiteRegistros: form.limiteRegistros,
                programacion: form.programacion,
                programacionActiva: form.programacionActiva,
                zonaHoraria: form.zonaHoraria,
            };
            const res = await fetch(meta ? `/api/datasets/${meta.id}` : '/api/datasets', {
                method: meta ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cuerpo),
            });
            if (!res.ok) {
                showToast(await errorDeRespuesta(res, 'No se pudo guardar el dataset'), 'error');
                return;
            }
            const guardado = await res.json();
            if (meta) {
                const actualizado = formularioDesde(guardado);
                setForm(actualizado);
                setOriginal(huella(actualizado));
                setMeta(m => (m ? { ...m, estado: guardado.estado } : m));
                showToast('Cambios guardados', 'success');
            } else {
                setOriginal(huella(form));
                showToast(`Dataset ${guardado.codigoDataset} creado`, 'success');
                router.replace(`/datasets/${guardado.id}`);
            }
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
        } finally {
            setGuardando(false);
        }
    }, [form, meta, motivoNoGuardar, router, soloLectura, guardando]);

    // Atajos fuera del editor (dentro, los maneja CodeMirror y marca el evento).
    const atajos = useRef({ probar, guardar });
    atajos.current = { probar, guardar };
    useEffect(() => {
        const alPresionar = (e: KeyboardEvent) => {
            if (e.defaultPrevented || !(e.ctrlKey || e.metaKey)) return;
            if (e.key === 'Enter') { e.preventDefault(); atajos.current.probar(); }
            else if (e.key === 's' || e.key === 'S') { e.preventDefault(); atajos.current.guardar(); }
        };
        window.addEventListener('keydown', alPresionar);
        return () => window.removeEventListener('keydown', alPresionar);
    }, []);

    // ── Cambios sin guardar ────────────────────────────────────────────────
    const sucioRef = useRef(sucio);
    sucioRef.current = sucio;
    useEffect(() => {
        const antesDeSalir = (e: BeforeUnloadEvent) => {
            if (!sucioRef.current) return;
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', antesDeSalir);
        return () => window.removeEventListener('beforeunload', antesDeSalir);
    }, []);

    const salir = useCallback(async (destino: string) => {
        if (sucioRef.current) {
            const ok = await confirmar({
                title: 'Hay cambios sin guardar',
                message: 'Si salís ahora, se pierden.',
                confirmLabel: 'Salir sin guardar',
                tone: 'warning',
            });
            if (!ok) return;
        }
        sucioRef.current = false;
        router.push(destino);
    }, [confirmar, router]);

    // Los enlaces de la aplicación (menú, buscador) también piden confirmación.
    useEffect(() => {
        const alHacerClic = (e: MouseEvent) => {
            if (!sucioRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
            const enlace = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
            if (!enlace || enlace.target === '_blank') return;
            const url = new URL(enlace.href, window.location.href);
            if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
            e.preventDefault();
            e.stopPropagation();
            salir(url.pathname + url.search);
        };
        document.addEventListener('click', alHacerClic, true);
        return () => document.removeEventListener('click', alHacerClic, true);
    }, [salir]);

    // ── Modo de consulta ───────────────────────────────────────────────────
    const cambiarModo = (modo: 'SQL' | 'Visual') => {
        if (soloLectura || modo === form.modoConsulta) return;
        if (modo === 'SQL') {
            // Lo armado en el constructor pasa al editor si este está vacío.
            let sql = form.consultaSQL;
            try {
                const def = form.definicionVisual as DefinicionVisual;
                if (!sql.trim() && def?.tablas?.length > 0 && def?.campos?.length > 0) sql = construirSQLDesdeVisual(def);
            } catch { /* definición incompleta: el editor queda como estaba */ }
            setForm(f => ({ ...f, modoConsulta: 'SQL', consultaSQL: sql }));
        } else {
            setForm(f => ({ ...f, modoConsulta: 'Visual' }));
        }
    };

    // ── Render ─────────────────────────────────────────────────────────────
    if (cargando) return <LoadingState className="min-h-[60vh]" />;
    if (errorCarga) {
        return (
            <div className="flex flex-col items-center">
                <ErrorState title="No se pudo abrir el dataset" description={errorCarga} />
                <Button variant="secondary" icon={<ArrowLeft />} onClick={() => router.push('/datasets')}>Volver a datasets</Button>
            </div>
        );
    }

    if (!meta && soloLectura) {
        return (
            <div className="flex flex-col items-center">
                <ErrorState title="No podés crear datasets" description="Crear y editar datasets requiere el permiso de gestión de datasets. Pedilo a un administrador." />
                <Button variant="secondary" icon={<ArrowLeft />} onClick={() => router.push('/datasets')}>Volver a datasets</Button>
            </div>
        );
    }

    const titulo = form.nombre.trim() || (meta ? meta.codigoDataset : 'Nuevo dataset');
    const descripcionEncabezado = meta
        ? `${meta.codigoDataset}${meta.kpis + meta.graficos > 0 ? ` · lo usan ${[meta.kpis && `${meta.kpis} KPI`, meta.graficos && `${meta.graficos} ${meta.graficos === 1 ? 'gráfico' : 'gráficos'}`].filter(Boolean).join(' y ')}` : ''}${soloLectura ? ' · solo lectura' : ''}`
        : 'Nuevo dataset: se guarda con el botón Guardar.';

    const errores = problemas.filter(p => p.severidad === 'error');
    const avisos = problemas.filter(p => p.severidad === 'aviso');

    return (
        <div className="flex flex-col gap-4">
            <ModuleHeader
                title={titulo}
                description={descripcionEncabezado}
                icon={<Database className="h-5 w-5" />}
                tabs={[
                    { id: 'consulta', label: 'Consulta', icon: <Code2 className="h-4 w-4" /> },
                    { id: 'programacion', label: 'Programación', icon: <CalendarClock className="h-4 w-4" /> },
                ]}
                activeTabId={pestana}
                onTabChange={id => setPestana(id as Pestana)}
                actions={[
                    { id: 'volver', label: 'Datasets', icon: <ArrowLeft className="h-4 w-4" />, onClick: () => salir('/datasets'), variant: 'ghost', hideLabelOnMobile: true },
                    { id: 'probar', label: probando ? 'Probando…' : 'Probar', icon: <Play className="h-4 w-4" />, onClick: () => probar(), variant: 'outline', disabled: probando },
                    ...(soloLectura ? [] : [{
                        id: 'guardar',
                        label: guardando ? 'Guardando…' : sucio || !meta ? 'Guardar' : 'Guardado',
                        icon: <Save className="h-4 w-4" />,
                        onClick: guardar,
                        variant: 'primary' as const,
                        disabled: guardando || (!!meta && !sucio),
                    }]),
                ]}
            />

            {pestana === 'programacion' ? (
                <section className="rounded-lg border border-border bg-card p-4 sm:p-5" aria-label="Programación">
                    <EditorProgramacion
                        valor={{ programacion: form.programacion, activa: form.programacionActiva, zonaHoraria: form.zonaHoraria }}
                        onChange={(v: ValorProgramacion) => setForm(f => ({ ...f, programacion: v.programacion, programacionActiva: v.activa, zonaHoraria: v.zonaHoraria }))}
                        soloLectura={soloLectura}
                    />
                    {!form.habilitado && form.programacion && (
                        <p className="mt-4 flex items-center gap-2 text-[13px] text-warning-700 dark:text-warning-300">
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" /> El dataset está desactivado: no se ejecuta hasta que lo actives en Propiedades.
                        </p>
                    )}
                </section>
            ) : (
                <div className={cn(
                    'grid gap-3 lg:h-[calc(100dvh-13.5rem)] lg:min-h-[620px]',
                    panelDatos ? 'lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_300px]' : 'lg:grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_300px]'
                )}>
                    {panelDatos && (
                        <aside aria-label="Datos disponibles" className="hidden min-h-0 overflow-hidden rounded-lg border border-border bg-card lg:block">
                            <PanelDatos
                                tablas={tablasDatos}
                                cargando={cargandoDiccionario}
                                error={errorDiccionario}
                                variables={form.variables}
                                soloLectura={soloLectura || form.modoConsulta !== 'SQL'}
                                onInsertar={t => editor.current?.insertar(t)}
                                onMuestra={tabla => probar({ muestraTabla: tabla })}
                            />
                        </aside>
                    )}

                    <div className="flex min-h-0 min-w-0 flex-col gap-3">
                        <section aria-label="Consulta" className="flex min-h-[300px] flex-[1_1_55%] flex-col overflow-hidden rounded-lg border border-border bg-card">
                            <div className="flex flex-wrap items-center gap-2 border-b border-border px-2.5 py-1.5">
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-icon btn-sm hidden lg:inline-flex"
                                    aria-label={panelDatos ? 'Ocultar el panel de datos' : 'Mostrar el panel de datos'}
                                    title={panelDatos ? 'Ocultar tablas y variables' : 'Mostrar tablas y variables'}
                                    onClick={() => setPanelDatos(v => !v)}
                                >
                                    {panelDatos ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
                                </button>
                                <SegmentedControl
                                    label="Modo de la consulta"
                                    value={form.modoConsulta}
                                    onChange={cambiarModo}
                                    options={[{ value: 'SQL', label: 'SQL', icon: <Code2 /> }, { value: 'Visual', label: 'Visual', icon: <Workflow /> }]}
                                />
                                <EstadoValidacion modo={form.modoConsulta} vacia={!form.consultaSQL.trim()} validando={validando || (!!form.consultaSQL.trim() && !revisionActual)} errores={errores.length} avisos={avisos.length} />
                                <span className="ml-auto hidden whitespace-nowrap text-[12px] text-muted-foreground 2xl:inline">Ctrl+Enter prueba · Ctrl+S guarda · Ctrl+Espacio sugiere</span>
                            </div>
                            <div className="min-h-0 flex-1 overflow-auto">
                                {form.modoConsulta === 'SQL' ? (
                                    <EditorSQL
                                        ref={editor}
                                        valor={form.consultaSQL}
                                        onChange={v => cambiar('consultaSQL', v)}
                                        esquema={esquema}
                                        variables={nombresVariables}
                                        problemas={problemas}
                                        soloLectura={soloLectura}
                                        onProbar={() => probar()}
                                        onGuardar={guardar}
                                    />
                                ) : (
                                    <div className="p-3">
                                        <p className="mb-2 text-[12px] text-muted-foreground">En modo visual, la consulta SQL se arma desde el constructor al guardar.</p>
                                        <VisualBuilder definicion={form.definicionVisual} onChange={(d: any) => cambiar('definicionVisual', d)} tablas={diccionario} />
                                    </div>
                                )}
                            </div>
                            {form.modoConsulta === 'SQL' && problemas.length > 0 && (
                                <ul aria-label="Problemas de la consulta" className="max-h-28 shrink-0 overflow-y-auto border-t border-border px-3 py-1.5 text-[12.5px]">
                                    {problemas.map((p, i) => (
                                        <li key={i} className={cn('flex items-start gap-1.5 py-0.5', p.severidad === 'error' ? 'text-danger-700 dark:text-danger-400' : 'text-warning-800 dark:text-warning-300')}>
                                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                            <span>{p.mensaje}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>

                        <section aria-label="Resultado de la prueba" className="flex min-h-[260px] flex-[1_1_45%] flex-col overflow-hidden rounded-lg border border-border bg-card">
                            <Resultados
                                resultado={resultado}
                                error={errorPrueba}
                                cargando={probando}
                                limite={limitePrueba}
                                onLimite={n => { setLimitePrueba(n); if (resultado && resultado.origen === 'Consulta') probar({ limite: n }); }}
                            />
                        </section>
                    </div>

                    <aside aria-label="Propiedades del dataset" className="min-h-0 overflow-y-auto rounded-lg border border-border bg-card lg:col-span-full xl:col-span-1">
                        <Propiedades
                            form={form}
                            cambiar={cambiar}
                            categorias={categorias}
                            operadores={operadores}
                            soloLectura={soloLectura}
                            onProgramacion={() => setPestana('programacion')}
                        />
                    </aside>
                </div>
            )}
            {dialogoConfirmar}
        </div>
    );
}

function EstadoValidacion({ modo, vacia, validando, errores, avisos }: { modo: string; vacia: boolean; validando: boolean; errores: number; avisos: number }) {
    if (modo !== 'SQL' || vacia) return null;
    if (validando) return <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground" aria-live="polite"><Spinner className="h-3 w-3" /> Revisando…</span>;
    if (errores > 0) return <span className="text-[12px] font-medium text-danger-700 dark:text-danger-400" aria-live="polite">{errores === 1 ? '1 error' : `${errores} errores`}</span>;
    return (
        <span className="inline-flex items-center gap-1 text-[12px] text-success-700 dark:text-success-400" aria-live="polite">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Consulta válida{avisos > 0 && <span className="text-warning-700 dark:text-warning-300"> · {avisos === 1 ? '1 aviso' : `${avisos} avisos`}</span>}
        </span>
    );
}

function Propiedades({ form, cambiar, categorias, operadores, soloLectura, onProgramacion }: {
    form: Formulario;
    cambiar: <K extends keyof Formulario>(campo: K, valor: Formulario[K]) => void;
    categorias: CategoriaDataset[];
    operadores: Operador[];
    soloLectura: boolean;
    onProgramacion: () => void;
}) {
    const opcionesCategoria = categorias.filter(c => c.activa || c.id === form.categoriaId);
    return (
        <div className="flex flex-col gap-3.5 p-4">
            <h2 className="text-[13px] font-semibold text-foreground">Propiedades</h2>
            <Input label="Nombre" required value={form.nombre} disabled={soloLectura} maxLength={200} onChange={e => cambiar('nombre', e.target.value)} placeholder="Ej.: Horas por operario del mes" />
            <Textarea label="Descripción" rows={3} value={form.descripcion} disabled={soloLectura} maxLength={5000} onChange={e => cambiar('descripcion', e.target.value)} placeholder="Qué devuelve y para qué se usa" />
            <Select label="Categoría" value={form.categoriaId} disabled={soloLectura} onChange={e => cambiar('categoriaId', e.target.value)}>
                <option value="">Sin categoría</option>
                {opcionesCategoria.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </Select>
            <Field label="Responsable" hint="Recibe los avisos de falla.">
                <PersonaSelect aria-label="Responsable" personas={operadores} value={form.responsableId} onChange={id => cambiar('responsableId', id)} placeholder="Sin responsable" size="md" disabled={soloLectura} allowClear />
            </Field>
            <div className="grid grid-cols-2 gap-2">
                <Input
                    label="Tiempo límite (s)" type="number" min={1} max={300} value={form.timeoutSegundos} disabled={soloLectura}
                    onChange={e => cambiar('timeoutSegundos', Math.max(1, Math.min(300, Number(e.target.value) || 30)))}
                />
                <Input
                    label="Máx. de filas" type="number" min={1} max={50000} value={form.limiteRegistros} disabled={soloLectura}
                    onChange={e => cambiar('limiteRegistros', Math.max(1, Math.min(50000, Number(e.target.value) || 10000)))}
                />
            </div>
            <Switch
                checked={form.habilitado}
                disabled={soloLectura}
                onChange={v => cambiar('habilitado', v)}
                label={form.habilitado ? 'Activo' : 'Desactivado'}
                hint={form.habilitado ? 'Se puede ejecutar y lo usan los KPI y gráficos.' : 'No se ejecuta (ni a mano ni programado).'}
            />
            <div className="border-t border-border pt-3 text-[13px]">
                <p className="text-muted-foreground">Programación</p>
                <button type="button" className="mt-0.5 text-left font-medium text-brand-700 hover:underline dark:text-brand-300" onClick={onProgramacion}>
                    {form.programacion ? `${describirProgramacion(form.programacion)}${form.programacionActiva ? '' : ' · pausada'}` : 'Manual · configurar'}
                </button>
            </div>
        </div>
    );
}
