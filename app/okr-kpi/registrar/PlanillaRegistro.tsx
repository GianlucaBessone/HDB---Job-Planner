'use client';

/**
 * Carga masiva de indicadores (fase 7): una planilla con todos los indicadores del mes elegido, para escribir los
 * valores de corrido y guardarlos juntos. Se mueve con Enter y las flechas, acepta una columna pegada desde Excel y
 * guarda un borrador en el navegador hasta que se guarda.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Check, ClipboardList, Database, RotateCcw, Save } from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import { showToast } from '@/components/Toast';
import { Badge, Button, EmptyState, ErrorState, EstadoCumplimiento, FilterBar, Skeleton, Tooltip, useConfirmar, useFiltros, type DefinicionFiltro } from '@/components/ui';
import { cn } from '@/lib/cn';
import { useAcceso } from '@/lib/store/useAccessStore';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { adornoValor, formatearValor, textoObjetivo } from '@/lib/okr/indicadores';
import { etiquetaCorta } from '@/lib/okr/periodos';
import { celdasPegadas, estadoCelda, MINIMO_OBSERVACION } from '@/lib/okr/planilla';
import type { FilaPlanilla, Planilla, ResultadoLote } from '@/lib/okr/tipos';
import { fechaCorta, fechaHora } from '../components/okr/formato';

/** Lo que escribió quien carga en una fila. `base` es el registro vigente que veía al empezar (null si no tenía). */
interface Celda {
    valor: string;
    obs: string;
    base: string | null;
}

type Actual = FilaPlanilla['actual'];

interface Borrador {
    fecha: string;
    celdas: Record<string, Celda>;
}

const PENDIENTES = 'pendientes';
const MIOS = 'mios';

/** El número como se escribe en la celda ("79,77"). */
const textoDeValor = (v: number) => String(v).replace('.', ',');

const claveBorrador = (usuario: string, mes: string) => `sgi:planilla-kpi:${usuario}:${mes}`;

function leerBorrador(usuario: string, mes: string): Borrador | null {
    try {
        const b = JSON.parse(localStorage.getItem(claveBorrador(usuario, mes)) ?? 'null');
        return b && typeof b === 'object' && b.celdas ? b : null;
    } catch {
        return null;
    }
}

function nuevaClave(): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** El estado de una fila con lo escrito, lo vigente y el último guardado. */
function analizarFila(fila: FilaPlanilla, actual: Actual, celda: Celda | undefined) {
    const k = fila.kpi;
    const original: Celda = { valor: actual ? textoDeValor(actual.valor) : '', obs: actual?.comentario ?? '', base: actual?.id ?? null };
    const c = celda ?? original;
    const modificada = !k.automatico && !!celda && (c.valor.trim() !== original.valor.trim() || c.obs.trim() !== original.obs.trim());
    const estado = estadoCelda(c.valor, c.obs, k);
    let error: string | null = null;
    if (modificada) {
        if (!c.valor.trim() && actual) error = 'Un valor registrado no se borra: escribí otro o tocá Esc.';
        else if (estado.error) error = estado.error;
        else if (estado.faltaObservacion) error = `No cumple el objetivo: contá por qué en Observaciones (al menos ${MINIMO_OBSERVACION} caracteres).`;
    }
    // Otra persona registró el período después de que se empezó a escribir: hay que confirmar el reemplazo.
    const conflicto = modificada && c.base !== (actual?.id ?? null) && !!actual;
    const vacia = modificada && !c.valor.trim() && !actual;
    const lista = modificada && !vacia && !error && !conflicto && estado.valor !== null;
    const valorMostrado = modificada ? estado.valor : actual?.valor ?? null;
    return { original, celda: c, modificada: modificada && !vacia, estado, error, conflicto, lista, valorMostrado };
}

export default function PlanillaRegistro() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const acceso = useAcceso();
    const puedeGestionar = acceso.puede('okr.gestionar');
    const [confirmar, dialogo] = useConfirmar();

    const [usuario, setUsuario] = useState<{ id: string; nombreCompleto?: string } | null>(null);
    useEffect(() => {
        try {
            const u = JSON.parse(localStorage.getItem('currentUser') ?? 'null');
            if (u?.id) setUsuario(u);
            else router.replace('/');
        } catch {
            router.replace('/');
        }
    }, [router]);

    const [mes, setMes] = useState<string | null>(searchParams.get('mes'));
    const [planilla, setPlanilla] = useState<Planilla | null>(null);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [celdas, setCeldas] = useState<Record<string, Celda>>({});
    const [actuales, setActuales] = useState<Record<string, Actual>>({});
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [guardadas, setGuardadas] = useState<Set<string>>(new Set());
    const [recuperado, setRecuperado] = useState<{ cantidad: number; fecha: string } | null>(null);
    const [guardando, setGuardando] = useState(false);

    const filtros = useFiltros('planilla-kpi');
    const tabla = useRef<HTMLTableElement>(null);

    // Desde el aviso de Inicio (`?mios=1`): los indicadores a cargo de la persona.
    const desdeInicio = searchParams.get('mios') === '1';
    useEffect(() => {
        if (desdeInicio) filtros.setValor(MIOS, ['si']);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [desdeInicio]);

    // ── Carga ───────────────────────────────────────────────────────────
    const cargar = useCallback(async (m: string | null) => {
        setCargando(true);
        setError(null);
        try {
            const r = await fetch(`/api/okr-kpi/registros/planilla${m ? `?mes=${m}` : ''}`);
            const d = await r.json().catch(() => null);
            if (!r.ok) throw new Error(d?.error ?? 'No se pudo armar la planilla');
            const p = d as Planilla;
            setPlanilla(p);
            setActuales({});
            setErrores({});
            setGuardadas(new Set());
            if (!m) setMes(p.mes);
            return p;
        } catch (e: any) {
            setError(e?.message ?? 'No se pudo armar la planilla');
            return null;
        } finally {
            setCargando(false);
        }
    }, []);

    // Al cargar (o cambiar de mes) se recupera el borrador de ese mes.
    useEffect(() => {
        if (!usuario || !puedeGestionar) return;
        let vigente = true;
        cargar(mes).then(p => {
            if (!vigente || !p) return;
            const b = leerBorrador(usuario.id, p.mes);
            const claves = new Set(p.filas.filter(f => !f.kpi.automatico).map(f => f.clave));
            const recuperadas: Record<string, Celda> = {};
            if (b) for (const [clave, c] of Object.entries(b.celdas)) if (claves.has(clave)) recuperadas[clave] = c;
            setCeldas(recuperadas);
            const n = Object.keys(recuperadas).length;
            setRecuperado(n > 0 && b ? { cantidad: n, fecha: b.fecha } : null);
        });
        return () => {
            vigente = false;
        };
    }, [usuario, puedeGestionar, mes, cargar]);

    // ── Filas ───────────────────────────────────────────────────────────
    const filas = useMemo(
        () =>
            (planilla?.filas ?? []).map(f => {
                const actual = f.clave in actuales ? actuales[f.clave] : f.actual;
                const a = analizarFila(f, actual, celdas[f.clave]);
                const errorServidor = errores[f.clave] ?? null;
                // Lo que rechazó el servidor no se vuelve a mandar hasta que se corrija.
                return { fila: f, actual, ...a, lista: a.lista && !errorServidor, errorServidor, guardada: guardadas.has(f.clave) };
            }),
        [planilla, actuales, celdas, errores, guardadas]
    );
    type FilaVista = (typeof filas)[number];

    // El borrador: solo las filas modificadas; se borra al guardarlas o descartarlas.
    useEffect(() => {
        if (!usuario || !planilla) return;
        const modificadas = Object.fromEntries(filas.filter(f => f.modificada).map(f => [f.fila.clave, f.celda]));
        const clave = claveBorrador(usuario.id, planilla.mes);
        if (Object.keys(modificadas).length === 0) localStorage.removeItem(clave);
        else localStorage.setItem(clave, JSON.stringify({ fecha: new Date().toISOString(), celdas: modificadas } satisfies Borrador));
    }, [filas, usuario, planilla]);

    const pendiente = (f: FilaVista) => !f.fila.kpi.automatico && !f.actual;

    const definiciones: DefinicionFiltro[] = useMemo(() => {
        const unicos = new Map<string, FilaPlanilla['kpi']>();
        for (const { fila } of filas) unicos.set(fila.kpi.id, fila.kpi);
        const kpis = Array.from(unicos.values());
        const nombres = (get: (k: FilaPlanilla['kpi']) => { id: string; nombre: string } | null) => new Map(kpis.map(get).filter(Boolean).map(x => [x!.id, x!.nombre]));
        const areasN = nombres(k => k.area);
        const categoriasN = nombres(k => k.categoria);
        const okrN = new Map(kpis.filter(k => k.okr).map(k => [k.okr!.id, `${k.okr!.codigoOkr} ${k.okr!.nombre}`]));
        const personasN = new Map(kpis.filter(k => k.responsableCarga).map(k => [k.responsableCarga!.id, k.responsableCarga!.nombreCompleto]));
        const mios = usuario ? filas.filter(f => f.fila.kpi.responsableCarga?.id === usuario.id).length : 0;
        return [
            { id: 'area', etiqueta: 'Área', opciones: opcionesDesde(kpis, k => k.area?.id ?? '', id => (id ? areasN.get(id) ?? 'Área' : 'Sin área')) },
            { id: 'responsable', etiqueta: 'Responsable', opciones: opcionesDesde(kpis, k => k.responsableCarga?.id ?? '', id => (id ? personasN.get(id) ?? id : 'Sin asignar')) },
            { id: 'categoria', etiqueta: 'Categoría', opciones: opcionesDesde(kpis, k => k.categoria?.id ?? '', id => (id ? categoriasN.get(id) ?? 'Categoría' : 'Sin categoría')) },
            { id: 'okr', etiqueta: 'Objetivo', opciones: opcionesDesde(kpis, k => k.okr?.id ?? '', id => (id ? okrN.get(id) ?? 'Objetivo' : 'Sin objetivo')) },
            { id: PENDIENTES, etiqueta: 'Carga', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Sin cargar', cantidad: filas.filter(pendiente).length }] },
            ...(mios > 0 ? [{ id: MIOS, etiqueta: 'Míos', multiple: false, opciones: [{ valor: 'si', etiqueta: 'Mis indicadores', cantidad: mios }] }] : []),
        ];
    }, [filas, usuario]);

    const visibles = useMemo(() => {
        const v = filtros.valores;
        return filas.filter(f => {
            const k = f.fila.kpi;
            return (
                coincideBusqueda(filtros.busqueda, [k.codigoKpi, k.nombre, k.area?.nombre, k.categoria?.nombre, k.okr?.codigoOkr, k.okr?.nombre, k.responsableCarga?.nombreCompleto]) &&
                coincideFiltro(v.area, k.area?.id ?? '') &&
                coincideFiltro(v.responsable, k.responsableCarga?.id ?? '') &&
                coincideFiltro(v.categoria, k.categoria?.id ?? '') &&
                coincideFiltro(v.okr, k.okr?.id ?? '') &&
                // Lo guardado en esta sesión sigue a la vista, para ver que quedó.
                (!(v[PENDIENTES]?.length) || pendiente(f) || f.guardada || f.modificada) &&
                (!(v[MIOS]?.length) || (!!usuario && k.responsableCarga?.id === usuario.id))
            );
        });
    }, [filas, filtros.busqueda, filtros.valores, usuario]);

    // Agrupadas por área, en el orden del servidor (código e indicador, del período más viejo al más reciente).
    const grupos = useMemo(() => {
        const mapa = new Map<string, { nombre: string; filas: FilaVista[] }>();
        for (const f of visibles) {
            const id = f.fila.kpi.area?.id ?? '';
            const g = mapa.get(id) ?? { nombre: f.fila.kpi.area?.nombre ?? 'Sin área', filas: [] };
            g.filas.push(f);
            mapa.set(id, g);
        }
        return Array.from(mapa.entries())
            .sort(([a, x], [b, y]) => (a === '' ? 1 : b === '' ? -1 : x.nombre.localeCompare(y.nombre, 'es')))
            .map(([id, g]) => ({ id, ...g }));
    }, [visibles]);

    const resumen = useMemo(() => {
        const manuales = filas.filter(f => !f.fila.kpi.automatico);
        return {
            total: manuales.length,
            sinCargar: manuales.filter(f => !f.actual).length,
            atrasados: manuales.filter(f => !f.actual && f.fila.atrasado).length,
            listas: filas.filter(f => f.lista).length,
            conError: filas.filter(f => f.modificada && (f.error || f.conflicto)).length,
            modificadas: filas.filter(f => f.modificada).length,
        };
    }, [filas]);

    // ── Edición ─────────────────────────────────────────────────────────
    const editar = useCallback((f: FilaVista, cambio: Partial<Celda>) => {
        const clave = f.fila.clave;
        setCeldas(prev => ({ ...prev, [clave]: { ...(prev[clave] ?? f.original), ...cambio } }));
        setErrores(prev => {
            if (!(clave in prev)) return prev;
            const { [clave]: _, ...resto } = prev;
            return resto;
        });
    }, []);

    const revertir = useCallback((clave: string) => {
        setCeldas(prev => {
            const { [clave]: _, ...resto } = prev;
            return resto;
        });
        setErrores(prev => {
            const { [clave]: _, ...resto } = prev;
            return resto;
        });
    }, []);

    /** Acepta reemplazar el valor que otra persona registró mientras tanto. */
    const aceptarReemplazo = (f: FilaVista) => editar(f, { base: f.actual?.id ?? null });

    const campos = (col: 'valor' | 'obs') => Array.from(tabla.current?.querySelectorAll<HTMLInputElement>(`input[data-col="${col}"]`) ?? []);
    const mover = (desde: HTMLInputElement, col: 'valor' | 'obs', paso: 1 | -1) => {
        const lista = campos(col);
        const destino = lista[lista.indexOf(desde) + paso];
        if (destino) {
            destino.focus();
            destino.select();
        }
    };

    const alTeclear = (e: React.KeyboardEvent<HTMLInputElement>, f: FilaVista, col: 'valor' | 'obs') => {
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && !e.altKey)) {
            e.preventDefault();
            mover(e.currentTarget, col, 1);
        } else if (e.key === 'ArrowUp' && !e.altKey) {
            e.preventDefault();
            mover(e.currentTarget, col, -1);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            revertir(f.fila.clave);
            // Como en una planilla: lo que se escriba después reemplaza el valor restaurado.
            const campo = e.currentTarget;
            requestAnimationFrame(() => campo.select());
        }
    };

    /** Pegar una columna (o un bloque valor + observación) desde una planilla de cálculo llena las filas siguientes. */
    const alPegar = (e: React.ClipboardEvent<HTMLInputElement>) => {
        const pegado = celdasPegadas(e.clipboardData.getData('text'));
        if (pegado.length <= 1 && (pegado[0]?.length ?? 0) <= 1) return;
        e.preventDefault();
        const lista = campos('valor');
        const desde = lista.indexOf(e.currentTarget);
        const porClave = new Map(filas.map(f => [f.fila.clave, f]));
        setCeldas(prev => {
            const nuevo = { ...prev };
            pegado.forEach((celdasFila, i) => {
                const campo = lista[desde + i];
                const f = campo && porClave.get(campo.dataset.clave ?? '');
                if (!f) return;
                const base = nuevo[f.fila.clave] ?? f.original;
                nuevo[f.fila.clave] = { ...base, valor: (celdasFila[0] ?? '').trim(), ...(celdasFila.length > 1 ? { obs: celdasFila.slice(1).join(' ').trim() } : {}) };
            });
            return nuevo;
        });
        const sobran = pegado.length - Math.min(pegado.length, lista.length - desde);
        showToast(`Se pegaron ${Math.min(pegado.length, lista.length - desde)} valores${sobran > 0 ? ` (${sobran} no entraron: no hay más filas)` : ''}`, sobran > 0 ? 'info' : 'success');
    };

    // ── Guardar ─────────────────────────────────────────────────────────
    const guardar = useCallback(async () => {
        if (guardando || !planilla) return;
        const listas = filas.filter(f => f.lista);
        const trabadas = filas.filter(f => f.modificada && !f.lista);
        if (listas.length === 0) {
            showToast(trabadas.length > 0 ? 'Corregí los valores marcados antes de guardar' : 'No hay valores nuevos para guardar', 'info');
            return;
        }
        if (trabadas.length > 0) {
            const ok = await confirmar({
                title: `${trabadas.length === 1 ? 'Un valor no se va a guardar' : `${trabadas.length} valores no se van a guardar`}`,
                message:
                    trabadas.length === 1
                        ? 'Tiene un error o un valor que otra persona registró mientras tanto. Se guardan los demás y ese queda en la planilla para corregir.'
                        : 'Tienen un error o un valor que otra persona registró mientras tanto. Se guardan los demás y esos quedan en la planilla para corregir.',
                confirmLabel: `Guardar ${listas.length}`,
                tone: 'warning',
            });
            if (!ok) return;
        }
        setGuardando(true);
        try {
            const r = await fetch('/api/okr-kpi/registros/lote', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'X-Idempotency-Key': nuevaClave() },
                body: JSON.stringify({
                    filas: listas.map(f => ({
                        kpiId: f.fila.kpi.id,
                        periodo: f.fila.periodo.clave,
                        valor: f.estado.valor,
                        observaciones: f.celda.obs.trim() || null,
                        reemplazaId: f.actual?.id ?? null,
                    })),
                }),
            });
            const d = await r.json().catch(() => null);
            if (!r.ok) throw new Error(d?.error ?? 'No se pudieron guardar los valores');
            const res = d as ResultadoLote;
            const porClave = new Map(listas.map(f => [f.fila.clave, f]));
            const nuevosActuales: Record<string, Actual> = {};
            const nuevosErrores: Record<string, string> = {};
            const guardadasAhora: string[] = [];
            for (const x of res.filas) {
                const f = porClave.get(x.clave);
                if (!f) continue;
                if (x.resultado === 'guardado' && x.registro) {
                    nuevosActuales[x.clave] = { ...x.registro, comentario: f.celda.obs.trim() || null };
                    guardadasAhora.push(x.clave);
                } else if (x.resultado === 'conflicto' && x.conflicto) {
                    // Lo vigente pasa a ser lo de la otra persona: la fila queda en conflicto hasta confirmar.
                    nuevosActuales[x.clave] = { ...x.conflicto, origen: 'manual', comentario: null };
                } else if (x.mensaje) {
                    nuevosErrores[x.clave] = x.mensaje;
                }
            }
            setActuales(prev => ({ ...prev, ...nuevosActuales }));
            setErrores(prev => ({ ...prev, ...nuevosErrores }));
            setGuardadas(prev => new Set([...Array.from(prev), ...guardadasAhora]));
            setCeldas(prev => {
                const resto = { ...prev };
                for (const c of guardadasAhora) delete resto[c];
                return resto;
            });
            setRecuperado(null);
            const partes = [`${res.guardados} ${res.guardados === 1 ? 'valor guardado' : 'valores guardados'}`];
            if (res.conflictos) partes.push(`${res.conflictos} ${res.conflictos === 1 ? 'cambió' : 'cambiaron'} mientras tanto`);
            if (res.errores) partes.push(`${res.errores} con error`);
            showToast(partes.join(' · '), res.conflictos || res.errores ? 'info' : 'success');
        } catch (e: any) {
            showToast(e?.message ?? 'No se pudieron guardar los valores', 'error');
        } finally {
            setGuardando(false);
        }
    }, [filas, guardando, planilla, confirmar]);

    // Ctrl/⌘ + S guarda.
    const guardarRef = useRef(guardar);
    guardarRef.current = guardar;
    useEffect(() => {
        const alPresionar = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                guardarRef.current();
            }
        };
        window.addEventListener('keydown', alPresionar);
        return () => window.removeEventListener('keydown', alPresionar);
    }, []);

    const descartar = async () => {
        const ok = await confirmar({
            title: 'Descartar los cambios sin guardar',
            message: `Se borran ${resumen.modificadas === 1 ? 'el valor escrito' : `los ${resumen.modificadas} valores escritos`} y no guardados de ${planilla ? etiquetaMes(planilla) : 'este mes'}.`,
            confirmLabel: 'Descartar',
            tone: 'danger',
        });
        if (!ok) return;
        setCeldas({});
        setErrores({});
        setRecuperado(null);
    };

    const cambiarMes = (m: string) => {
        setMes(m);
        const url = new URL(window.location.href);
        url.searchParams.set('mes', m);
        url.searchParams.delete('mios');
        window.history.replaceState(null, '', url.toString());
    };

    const irAlPrimerError = () => {
        const f = filas.find(x => x.modificada && (x.error || x.conflicto));
        if (!f) return;
        filtros.limpiar();
        setTimeout(() => {
            const campo = tabla.current?.querySelector<HTMLInputElement>(`input[data-col="valor"][data-clave="${f.fila.clave}"]`);
            campo?.focus();
            campo?.scrollIntoView({ block: 'center' });
        }, 50);
    };

    // ── Pantalla ────────────────────────────────────────────────────────
    const encabezado = (
        <ModuleHeader
            title="Registrar valores"
            helpSlug="registrar-valores-indicadores"
            description="Los indicadores del mes en una planilla: escribí los valores y guardalos juntos."
            icon={<ClipboardList className="h-5 w-5" />}
            actions={[
                { id: 'volver', label: 'Indicadores', icon: <ArrowLeft className="h-4 w-4" />, onClick: () => router.push('/okr-kpi?tab=kpi'), variant: 'ghost', hideLabelOnMobile: true },
                ...(resumen.modificadas > 0 ? [{ id: 'descartar', label: 'Descartar', icon: <RotateCcw className="h-4 w-4" />, onClick: descartar, variant: 'outline' as const, hideLabelOnMobile: true, disabled: guardando }] : []),
                {
                    id: 'guardar',
                    label: guardando ? 'Guardando…' : resumen.listas > 0 ? `Guardar ${resumen.listas} ${resumen.listas === 1 ? 'valor' : 'valores'}` : 'Guardar',
                    icon: <Save className="h-4 w-4" />,
                    onClick: guardar,
                    variant: 'primary',
                    disabled: guardando || resumen.listas === 0,
                },
            ]}
        />
    );

    if (acceso.cargado && !puedeGestionar) {
        return (
            <div className="space-y-4">
                <ModuleHeader title="Registrar valores" icon={<ClipboardList className="h-5 w-5" />} />
                <EmptyState title="No tenés permiso para registrar valores" description="Pedí a un administrador el permiso de gestión de objetivos e indicadores." />
            </div>
        );
    }

    const sinFilas = !!planilla && planilla.filas.length === 0;

    return (
        <div className="space-y-3">
            {encabezado}

            <div className="flex flex-col gap-2 md:flex-row md:items-start">
                <label className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
                    Mes
                    <select
                        className="input h-8 min-h-0 w-full py-0 pr-8 text-sm md:w-auto"
                        value={planilla?.mes ?? mes ?? ''}
                        onChange={e => cambiarMes(e.target.value)}
                        disabled={!planilla || guardando}
                        aria-label="Mes de referencia"
                    >
                        {(planilla?.meses ?? []).map(m => (
                            <option key={m.clave} value={m.clave}>
                                {m.etiqueta}
                                {m.enCurso ? ' (en curso)' : ''}
                            </option>
                        ))}
                    </select>
                </label>
                <div className="w-full min-w-0 md:flex-1">
                    {!sinFilas && (
                        <FilterBar
                            busqueda={filtros.busqueda}
                            onBusqueda={filtros.setBusqueda}
                            placeholder="Buscar por código, nombre, área, objetivo o responsable…"
                            filtros={definiciones}
                            valores={filtros.valores}
                            onCambio={(id, valores) => filtros.setValor(id, valores)}
                            onLimpiar={filtros.limpiar}
                        />
                    )}
                </div>
            </div>

            {recuperado && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info-200 bg-info-50 px-3 py-2 text-sm text-info-800 dark:border-info-900 dark:bg-info-950/40 dark:text-info-200" role="status">
                    <span className="mr-auto">
                        Recuperamos {recuperado.cantidad === 1 ? 'un valor que no guardaste' : `${recuperado.cantidad} valores que no guardaste`} ({fechaHora(recuperado.fecha)}).
                    </span>
                    <Button size="sm" variant="ghost" onClick={descartar}>Descartar</Button>
                    <Button size="sm" variant="secondary" onClick={() => setRecuperado(null)}>Seguir</Button>
                </div>
            )}

            {planilla && !sinFilas && (
                <p className="text-sm text-muted-foreground" aria-live="polite">
                    {resumen.total} {resumen.total === 1 ? 'valor' : 'valores'} para {etiquetaMes(planilla)}
                    {resumen.sinCargar > 0 && (
                        <>
                            {' · '}
                            <button type="button" className="btn-icon-inline text-info-700 dark:text-info-300 hover:underline" onClick={() => filtros.setValor(PENDIENTES, ['si'])}>
                                {resumen.sinCargar} sin cargar
                            </button>
                            {resumen.atrasados > 0 && <> ({resumen.atrasados} de períodos anteriores)</>}
                        </>
                    )}
                    {resumen.modificadas > 0 && <> · {resumen.modificadas} sin guardar</>}
                    {resumen.conError > 0 && (
                        <>
                            {' · '}
                            <button type="button" className="btn-icon-inline text-danger-700 dark:text-danger-400 hover:underline" onClick={irAlPrimerError}>
                                {resumen.conError} para corregir
                            </button>
                        </>
                    )}
                    {planilla.fueraDePlanilla.length > 0 && (
                        <Tooltip content={`${planilla.fueraDePlanilla.map(k => `${k.codigoKpi} (${k.frecuencia.toLowerCase()})`).join(', ')}: se registran desde Indicadores.`}>
                            <span tabIndex={0} className="cursor-help">
                                {' · '}
                                {planilla.fueraDePlanilla.length} diarios o semanales no entran
                            </span>
                        </Tooltip>
                    )}
                </p>
            )}

            {error ? (
                <ErrorState title="No se pudo armar la planilla" description={error} onRetry={() => cargar(mes)} />
            ) : !planilla || (cargando && planilla.filas.length === 0) ? (
                <div className="surface p-3 space-y-2" aria-busy="true">
                    {Array.from({ length: 8 }, (_, i) => (
                        <Skeleton key={i} className="h-7 w-full" />
                    ))}
                </div>
            ) : sinFilas ? (
                <div className="surface">
                    <EmptyState
                        icon={<ClipboardList className="w-6 h-6" />}
                        title={`No hay valores para registrar en ${etiquetaMes(planilla)}`}
                        description="Entran los indicadores activos mensuales, trimestrales, semestrales y anuales cuyo período termina en el mes o quedó sin cargar."
                        action={<Button variant="secondary" onClick={() => router.push('/okr-kpi?tab=kpi')}>Ir a Indicadores</Button>}
                    />
                </div>
            ) : visibles.length === 0 ? (
                <div className="surface">
                    <EmptyState title="Ningún indicador coincide con los filtros" action={<Button variant="secondary" onClick={filtros.limpiar}>Limpiar filtros</Button>} />
                </div>
            ) : (
                <div className={cn('surface overflow-auto', cargando && 'opacity-60')}>
                    <table ref={tabla} className="w-full border-collapse" aria-label={`Valores de ${etiquetaMes(planilla)}`}>
                        <thead>
                            <tr>
                                {['Indicador', 'Período', 'Objetivo', 'Anterior', 'Valor', 'Estado', 'Observaciones', ''].map((t, i) => (
                                    <th
                                        key={i}
                                        scope="col"
                                        className={cn(
                                            'sticky top-0 z-[1] bg-card whitespace-nowrap text-left shadow-[inset_0_-1px_0_rgb(var(--border))]',
                                            // La primera columna queda fija al desplazar a lo ancho, como en una planilla.
                                            i === 0 && 'left-0 z-[2] shadow-[inset_0_-1px_0_rgb(var(--border)),inset_-1px_0_0_rgb(var(--border))]',
                                            (i === 2 || i === 3) && 'text-right'
                                        )}
                                    >
                                        {t}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {grupos.map(g => (
                                <React.Fragment key={g.id || 'sin-area'}>
                                    {grupos.length > 1 && (
                                        <tr className="border-b border-border bg-surface-sunken">
                                            <th colSpan={8} scope="rowgroup" className="text-left !normal-case !tracking-normal !text-[13px] text-foreground">
                                                <span className="sticky left-3">
                                                    {g.nombre} <span className="font-normal text-muted-foreground">· {g.filas.length}</span>
                                                </span>
                                            </th>
                                        </tr>
                                    )}
                                    {g.filas.map(f => (
                                        <FilaCarga
                                            key={f.fila.clave}
                                            f={f}
                                            deshabilitada={guardando}
                                            onEditar={c => editar(f, c)}
                                            onTeclear={(e, col) => alTeclear(e, f, col)}
                                            onPegar={alPegar}
                                            onReemplazar={() => aceptarReemplazo(f)}
                                            onRevertir={() => revertir(f.fila.clave)}
                                        />
                                    ))}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {planilla && !sinFilas && (
                <p className="text-xs text-muted-foreground">
                    Enter o ↓ pasa a la fila siguiente, ↑ a la anterior y Esc deshace la fila. Pegar una columna desde Excel llena las filas siguientes (con una segunda
                    columna, las observaciones). Ctrl+S guarda. Lo que no guardes queda en este navegador.
                </p>
            )}
            {dialogo}
        </div>
    );
}

const etiquetaMes = (p: Planilla) => p.meses.find(m => m.clave === p.mes)?.etiqueta ?? p.mes;

type FilaAnalizada = ReturnType<typeof analizarFila> & { fila: FilaPlanilla; actual: Actual; errorServidor: string | null; guardada: boolean };

/** Una fila de la planilla: un indicador en un período. */
function FilaCarga({
    f,
    deshabilitada,
    onEditar,
    onTeclear,
    onPegar,
    onReemplazar,
    onRevertir,
}: {
    f: FilaAnalizada;
    deshabilitada: boolean;
    onEditar: (c: Partial<Celda>) => void;
    onTeclear: (e: React.KeyboardEvent<HTMLInputElement>, col: 'valor' | 'obs') => void;
    onPegar: (e: React.ClipboardEvent<HTMLInputElement>) => void;
    onReemplazar: () => void;
    onRevertir: () => void;
}) {
    const { fila, actual } = f;
    const k = fila.kpi;
    const formato = { tipoValor: k.tipoValor, unidadMedida: k.unidadMedida };
    // Solo un adorno corto entra en el campo ("%", "h", "$"); una unidad larga ya se lee en el objetivo.
    const adornoCompleto = adornoValor(formato);
    const adorno = {
        prefijo: adornoCompleto.prefijo && adornoCompleto.prefijo.length <= 3 ? adornoCompleto.prefijo : undefined,
        sufijo: adornoCompleto.sufijo && adornoCompleto.sufijo.length <= 3 ? adornoCompleto.sufijo : undefined,
    };
    const error = f.error ?? f.errorServidor;
    const idError = `error-${fila.clave}`;
    const obsObligatoria = f.estado.cumplimiento?.estado === 'No Cumple';
    const otroPeriodo = k.frecuencia !== 'Mensual';

    return (
        <tr className="border-b border-border last:border-b-0">
            <td
                className={cn(
                    'sticky left-0 z-[1] min-w-[220px] max-w-[300px] bg-card shadow-[inset_-1px_0_0_rgb(var(--border))]',
                    // Una barra a la izquierda marca lo escrito sin guardar (roja si hay que corregirlo).
                    f.modificada && !error && !f.conflicto && 'shadow-[inset_3px_0_0_rgb(var(--brand-500)),inset_-1px_0_0_rgb(var(--border))]',
                    f.modificada && (error || f.conflicto) && 'shadow-[inset_3px_0_0_rgb(var(--danger-500)),inset_-1px_0_0_rgb(var(--border))]'
                )}
            >
                <div className="flex min-w-0 items-baseline gap-2">
                    <span className="shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground">{k.codigoKpi}</span>
                    <span className="min-w-0 truncate font-medium text-foreground" title={k.nombre}>{k.nombre}</span>
                </div>
                <div className="truncate text-xs text-muted-foreground">
                    {[k.okr ? k.okr.codigoOkr : null, k.categoria?.nombre, k.responsableCarga?.nombreCompleto].filter(Boolean).join(' · ') || '—'}
                </div>
            </td>
            <td className="whitespace-nowrap">
                <span className="tabular-nums">{etiquetaCorta(k.frecuencia, fila.periodo)}</span>
                {otroPeriodo && <span className="ml-1 text-xs text-muted-foreground">{k.frecuencia.toLowerCase()}</span>}
                {fila.atrasado && !actual && (
                    <Badge tone="warning" className="ml-1.5">Atrasado</Badge>
                )}
            </td>
            <td className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{textoObjetivo(k, formato)}</td>
            <td className="whitespace-nowrap text-right tabular-nums">
                {fila.anterior ? (
                    <span title={`Valor de ${fila.anterior.etiqueta}`}>
                        {formatearValor(fila.anterior.valor, formato)}
                        <span className="ml-1 text-xs text-muted-foreground">{fila.anterior.etiqueta}</span>
                    </span>
                ) : (
                    <span className="text-muted-foreground">—</span>
                )}
            </td>
            <td className="w-[130px] min-w-[130px]">
                {k.automatico ? (
                    <span className="tabular-nums">{actual ? formatearValor(actual.valor, formato) : <span className="text-muted-foreground">—</span>}</span>
                ) : (
                    <div className="relative flex items-center">
                        {adorno.prefijo && <span className="pointer-events-none absolute left-2 text-xs text-muted-foreground">{adorno.prefijo}</span>}
                        <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            data-col="valor"
                            data-clave={fila.clave}
                            value={f.celda.valor}
                            onChange={e => onEditar({ valor: e.target.value })}
                            onKeyDown={e => onTeclear(e, 'valor')}
                            onPaste={onPegar}
                            onFocus={e => e.currentTarget.select()}
                            disabled={deshabilitada}
                            placeholder={actual ? undefined : 'Sin cargar'}
                            aria-label={`Valor de ${k.codigoKpi} ${k.nombre}, ${fila.periodo.etiqueta}`}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? idError : undefined}
                            className={cn('input h-8 min-h-0 w-full py-0 text-right tabular-nums', adorno.prefijo && 'pl-6', adorno.sufijo && 'pr-7')}
                        />
                        {adorno.sufijo && <span className="pointer-events-none absolute right-2 text-xs text-muted-foreground">{adorno.sufijo}</span>}
                    </div>
                )}
            </td>
            <td className="whitespace-nowrap">
                {f.valorMostrado !== null ? <EstadoCumplimiento estado={(f.modificada ? f.estado.cumplimiento?.estado : null) ?? estadoDe(f)} variante="punto" /> : <span className="text-muted-foreground">—</span>}
            </td>
            <td className="min-w-[160px]">
                {k.automatico ? (
                    <span className="text-xs text-muted-foreground">{actual?.comentario ?? ''}</span>
                ) : (
                    <input
                        type="text"
                        autoComplete="off"
                        data-col="obs"
                        data-clave={fila.clave}
                        value={f.celda.obs}
                        onChange={e => onEditar({ obs: e.target.value })}
                        onKeyDown={e => onTeclear(e, 'obs')}
                        disabled={deshabilitada}
                        maxLength={2000}
                        placeholder={obsObligatoria ? 'Obligatoria: por qué no cumple' : 'Opcional'}
                        aria-label={`Observaciones de ${k.codigoKpi}, ${fila.periodo.etiqueta}`}
                        aria-invalid={f.modificada && f.estado.faltaObservacion ? true : undefined}
                        className="input h-8 min-h-0 w-full py-0 text-sm"
                    />
                )}
            </td>
            <td className="w-[160px] min-w-[160px]">
                <EstadoFila f={f} error={error} idError={idError} onReemplazar={onReemplazar} onRevertir={onRevertir} />
            </td>
        </tr>
    );
}

/** El cumplimiento del valor vigente. */
const estadoDe = (f: FilaAnalizada) => (f.actual ? estadoCelda(textoDeValor(f.actual.valor), '', f.fila.kpi).cumplimiento?.estado ?? null : null);

function EstadoFila({ f, error, idError, onReemplazar, onRevertir }: { f: FilaAnalizada; error: string | null; idError: string; onReemplazar: () => void; onRevertir: () => void }) {
    const { actual, fila } = f;
    const k = fila.kpi;
    if (k.automatico) {
        return (
            <Tooltip content={`Se actualiza desde ${k.dataset ? `el dataset ${k.dataset.codigoDataset}` : 'un dataset'}. Para cargarlo a mano, abrilo en Indicadores.`}>
                <span tabIndex={0} className="inline-flex cursor-help items-center gap-1 text-xs text-muted-foreground">
                    <Database className="h-3.5 w-3.5" aria-hidden="true" /> Automático
                </span>
            </Tooltip>
        );
    }
    if (f.conflicto && actual) {
        return (
            <div className="flex flex-col gap-1">
                <span className="text-xs text-warning-800 dark:text-warning-300">
                    {actual.usuario ?? 'Otra persona'} registró {formatearValor(actual.valor, { tipoValor: k.tipoValor, unidadMedida: k.unidadMedida })} ({fechaHora(actual.fecha)})
                </span>
                <div className="flex gap-1">
                    <Button size="sm" variant="secondary" className="h-6 px-2 text-xs" onClick={onReemplazar}>Reemplazar</Button>
                    <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onRevertir}>Dejar el suyo</Button>
                </div>
            </div>
        );
    }
    if (f.modificada && error) {
        return (
            <span id={idError} className="flex items-start gap-1 text-xs text-danger-700 dark:text-danger-400">
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {error}
            </span>
        );
    }
    if (f.modificada) {
        return (
            <span className="text-xs text-brand-700 dark:text-brand-300">
                Sin guardar{actual ? ` · reemplaza ${formatearValor(actual.valor, { tipoValor: k.tipoValor, unidadMedida: k.unidadMedida })}` : ''}
            </span>
        );
    }
    if (f.guardada) {
        return (
            <span className="inline-flex items-center gap-1 text-xs text-success-700 dark:text-success-400">
                <Check className="h-3.5 w-3.5" aria-hidden="true" /> Guardado
            </span>
        );
    }
    if (actual) {
        return (
            <span className="block max-w-[150px] truncate text-xs text-muted-foreground" title={`Registrado${actual.usuario ? ` por ${actual.usuario}` : ''} el ${fechaHora(actual.fecha)}`}>
                {actual.usuario ? `${actual.usuario} · ` : ''}
                {fechaCorta(actual.fecha)}
            </span>
        );
    }
    return <span className="text-xs text-muted-foreground">Sin cargar</span>;
}
