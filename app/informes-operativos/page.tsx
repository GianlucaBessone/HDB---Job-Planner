'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Eye, FileChartColumn, Plus, RefreshCw } from 'lucide-react';
import ModuleHeader from '@/components/ModuleHeader';
import { Badge, Button, Dialog, EmptyState, ErrorState, Input, LoadingState, Panel, Tabs } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, ErrorApi } from '@/components/presupuestosServicio/cliente';
import { useAcceso } from '@/lib/store/useAccessStore';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { cn } from '@/lib/cn';
import {
    ESTADO_INFORME_INFO,
    INDICADORES_RESUMEN,
    fmtHoras,
    fmtNum,
    fmtPct,
    hoyAR,
    periodoAnterior,
    periodoDe,
    periodoSiguiente,
    variacion,
    type DatosInforme,
    type EstadoInforme,
    type Periodo,
    type ResumenInforme,
    type TipoInforme,
} from '@/lib/informesOperativos/tipos';
import InformeVista, { SECCIONES, type SeccionInforme } from '@/components/informesOperativos/InformeVista';
import { Delta } from '@/components/informesOperativos/piezas';

type Pestana = TipoInforme | 'comparar';

interface FilaInforme {
    id: string;
    tipo: TipoInforme;
    periodoDesde: string;
    periodoHasta: string;
    etiqueta: string;
    estado: EstadoInforme;
    resumen: ResumenInforme | null;
    datosCalculadosAt: string;
    conclusionesConIa: boolean;
    creadoPorNombre: string | null;
    generadoPorNombre: string | null;
    validadoPorNombre: string | null;
    validadoAt: string | null;
}

/** Período por defecto: la última semana o el último mes completos. */
const periodoInicial = (tipo: TipoInforme) => periodoAnterior(periodoDe(tipo, hoyAR()));

export default function InformesOperativosPage() {
    return (
        <Suspense fallback={<LoadingState label="Cargando informes…" />}>
            <InformesOperativos />
        </Suspense>
    );
}

function InformesOperativos() {
    const router = useRouter();
    const sp = useSearchParams();
    const { puede, cargado } = useAcceso();
    const puedeVer = puede('informes_operativos.ver') || puede('informes_operativos.gestionar');
    const puedeGestionar = puede('informes_operativos.gestionar');

    const tipoParam = sp.get('tipo');
    const [pestana, setPestana] = useState<Pestana>(tipoParam === 'mensual' ? 'mensual' : tipoParam === 'comparar' ? 'comparar' : 'semanal');
    const tipo: TipoInforme = pestana === 'mensual' ? 'mensual' : 'semanal';
    const [periodo, setPeriodo] = useState<Periodo>(() => {
        const f = sp.get('fecha');
        const t: TipoInforme = tipoParam === 'mensual' ? 'mensual' : 'semanal';
        return f && /^\d{4}-\d{2}-\d{2}$/.test(f) ? periodoDe(t, f) : periodoInicial(t);
    });
    const [informes, setInformes] = useState<FilaInforme[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [tablaFaltante, setTablaFaltante] = useState(false);
    const [previa, setPrevia] = useState<{ datos: DatosInforme; existente: { id: string; estado: string } | null } | null>(null);
    const [cargandoPrevia, setCargandoPrevia] = useState(false);
    const [generando, setGenerando] = useState(false);
    const [seccion, setSeccion] = useState<SeccionInforme>('resumen');

    const cargar = useCallback(async () => {
        setError(null);
        try {
            const r = await api<{ informes: FilaInforme[] }>('/api/informes-operativos');
            setInformes(r.informes);
            setTablaFaltante(false);
        } catch (e) {
            if (e instanceof ErrorApi && e.status === 503) {
                setTablaFaltante(true);
                setInformes([]);
            } else setError((e as Error).message);
        }
    }, []);

    useEffect(() => {
        if (cargado && puedeVer) cargar();
    }, [cargado, puedeVer, cargar]);

    const cambiarPestana = (p: string) => {
        const nueva = p as Pestana;
        setPestana(nueva);
        if (nueva !== 'comparar' && nueva !== periodo.tipo) setPeriodo(periodoInicial(nueva));
    };

    const abrirPrevia = useCallback(
        async (p: Periodo) => {
            setCargandoPrevia(true);
            setSeccion('resumen');
            try {
                const r = await api<{ datos: DatosInforme; existente: { id: string; estado: string } | null }>(`/api/informes-operativos/vista-previa?tipo=${p.tipo}&fecha=${p.desde}`);
                setPrevia(r);
            } catch (e) {
                showToast((e as Error).message, 'error');
            } finally {
                setCargandoPrevia(false);
            }
        },
        []
    );

    // ?previa=1 (desde la serie de otro informe): abre la vista previa del período pedido
    const previaPedida = useRef(false);
    useEffect(() => {
        if (!cargado || !puedeVer || previaPedida.current || sp.get('previa') !== '1') return;
        previaPedida.current = true;
        abrirPrevia(periodo);
    }, [cargado, puedeVer, sp, periodo, abrirPrevia]);

    const generar = async (p: Periodo) => {
        setGenerando(true);
        try {
            const r = await api<{ id: string }>('/api/informes-operativos', { method: 'POST', json: { tipo: p.tipo, fecha: p.desde } });
            showToast(`Informe de ${p.etiqueta} creado en borrador`, 'success');
            router.push(`/informes-operativos/${r.id}`);
        } catch (e) {
            showToast((e as Error).message, 'error');
        } finally {
            setGenerando(false);
        }
    };

    const registerCommand = useCommandStore((s) => s.registerCommand);
    const unregisterCommand = useCommandStore((s) => s.unregisterCommand);
    const acciones = useRef({ abrirPrevia, periodo });
    useEffect(() => {
        acciones.current = { abrirPrevia, periodo };
    });
    useEffect(() => {
        registerCommand({
            id: 'informes-operativos-previa',
            label: 'Vista previa del informe operativo',
            description: 'Calcula el informe del período elegido sin guardarlo',
            category: 'Contextual',
            keywords: ['informe', 'semanal', 'mensual', 'producción', 'productividad'],
            action: () => acciones.current.abrirPrevia(acciones.current.periodo),
        });
        return () => unregisterCommand('informes-operativos-previa');
    }, [registerCommand, unregisterCommand]);

    const lista = useMemo(() => (informes || []).filter((i) => i.tipo === tipo), [informes, tipo]);
    const existenteSeleccionado = lista.find((i) => i.periodoDesde === periodo.desde);

    if (cargado && !puedeVer) {
        return (
            <>
                <ModuleHeader title="Informes operativos" icon={<FileChartColumn />} />
                <EmptyState title="Sin acceso" description="No tenés permiso para ver los informes operativos. Pedilo a un administrador." />
            </>
        );
    }

    return (
        <>
            <ModuleHeader
                title="Informes operativos"
                description="Producción, obras, personal y proyección por semana y por mes, desde los registros del sistema"
                icon={<FileChartColumn />}
                tabs={[
                    { id: 'semanal', label: 'Semanales', count: (informes || []).filter((i) => i.tipo === 'semanal').length },
                    { id: 'mensual', label: 'Mensuales', count: (informes || []).filter((i) => i.tipo === 'mensual').length },
                    { id: 'comparar', label: 'Comparar períodos' },
                ]}
                activeTabId={pestana}
                onTabChange={cambiarPestana}
                actions={
                    pestana === 'comparar'
                        ? [{ id: 'refresh', label: 'Actualizar', icon: <RefreshCw />, onClick: cargar, variant: 'outline' }]
                        : [
                              { id: 'refresh', label: 'Actualizar', icon: <RefreshCw />, onClick: cargar, variant: 'ghost', hideLabelOnMobile: true },
                              { id: 'previa', label: 'Vista previa', icon: <Eye />, onClick: () => abrirPrevia(periodo), variant: 'outline', disabled: cargandoPrevia },
                              ...(puedeGestionar && !existenteSeleccionado
                                  ? [{ id: 'generar', label: 'Generar informe', icon: <Plus />, onClick: () => generar(periodo), variant: 'primary' as const, disabled: generando || tablaFaltante }]
                                  : []),
                          ]
                }
                toolbar={
                    pestana !== 'comparar' ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="ghost" size="icon-sm" aria-label="Período anterior" onClick={() => setPeriodo(periodoAnterior(periodo))}>
                                <ChevronLeft />
                            </Button>
                            <span className="text-[13px] font-medium min-w-[13rem] text-center">{periodo.etiqueta}</span>
                            <Button variant="ghost" size="icon-sm" aria-label="Período siguiente" onClick={() => setPeriodo(periodoSiguiente(periodo))} disabled={periodo.desde > hoyAR()}>
                                <ChevronRight />
                            </Button>
                            <Input
                                type={tipo === 'mensual' ? 'month' : 'date'}
                                aria-label="Elegir período"
                                className="w-auto h-8"
                                value={tipo === 'mensual' ? periodo.desde.slice(0, 7) : periodo.desde}
                                max={tipo === 'mensual' ? hoyAR().slice(0, 7) : hoyAR()}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    if (!v) return;
                                    setPeriodo(periodoDe(tipo, tipo === 'mensual' ? `${v}-01` : v));
                                }}
                            />
                            {existenteSeleccionado && (
                                <Button variant="tonal" size="sm" onClick={() => router.push(`/informes-operativos/${existenteSeleccionado.id}`)}>
                                    Abrir informe ({ESTADO_INFORME_INFO[existenteSeleccionado.estado].label.toLowerCase()})
                                </Button>
                            )}
                            {cargandoPrevia && <span className="text-xs text-slate-500">Calculando…</span>}
                        </div>
                    ) : undefined
                }
            />

            <div className="space-y-4">
                {tablaFaltante && (
                    <Panel>
                        <p className="text-sm text-warning-700 dark:text-warning-300">
                            Falta crear la tabla de informes en la base (prisma/sql/20261215_informes_operativos). Mientras tanto podés ver la vista previa de cualquier período, pero no guardar informes.
                        </p>
                    </Panel>
                )}
                {error && <ErrorState description={error} onRetry={cargar} />}
                {!informes && !error && <LoadingState label="Cargando informes…" />}
                {informes && pestana !== 'comparar' && <Historial lista={lista} tipo={tipo} onAbrir={(id) => router.push(`/informes-operativos/${id}`)} seleccionado={periodo.desde} />}
                {informes && pestana === 'comparar' && <Comparador informes={informes} />}
            </div>

            <Dialog
                open={!!previa}
                onClose={() => setPrevia(null)}
                size="full"
                icon={<Eye className="w-5 h-5" />}
                title={previa ? `Vista previa · ${previa.datos.periodo.etiqueta}` : 'Vista previa'}
                description="Calculada ahora desde los registros del sistema. No se guarda hasta generar el informe."
                bodyClassName="bg-surface-sunken p-4 sm:p-6"
                footer={
                    previa && (
                        <>
                            <Button variant="secondary" onClick={() => setPrevia(null)}>
                                Cerrar
                            </Button>
                            {previa.existente ? (
                                <Button onClick={() => router.push(`/informes-operativos/${previa.existente!.id}`)}>Abrir el informe guardado</Button>
                            ) : (
                                puedeGestionar && (
                                    <Button icon={<Plus />} isLoading={generando} disabled={tablaFaltante} onClick={() => generar(periodoDe(previa.datos.tipo, previa.datos.periodo.desde))}>
                                        Generar informe
                                    </Button>
                                )
                            )}
                        </>
                    )
                }
            >
                {previa && (
                    <>
                        <Tabs label="Secciones del informe" tabs={SECCIONES} value={seccion} onChange={(s) => setSeccion(s as SeccionInforme)} className="mb-4" />
                        <InformeVista
                            datos={previa.datos}
                            seccion={seccion}
                            onSeccion={setSeccion}
                            onVerPeriodo={(desde) => {
                                const p = periodoDe(previa.datos.tipo, desde);
                                setPeriodo(p);
                                abrirPrevia(p);
                            }}
                        />
                    </>
                )}
            </Dialog>
        </>
    );
}

function Historial({ lista, tipo, onAbrir, seleccionado }: { lista: FilaInforme[]; tipo: TipoInforme; onAbrir: (id: string) => void; seleccionado: string }) {
    if (!lista.length)
        return (
            <EmptyState
                icon={<FileChartColumn />}
                title={`Todavía no hay informes ${tipo === 'semanal' ? 'semanales' : 'mensuales'}`}
                description="Elegí el período, revisá la vista previa y generá el informe. Queda en borrador hasta que lo valides."
            />
        );
    const th = 'text-left px-2 py-2 border-b border-border eyebrow text-slate-500 dark:text-slate-400 whitespace-nowrap';
    const thN = cn(th, 'text-right');
    const td = 'px-2 py-2 border-b border-border/60';
    const tdN = cn(td, 'text-right tabular-nums whitespace-nowrap');
    return (
        <Panel padded={false} title="Historial" description="Los informes validados conservan sus datos y conclusiones aunque después cambien los registros.">
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr>
                            <th className={cn(th, 'pl-4')}>Período</th>
                            <th className={th}>Estado</th>
                            <th className={thN}>Horas</th>
                            <th className={thN}>Obras c/ act.</th>
                            <th className={thN}>OT</th>
                            <th className={thN}>OS</th>
                            <th className={thN}>Utilización</th>
                            <th className={thN}>Rendimiento</th>
                            <th className={thN}>Con inconv.</th>
                            <th className={cn(th, 'pr-4')}>Responsable</th>
                        </tr>
                    </thead>
                    <tbody>
                        {lista.map((i, idx) => {
                            const r = i.resumen;
                            const ant = lista[idx + 1]?.resumen;
                            return (
                                <tr key={i.id} className={cn('hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer', i.periodoDesde === seleccionado && 'bg-brand-50/60 dark:bg-brand-950/40')} onClick={() => onAbrir(i.id)}>
                                    <td className={cn(td, 'pl-4 font-medium')}>{i.etiqueta}</td>
                                    <td className={td}>
                                        <Badge tone={ESTADO_INFORME_INFO[i.estado].tone} dot>
                                            {ESTADO_INFORME_INFO[i.estado].label}
                                        </Badge>
                                    </td>
                                    <td className={tdN}>
                                        {fmtHoras(r?.horasTotales)}
                                        {r && ant && (
                                            <div className="text-xs">
                                                <Delta actual={r.horasTotales} anterior={ant.horasTotales} sufijo="" />
                                            </div>
                                        )}
                                    </td>
                                    <td className={tdN}>{fmtNum(r?.obrasConActividad)}</td>
                                    <td className={tdN}>{fmtNum(r?.otEjecutadas)}</td>
                                    <td className={tdN}>{fmtNum(r?.osEmitidas)}</td>
                                    <td className={tdN}>{r?.utilizacion === null ? <span className="text-slate-400">Sin datos</span> : fmtPct(r?.utilizacion)}</td>
                                    <td className={tdN}>{r?.rendimiento === null ? <span className="text-slate-400">Sin datos</span> : fmtPct(r?.rendimiento)}</td>
                                    <td className={tdN}>{r?.obrasConInconvenientes ? <span className="text-danger-700 dark:text-danger-300">{r.obrasConInconvenientes}</span> : 0}</td>
                                    <td className={cn(td, 'pr-4 text-xs text-slate-600 dark:text-slate-300')}>
                                        {i.validadoPorNombre ? `Validó ${i.validadoPorNombre}` : i.generadoPorNombre ? `Generó ${i.generadoPorNombre}` : i.creadoPorNombre ? `Creó ${i.creadoPorNombre}` : '—'}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </Panel>
    );
}

/** Compara los KPI guardados de dos a cuatro informes del mismo tipo. */
function Comparador({ informes }: { informes: FilaInforme[] }) {
    const [tipo, setTipo] = useState<TipoInforme>('semanal');
    const disponibles = informes.filter((i) => i.tipo === tipo && i.resumen);
    const [ids, setIds] = useState<string[]>([]);
    useEffect(() => {
        setIds(disponibles.slice(0, 2).map((i) => i.id).reverse());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tipo, informes]);
    const elegidos = ids.map((id) => disponibles.find((i) => i.id === id)).filter((i): i is FilaInforme => !!i);
    const base = elegidos[0];
    const formato = (v: number | null | undefined, f: 'horas' | 'numero' | 'porcentaje') => (v === null || v === undefined ? 'Sin datos' : f === 'horas' ? fmtHoras(v) : f === 'porcentaje' ? fmtPct(v) : fmtNum(v));
    const alternar = (id: string) => setIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 4 ? prev : [...prev, id].sort((a, b) => (disponibles.find((x) => x.id === a)!.periodoDesde < disponibles.find((x) => x.id === b)!.periodoDesde ? -1 : 1))));

    return (
        <div className="grid lg:grid-cols-[280px_1fr] gap-4">
            <Panel title="Períodos" description="Elegí de 2 a 4 informes del mismo tipo">
                <Tabs label="Tipo" value={tipo} onChange={(v) => setTipo(v as TipoInforme)} tabs={[{ id: 'semanal', label: 'Semanales' }, { id: 'mensual', label: 'Mensuales' }]} className="mb-2" />
                {disponibles.length ? (
                    <ul className="space-y-1 max-h-[420px] overflow-y-auto">
                        {disponibles.map((i) => (
                            <li key={i.id}>
                                <label className="flex items-center gap-2 text-sm cursor-pointer py-1">
                                    <input type="checkbox" checked={ids.includes(i.id)} onChange={() => alternar(i.id)} disabled={!ids.includes(i.id) && ids.length >= 4} />
                                    <span className="flex-1">{i.etiqueta}</span>
                                    <Badge tone={ESTADO_INFORME_INFO[i.estado].tone}>{ESTADO_INFORME_INFO[i.estado].label}</Badge>
                                </label>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-sm text-slate-500">No hay informes {tipo === 'semanal' ? 'semanales' : 'mensuales'} guardados.</p>
                )}
            </Panel>
            <Panel title="Comparación" description="Valores guardados en cada informe. La variación se calcula contra el primer período elegido.">
                {elegidos.length < 2 ? (
                    <EmptyState title="Elegí al menos dos informes" />
                ) : (
                    <div className="overflow-x-auto -mx-4 px-4">
                        <table className="w-full text-sm">
                            <thead>
                                <tr>
                                    <th className="text-left px-2 py-2 border-b border-border eyebrow text-slate-500">Indicador</th>
                                    {elegidos.map((e) => (
                                        <th key={e.id} className="text-right px-2 py-2 border-b border-border eyebrow text-slate-500 whitespace-nowrap">
                                            {e.etiqueta.split(' · ')[0]}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {INDICADORES_RESUMEN.map((ind) => (
                                    <tr key={ind.id}>
                                        <td className="px-2 py-2 border-b border-border/60">{ind.label}</td>
                                        {elegidos.map((e, i) => {
                                            const v = e.resumen?.[ind.id] ?? null;
                                            const vb = base.resumen?.[ind.id] ?? null;
                                            return (
                                                <td key={e.id} className="px-2 py-2 border-b border-border/60 text-right tabular-nums whitespace-nowrap">
                                                    <span className={cn(v === null && 'text-slate-400')}>{formato(v, ind.formato)}</span>
                                                    {i > 0 && variacion(v, vb) !== null && (
                                                        <div className="text-xs">
                                                            <Delta actual={v} anterior={vb} mejorSiSube={ind.mejorSiSube} sufijo="" />
                                                        </div>
                                                    )}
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
        </div>
    );
}

