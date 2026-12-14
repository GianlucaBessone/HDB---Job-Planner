'use client';

import { useMemo, useState } from 'react';
import { Database, PenLine, Plus, RefreshCw, Save, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Button, Dialog, Input, Select, Textarea } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api } from '@/components/presupuestosServicio/cliente';
import {
    analisisVacio,
    ARCHIVO_DESEMPENO_MAX_BYTES,
    CALIFICACION_INFO,
    CRITERIOS,
    hoyArgentina,
    sumarMeses,
    TENDENCIA_INFO,
    VISIBILIDAD_INFO,
    VISIBILIDADES,
    type AnalisisDesempeno,
    type MetricasDesempeno,
    type ParametrosInforme,
    type RegistroDesempeno,
    type Visibilidad,
} from '@/lib/desempenoTipos';
import { CalificacionBadge, fechaCorta, MetricasVista } from './vistas';

/**
 * Informe de desempeño asistido por IA. Pasos: 1) período y parámetros → recopilar los datos de la persona (horas,
 * faltas, carpetas médicas, llegadas tarde, proyectos, tareas, formación…); 2) evaluación del supervisor (criterios,
 * calificación, observaciones); 3) análisis con IA (resumen, plan de mejora y comparación con el informe anterior),
 * que se revisa y corrige antes de guardar. Se puede escribir el análisis sin IA.
 */

const lineas = (a: string[]) => a.join('\n');
const deLineas = (s: string) => s.split('\n');

export default function InformeEditor({
    operatorId,
    informe,
    ultimoInforme,
    adjuntos,
    onClose,
    onGuardado,
}: {
    operatorId: string;
    /** Informe a editar; sin él, uno nuevo. */
    informe: RegistroDesempeno | null;
    /** Último informe guardado (sugiere el período del nuevo). */
    ultimoInforme: RegistroDesempeno | null;
    adjuntos: boolean;
    onClose: () => void;
    onGuardado: () => void;
}) {
    const hoy = hoyArgentina();
    const inicial = useMemo<ParametrosInforme>(() => {
        if (informe?.metricas) return informe.metricas.parametros;
        if (informe) return { desde: informe.periodoDesde || sumarMeses(hoy, -6), hasta: informe.periodoHasta || hoy, horaEntrada: '08:00', toleranciaMin: 15 };
        // Sigue donde terminó el último informe; si no hay, los últimos 6 meses
        const finAnterior = ultimoInforme?.periodoHasta && ultimoInforme.periodoHasta < hoy ? ultimoInforme.periodoHasta : null;
        const desde = finAnterior ? new Date(Date.parse(`${finAnterior}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : sumarMeses(hoy, -6);
        return { desde, hasta: hoy, horaEntrada: '08:00', toleranciaMin: 15 };
    }, [informe, ultimoInforme, hoy]);

    const [parametros, setParametros] = useState<ParametrosInforme>(inicial);
    const [metricas, setMetricas] = useState<MetricasDesempeno | null>(informe?.metricas ?? null);
    const [anterior, setAnterior] = useState<RegistroDesempeno | null | undefined>(undefined);
    const [criterios, setCriterios] = useState<Record<string, number>>(() => Object.fromEntries((informe?.criterios ?? []).map((c) => [c.id, c.puntaje])));
    const [calificacion, setCalificacion] = useState<number | null>(informe?.calificacion ?? null);
    const [observaciones, setObservaciones] = useState(informe?.contenido ?? '');
    const [analisis, setAnalisis] = useState<AnalisisDesempeno | null>(informe?.analisis ?? null);
    const [conIa, setConIa] = useState(informe?.analizadoConIa ?? false);
    const [titulo, setTitulo] = useState(informe?.titulo ?? '');
    const [fecha, setFecha] = useState(informe?.fecha ?? hoy);
    const [visibilidad, setVisibilidad] = useState<Visibilidad>(informe?.visibilidad ?? 'interno');
    const [archivo, setArchivo] = useState<File | null>(null);
    const [quitarArchivo, setQuitarArchivo] = useState(false);
    const [ocupado, setOcupado] = useState<'datos' | 'ia' | 'guardar' | null>(null);

    const parametrosCambiaron = !metricas || JSON.stringify(metricas.parametros) !== JSON.stringify(parametros);
    const listaCriterios = Object.entries(criterios)
        .filter(([, p]) => p >= 1)
        .map(([id, puntaje]) => ({ id, puntaje }));
    const tituloSugerido = `Informe de desempeño ${fechaCorta(parametros.desde)} – ${fechaCorta(parametros.hasta)}`;
    const periodoValido = parametros.desde && parametros.hasta && parametros.desde <= parametros.hasta;

    const recopilar = async () => {
        if (!periodoValido) return showToast('Revisá el período: la fecha hasta no puede ser anterior a la desde', 'error');
        setOcupado('datos');
        try {
            const r = await api<{ metricas: MetricasDesempeno; anterior: RegistroDesempeno | null }>(`/api/rrhh/desempeno/${operatorId}/datos`, {
                method: 'POST',
                json: { parametros, excluirId: informe?.id ?? null },
            });
            setMetricas(r.metricas);
            setAnterior(r.anterior);
        } catch (e: any) {
            showToast(e.message || 'No se pudieron recopilar los datos', 'error');
        } finally {
            setOcupado(null);
        }
    };

    const analizar = async () => {
        if (!periodoValido) return showToast('Revisá el período: la fecha hasta no puede ser anterior a la desde', 'error');
        setOcupado('ia');
        try {
            const r = await api<{ metricas: MetricasDesempeno; anterior: RegistroDesempeno | null; analisis: AnalisisDesempeno }>(`/api/rrhh/desempeno/${operatorId}/analizar`, {
                method: 'POST',
                json: { parametros, calificacion, criterios: listaCriterios, observaciones: observaciones.trim() || null, excluirId: informe?.id ?? null },
            });
            setMetricas(r.metricas);
            setAnterior(r.anterior);
            setAnalisis(r.analisis);
            setConIa(true);
            if (!calificacion && r.analisis.calificacionSugerida) setCalificacion(r.analisis.calificacionSugerida);
            showToast('Análisis listo: revisalo y corregí lo que haga falta antes de guardar');
        } catch (e: any) {
            showToast(e.message || 'La IA no pudo analizar el informe', 'error');
        } finally {
            setOcupado(null);
        }
    };

    const guardar = async () => {
        if (!periodoValido) return showToast('Revisá el período del informe', 'error');
        if (archivo && archivo.size > ARCHIVO_DESEMPENO_MAX_BYTES) return showToast(`El archivo supera los ${ARCHIVO_DESEMPENO_MAX_BYTES / (1024 * 1024)} MB`, 'error');
        const datos: Record<string, unknown> = {
            titulo: titulo.trim() || tituloSugerido,
            fecha,
            visibilidad,
            contenido: observaciones.trim() || null,
            calificacion,
            criterios: listaCriterios,
            analisis,
            analizadoConIa: conIa,
        };
        if (!informe) datos.tipo = 'informe';
        // Los datos del período los recalcula el servidor: en un alta siempre, al editar solo si cambió el período
        if (!informe || parametrosCambiaron) datos.parametros = parametros;
        const fd = new FormData();
        fd.set('datos', JSON.stringify(datos));
        if (archivo) fd.set('archivo', archivo);
        if (quitarArchivo && !archivo) fd.set('quitarArchivo', '1');
        setOcupado('guardar');
        try {
            await api(informe ? `/api/rrhh/desempeno/registros/${informe.id}` : `/api/rrhh/desempeno/${operatorId}`, { method: informe ? 'PATCH' : 'POST', body: fd });
            showToast(informe ? 'Informe actualizado' : visibilidad === 'compartido' ? 'Informe guardado y compartido con la persona' : 'Informe guardado');
            onGuardado();
        } catch (e: any) {
            showToast(e.message || 'No se pudo guardar el informe', 'error');
        } finally {
            setOcupado(null);
        }
    };

    const cambiarPlan = (i: number, cambio: Partial<AnalisisDesempeno['planMejora'][number]>) =>
        analisis && setAnalisis({ ...analisis, planMejora: analisis.planMejora.map((p, j) => (j === i ? { ...p, ...cambio } : p)) });

    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!ocupado}
            size="full"
            title={informe ? 'Editar informe de desempeño' : 'Nuevo informe de desempeño'}
            description="Recopilá los datos del período, cargá tu evaluación y pedile a la IA el análisis y el plan de mejora."
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={!!ocupado}>
                        Cancelar
                    </Button>
                    <Button icon={<Save />} onClick={guardar} isLoading={ocupado === 'guardar'} disabled={!!ocupado && ocupado !== 'guardar'}>
                        Guardar informe
                    </Button>
                </>
            }
        >
            <div className="space-y-6">
                {/* 1. Período */}
                <section className="space-y-3">
                    <h3 className="text-heading text-foreground">1. Período y datos de la persona</h3>
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                        <Input label="Desde" type="date" value={parametros.desde} max={parametros.hasta} onChange={(e) => setParametros({ ...parametros, desde: e.target.value })} />
                        <Input label="Hasta" type="date" value={parametros.hasta} min={parametros.desde} onChange={(e) => setParametros({ ...parametros, hasta: e.target.value })} />
                        <Input
                            label="Hora de entrada"
                            type="time"
                            value={parametros.horaEntrada}
                            hint="Para contar llegadas tarde"
                            onChange={(e) => setParametros({ ...parametros, horaEntrada: e.target.value || '08:00' })}
                        />
                        <Input
                            label="Tolerancia (min)"
                            type="number"
                            min={0}
                            max={120}
                            value={parametros.toleranciaMin}
                            onChange={(e) => setParametros({ ...parametros, toleranciaMin: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })}
                        />
                        <Button variant={metricas && !parametrosCambiaron ? 'secondary' : 'primary'} icon={metricas ? <RefreshCw /> : <Database />} onClick={recopilar} isLoading={ocupado === 'datos'} disabled={!!ocupado}>
                            {metricas ? 'Volver a recopilar' : 'Recopilar datos'}
                        </Button>
                    </div>
                    {metricas && parametrosCambiaron && (
                        <p className="text-xs text-warning-700 dark:text-warning-300">Cambiaste el período o los parámetros: volvé a recopilar para ver los datos nuevos (al guardar se recalculan igual).</p>
                    )}
                    {metricas ? (
                        <MetricasVista m={metricas} />
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            Trae del sistema las horas trabajadas, faltas, carpetas médicas, llegadas tarde, proyectos, tareas, capacitaciones, vacaciones y llamados de atención del período.
                        </p>
                    )}
                    {anterior !== undefined && (
                        <p className="text-xs text-muted-foreground">
                            {anterior
                                ? `Se va a comparar con el informe del ${fechaCorta(anterior.periodoDesde)} al ${fechaCorta(anterior.periodoHasta)}${anterior.calificacion ? ` (calificación ${anterior.calificacion}/5)` : ''}.`
                                : 'No hay informes anteriores: este queda como línea de base para comparar los próximos.'}
                        </p>
                    )}
                </section>

                {/* 2. Evaluación */}
                <section className="space-y-3 border-t border-border pt-5">
                    <h3 className="text-heading text-foreground">2. Tu evaluación</h3>
                    <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
                        {CRITERIOS.map((c) => (
                            <fieldset key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                                <legend className="sr-only">{c.label}</legend>
                                <span className="text-sm text-foreground">{c.label}</span>
                                <Puntaje valor={criterios[c.id] ?? 0} onChange={(v) => setCriterios({ ...criterios, [c.id]: v })} etiqueta={c.label} />
                            </fieldset>
                        ))}
                    </div>
                    <div className="grid gap-3 md:grid-cols-[minmax(0,16rem)_1fr] items-start">
                        <Select label="Calificación general" value={calificacion ?? ''} onChange={(e) => setCalificacion(e.target.value ? Number(e.target.value) : null)}>
                            <option value="">Sin calificar</option>
                            {[5, 4, 3, 2, 1].map((n) => (
                                <option key={n} value={n}>
                                    {n} · {CALIFICACION_INFO[n].label}
                                </option>
                            ))}
                        </Select>
                        <Textarea
                            label="Observaciones del evaluador"
                            rows={3}
                            value={observaciones}
                            maxLength={6000}
                            onChange={(e) => setObservaciones(e.target.value)}
                            placeholder="Lo que viste en obra: calidad, actitud, seguridad, trato con clientes y compañeros, logros puntuales…"
                        />
                    </div>
                    {analisis?.calificacionSugerida && analisis.calificacionSugerida !== calificacion && (
                        <p className="text-xs text-muted-foreground flex items-center gap-2">
                            La IA sugiere <CalificacionBadge valor={analisis.calificacionSugerida} />
                            <button type="button" className="text-brand-600 hover:underline" onClick={() => setCalificacion(analisis.calificacionSugerida)}>
                                Usar
                            </button>
                        </p>
                    )}
                </section>

                {/* 3. Análisis */}
                <section className="space-y-3 border-t border-border pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-heading text-foreground flex items-center gap-2">
                            3. Análisis y plan de mejora {conIa && <Badge tone="brand">Generado con IA, revisado por vos</Badge>}
                        </h3>
                        <div className="flex flex-wrap gap-2">
                            {!analisis && (
                                <Button variant="ghost" icon={<PenLine />} onClick={() => setAnalisis(analisisVacio())} disabled={!!ocupado}>
                                    Escribir sin IA
                                </Button>
                            )}
                            <Button variant={analisis ? 'secondary' : 'tonal'} icon={<Sparkles />} onClick={analizar} isLoading={ocupado === 'ia'} disabled={!!ocupado}>
                                {analisis ? 'Volver a analizar con IA' : 'Analizar con IA'}
                            </Button>
                        </div>
                    </div>
                    {ocupado === 'ia' && <p className="text-sm text-muted-foreground">La IA está leyendo los datos del período, tu evaluación y el informe anterior. Tarda unos segundos…</p>}
                    {!analisis ? (
                        <p className="text-sm text-muted-foreground">
                            La IA redacta un resumen, fortalezas, aspectos a mejorar y alertas, propone un plan de mejora medible y compara con el informe anterior. Las carpetas médicas se informan como
                            ausencias justificadas y no bajan la evaluación. A la IA no le llegan el nombre ni los datos personales.
                        </p>
                    ) : (
                        <div className="space-y-4">
                            <Textarea label="Resumen" rows={4} value={analisis.resumen} onChange={(e) => setAnalisis({ ...analisis, resumen: e.target.value })} />
                            <div className="grid gap-3 md:grid-cols-3">
                                <Textarea label="Fortalezas" hint="Una por línea" rows={5} value={lineas(analisis.fortalezas)} onChange={(e) => setAnalisis({ ...analisis, fortalezas: deLineas(e.target.value) })} />
                                <Textarea
                                    label="Aspectos a mejorar"
                                    hint="Uno por línea"
                                    rows={5}
                                    value={lineas(analisis.aspectosAMejorar)}
                                    onChange={(e) => setAnalisis({ ...analisis, aspectosAMejorar: deLineas(e.target.value) })}
                                />
                                <Textarea label="Alertas" hint="Una por línea" rows={5} value={lineas(analisis.alertas)} onChange={(e) => setAnalisis({ ...analisis, alertas: deLineas(e.target.value) })} />
                            </div>

                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <h4 className="eyebrow">Plan de mejora</h4>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        icon={<Plus />}
                                        onClick={() => setAnalisis({ ...analisis, planMejora: [...analisis.planMejora, { objetivo: '', acciones: [], indicador: '', plazo: '', responsable: '' }] })}
                                    >
                                        Agregar objetivo
                                    </Button>
                                </div>
                                {analisis.planMejora.length === 0 && <p className="text-sm text-muted-foreground">Sin objetivos. Agregá al menos uno si hay aspectos a mejorar.</p>}
                                {analisis.planMejora.map((p, i) => (
                                    <div key={i} className="rounded-xl border border-border p-3 grid gap-3 md:grid-cols-6">
                                        <div className="md:col-span-5">
                                            <Input label={`Objetivo ${i + 1}`} value={p.objetivo} maxLength={400} onChange={(e) => cambiarPlan(i, { objetivo: e.target.value })} />
                                        </div>
                                        <div className="flex items-end justify-end">
                                            <Button
                                                variant="danger-ghost"
                                                size="icon-sm"
                                                icon={<Trash2 />}
                                                aria-label={`Quitar objetivo ${i + 1}`}
                                                onClick={() => setAnalisis({ ...analisis, planMejora: analisis.planMejora.filter((_, j) => j !== i) })}
                                            />
                                        </div>
                                        <div className="md:col-span-6">
                                            <Textarea label="Acciones" hint="Una por línea" rows={3} value={lineas(p.acciones)} onChange={(e) => cambiarPlan(i, { acciones: deLineas(e.target.value) })} />
                                        </div>
                                        <div className="md:col-span-2">
                                            <Input label="Indicador" value={p.indicador} maxLength={400} onChange={(e) => cambiarPlan(i, { indicador: e.target.value })} />
                                        </div>
                                        <div className="md:col-span-2">
                                            <Input label="Plazo" value={p.plazo} maxLength={120} onChange={(e) => cambiarPlan(i, { plazo: e.target.value })} />
                                        </div>
                                        <div className="md:col-span-2">
                                            <Input label="Responsable" value={p.responsable} maxLength={160} onChange={(e) => cambiarPlan(i, { responsable: e.target.value })} />
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="grid gap-3 md:grid-cols-[minmax(0,16rem)_1fr] items-start">
                                <Select
                                    label="Cambio respecto del informe anterior"
                                    value={analisis.comparacion.tendencia}
                                    onChange={(e) => setAnalisis({ ...analisis, comparacion: { ...analisis.comparacion, tendencia: e.target.value as AnalisisDesempeno['comparacion']['tendencia'] } })}
                                >
                                    {Object.entries(TENDENCIA_INFO).map(([k, v]) => (
                                        <option key={k} value={k}>
                                            {v.label}
                                        </option>
                                    ))}
                                </Select>
                                <Textarea
                                    label="Análisis de los cambios"
                                    rows={3}
                                    value={analisis.comparacion.resumen}
                                    onChange={(e) => setAnalisis({ ...analisis, comparacion: { ...analisis.comparacion, resumen: e.target.value } })}
                                />
                            </div>
                            {analisis.comparacion.cambios.length > 0 && (
                                <ul className="space-y-1 text-sm">
                                    {analisis.comparacion.cambios.map((c, i) => (
                                        <li key={i} className="flex flex-wrap items-center gap-2">
                                            <Badge tone={TENDENCIA_INFO[c.tendencia]?.tone ?? 'neutral'}>{TENDENCIA_INFO[c.tendencia]?.label ?? c.tendencia}</Badge>
                                            <span className="font-medium">{c.aspecto}:</span>
                                            <span className="text-muted-foreground">{c.antes}</span>→<span>{c.ahora}</span>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                icon={<Trash2 />}
                                                aria-label={`Quitar ${c.aspecto}`}
                                                onClick={() => setAnalisis({ ...analisis, comparacion: { ...analisis.comparacion, cambios: analisis.comparacion.cambios.filter((_, j) => j !== i) } })}
                                            />
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                </section>

                {/* 4. Datos del informe */}
                <section className="space-y-3 border-t border-border pt-5">
                    <h3 className="text-heading text-foreground">4. Guardar</h3>
                    <div className="grid gap-3 md:grid-cols-4">
                        <div className="md:col-span-2">
                            <Input label="Título" value={titulo} maxLength={160} placeholder={tituloSugerido} onChange={(e) => setTitulo(e.target.value)} />
                        </div>
                        <Input label="Fecha del informe" type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoy)} />
                        <Select label="Visibilidad" value={visibilidad} hint={VISIBILIDAD_INFO[visibilidad].ayuda} onChange={(e) => setVisibilidad(e.target.value as Visibilidad)}>
                            {VISIBILIDADES.map((v) => (
                                <option key={v} value={v}>
                                    {VISIBILIDAD_INFO[v].label}
                                </option>
                            ))}
                        </Select>
                    </div>
                    {adjuntos ? (
                        <div className="space-y-1">
                            <Input
                                label={informe?.tieneArchivo ? 'Reemplazar informe firmado (PDF o imagen)' : 'Informe firmado escaneado (opcional, PDF o imagen)'}
                                type="file"
                                accept="application/pdf,image/jpeg,image/png,image/webp"
                                onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
                            />
                            {informe?.tieneArchivo && !archivo && (
                                <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                                    <input type="checkbox" checked={quitarArchivo} onChange={(e) => setQuitarArchivo(e.target.checked)} />
                                    Quitar el archivo actual ({informe.archivoNombre})
                                </label>
                            )}
                        </div>
                    ) : (
                        <p className="text-xs text-muted-foreground">El almacenamiento de archivos no está configurado: el informe se guarda sin escaneo.</p>
                    )}
                </section>
            </div>
        </Dialog>
    );
}

/** Puntaje de 1 a 5 (tocar el mismo valor lo borra). */
function Puntaje({ valor, onChange, etiqueta }: { valor: number; onChange: (v: number) => void; etiqueta: string }) {
    return (
        <div role="radiogroup" aria-label={etiqueta} className="inline-flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
                <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={valor === n}
                    aria-label={`${n}: ${CALIFICACION_INFO[n].label}`}
                    title={CALIFICACION_INFO[n].label}
                    onClick={() => onChange(valor === n ? 0 : n)}
                    className={`w-8 h-8 rounded-lg border text-[13px] font-medium tabular-nums transition-colors ${
                        n <= valor ? 'bg-brand-600 border-brand-600 text-white' : 'bg-card border-border text-muted-foreground hover:border-brand-400'
                    }`}
                >
                    {n}
                </button>
            ))}
        </div>
    );
}
