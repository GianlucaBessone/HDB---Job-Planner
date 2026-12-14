'use client';

import { AlertTriangle, CheckCircle2, ExternalLink, Target, TrendingUp } from 'lucide-react';
import { Badge, Stat } from '@/components/ui';
import {
    CALIFICACION_INFO,
    CRITERIOS,
    TENDENCIA_INFO,
    type AnalisisDesempeno,
    type MetricasDesempeno,
} from '@/lib/desempenoTipos';

/** Vistas de solo lectura del desempeño: datos del período, análisis y escaneos. */

export const fechaCorta = (f: string | null | undefined) => (f ? new Date(`${f.slice(0, 10)}T12:00:00`).toLocaleDateString('es-AR') : '—');
const num = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesCorto = (ym: string) => `${MESES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

export function CalificacionBadge({ valor }: { valor: number | null | undefined }) {
    if (!valor) return null;
    const c = CALIFICACION_INFO[valor];
    return (
        <Badge tone={c?.tone ?? 'neutral'}>
            {valor}/5 · {c?.label}
        </Badge>
    );
}

function Titulo({ children }: { children: React.ReactNode }) {
    return <h3 className="eyebrow mb-2">{children}</h3>;
}

/** Datos del período que se recopilaron para el informe. */
export function MetricasVista({ m }: { m: MetricasDesempeno }) {
    const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : '—');
    const otras = m.ausencias.otras.reduce((a, o) => a + o.dias, 0);
    return (
        <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Stat label="Horas trabajadas" value={`${num(m.horas.total)} h`} hint={`${m.horas.diasTrabajados} de ${m.diasHabiles} días hábiles · ${num(m.horas.promedioPorDia)} h/día${m.horas.extra ? ` · ${num(m.horas.extra)} h extra` : ''}`} />
                <Stat label="Faltas" value={m.ausencias.faltas} hint={otras ? `${otras} días con otras causas` : 'Sin otras causas'} tone={m.ausencias.faltas ? 'danger' : 'success'} />
                <Stat label="Carpetas médicas" value={m.ausencias.carpetasMedicas} hint="Ausencias justificadas" />
                <Stat
                    label="Llegadas tarde"
                    value={m.puntualidad.llegadasTarde}
                    hint={
                        m.puntualidad.marcadas !== undefined
                            ? `${m.puntualidad.marcadas} marcadas en control horario${m.puntualidad.llegadasTarde ? ` · ${m.puntualidad.minutosPromedioTarde} min de demora promedio` : ''}`
                            : `Después de ${m.parametros.horaEntrada} + ${m.parametros.toleranciaMin} min${m.puntualidad.llegadasTarde ? ` · ${m.puntualidad.minutosPromedioTarde} min de demora promedio` : ''}`
                    }
                    tone={m.puntualidad.llegadasTarde ? 'warning' : 'success'}
                />
                <Stat
                    label="Tareas a tiempo"
                    value={pct(m.tareas.aTiempo, m.tareas.completadas)}
                    hint={`${m.tareas.completadas} completadas · ${m.tareas.vencidasSinCompletar} vencidas sin completar`}
                    tone={m.tareas.vencidasSinCompletar ? 'warning' : 'neutral'}
                />
                <Stat
                    label="Capacitaciones"
                    value={m.formacion.capacitacionesAprobadas}
                    hint={`aprobadas${m.formacion.puntajePromedio !== null ? ` · promedio ${num(m.formacion.puntajePromedio)}` : ''}${m.formacion.capacitacionesPendientes ? ` · ${m.formacion.capacitacionesPendientes} pendientes` : ''}`}
                />
                <Stat label="Llamados de atención" value={m.llamadosAtencion.total} hint={m.llamadosAtencion.graves ? `${m.llamadosAtencion.graves} graves` : 'En el período'} tone={m.llamadosAtencion.total ? 'danger' : 'success'} />
                <Stat label="Proyectos" value={m.proyectos.filter((p) => !p.nombre.startsWith('Sin proyecto')).length} hint={`${m.vacaciones.dias} días de vacaciones · ${m.viajes} viajes`} />
            </div>

            <div className="grid gap-5 lg:grid-cols-2 items-start">
                <div>
                    <Titulo>Proyectos en los que participó</Titulo>
                    {m.proyectos.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Sin horas cargadas en el período.</p>
                    ) : (
                        <div className="overflow-x-auto rounded-xl border border-border">
                            <table className="w-full text-sm">
                                <thead className="bg-surface-sunken text-xs text-muted-foreground">
                                    <tr>
                                        <th className="text-left font-medium px-3 py-2">Proyecto</th>
                                        <th className="text-right font-medium px-3 py-2">Días</th>
                                        <th className="text-right font-medium px-3 py-2">Horas</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {m.proyectos.slice(0, 20).map((p) => (
                                        <tr key={p.nombre}>
                                            <td className="px-3 py-2">
                                                {p.codigo && <span className="font-mono text-xs text-muted-foreground mr-1.5">{p.codigo}</span>}
                                                {p.nombre}
                                            </td>
                                            <td className="px-3 py-2 text-right tabular-nums">{p.dias}</td>
                                            <td className="px-3 py-2 text-right tabular-nums">{num(p.horas)} h</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {m.horas.porMes.length > 1 && (
                        <div className="mt-4">
                            <Titulo>Horas por mes</Titulo>
                            <HorasPorMes datos={m.horas.porMes} />
                        </div>
                    )}
                </div>

                <div className="space-y-4 text-sm">
                    <div>
                        <Titulo>Ausencias y otros datos</Titulo>
                        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
                            {m.ausencias.otras.map((o) => (
                                <Fila key={o.causa} k={o.causa} v={`${o.dias} ${o.dias === 1 ? 'día' : 'días'}`} />
                            ))}
                            <Fila k="Días con ingreso registrado" v={m.puntualidad.diasConIngreso} />
                            <Fila k="Tareas con vencimiento en el período" v={m.tareas.asignadas} />
                            <Fila k="Competencias vigentes / vencidas" v={`${m.formacion.competenciasVigentes} / ${m.formacion.competenciasVencidas}`} />
                            <Fila k="Capacitaciones reprobadas" v={m.formacion.capacitacionesReprobadas} />
                            <Fila k="Sugerencias de mejora presentadas" v={m.sugerencias} />
                            <Fila k="Fichadas marcadas como sospechosas" v={m.fichadasObservadas} />
                        </dl>
                    </div>
                    <Fechas
                        titulo="Fechas de llegadas tarde"
                        items={m.puntualidad.fechas.map(
                            (f) => `${fechaCorta(f.fecha)} · ${f.ingreso} (+${f.minutos} min${f.origen === 'marcada' ? ', marcada' : f.origen === 'estimada' ? `, después de ${m.parametros.horaEntrada}` : ''})`
                        )}
                    />
                    <Fechas titulo="Fechas de faltas" items={m.ausencias.fechasFaltas.map(fechaCorta)} />
                    <Fechas titulo="Fechas de carpetas médicas" items={m.ausencias.fechasCarpetas.map(fechaCorta)} />
                    {m.llamadosAtencion.titulos.length > 0 && <Fechas titulo="Llamados de atención del período" items={m.llamadosAtencion.titulos} />}
                </div>
            </div>
        </div>
    );
}

function Fila({ k, v }: { k: string; v: React.ReactNode }) {
    return (
        <>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right tabular-nums text-foreground">{v}</dd>
        </>
    );
}

function Fechas({ titulo, items }: { titulo: string; items: string[] }) {
    if (!items.length) return null;
    return (
        <details className="group rounded-xl border border-border px-3 py-2">
            <summary className="cursor-pointer text-[13px] font-medium text-foreground">
                {titulo} ({items.length})
            </summary>
            <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {items.map((i) => (
                    <li key={i}>{i}</li>
                ))}
            </ul>
        </details>
    );
}

function HorasPorMes({ datos }: { datos: { mes: string; horas: number }[] }) {
    const max = Math.max(...datos.map((d) => d.horas), 1);
    return (
        <ul className="space-y-1.5" aria-label="Horas trabajadas por mes">
            {datos.map((d) => (
                <li key={d.mes} className="grid grid-cols-[3.5rem_1fr_4rem] items-center gap-2 text-xs">
                    <span className="text-muted-foreground">{mesCorto(d.mes)}</span>
                    <span className="h-2 rounded-full bg-surface-sunken overflow-hidden">
                        <span className="block h-full rounded-full bg-brand-500" style={{ width: `${(d.horas / max) * 100}%` }} />
                    </span>
                    <span className="text-right tabular-nums text-foreground">{num(d.horas)} h</span>
                </li>
            ))}
        </ul>
    );
}

/** Puntajes del evaluador por criterio. */
export function CriteriosVista({ criterios }: { criterios: { id: string; puntaje: number }[] }) {
    if (!criterios.length) return null;
    return (
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
            {CRITERIOS.filter((c) => criterios.some((x) => x.id === c.id)).map((c) => {
                const p = criterios.find((x) => x.id === c.id)!.puntaje;
                return (
                    <li key={c.id} className="flex items-center gap-3 text-sm">
                        <span className="flex-1 text-foreground">{c.label}</span>
                        <span className="flex gap-0.5" aria-label={`${p} de 5`}>
                            {[1, 2, 3, 4, 5].map((n) => (
                                <span key={n} className={`w-4 h-2 rounded-sm ${n <= p ? 'bg-brand-500' : 'bg-surface-sunken'}`} aria-hidden="true" />
                            ))}
                        </span>
                        <span className="w-6 text-right tabular-nums text-muted-foreground">{p}</span>
                    </li>
                );
            })}
        </ul>
    );
}

function Lista({ items, icono, tono }: { items: string[]; icono: React.ReactNode; tono: string }) {
    const limpios = items.filter(Boolean);
    if (!limpios.length) return <p className="text-sm text-muted-foreground">—</p>;
    return (
        <ul className="space-y-1.5">
            {limpios.map((t, i) => (
                <li key={i} className="flex gap-2 text-body text-foreground">
                    <span className={`mt-0.5 shrink-0 [&>svg]:w-4 [&>svg]:h-4 ${tono}`} aria-hidden="true">
                        {icono}
                    </span>
                    <span>{t}</span>
                </li>
            ))}
        </ul>
    );
}

/** Análisis del informe: resumen, fortalezas, aspectos a mejorar, alertas, plan de mejora y comparación. */
export function AnalisisVista({ a }: { a: AnalisisDesempeno }) {
    const t = TENDENCIA_INFO[a.comparacion.tendencia] ?? TENDENCIA_INFO.sin_anterior;
    return (
        <div className="space-y-5">
            {a.resumen && <p className="text-body text-foreground whitespace-pre-line">{a.resumen}</p>}
            <div className="grid gap-5 md:grid-cols-2">
                <div>
                    <Titulo>Fortalezas</Titulo>
                    <Lista items={a.fortalezas} icono={<CheckCircle2 />} tono="text-success-600 dark:text-success-400" />
                </div>
                <div>
                    <Titulo>Aspectos a mejorar</Titulo>
                    <Lista items={a.aspectosAMejorar} icono={<TrendingUp />} tono="text-warning-600 dark:text-warning-400" />
                </div>
            </div>
            {a.alertas.filter(Boolean).length > 0 && (
                <div className="rounded-xl border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/40 px-4 py-3">
                    <Titulo>Alertas</Titulo>
                    <Lista items={a.alertas} icono={<AlertTriangle />} tono="text-danger-600 dark:text-danger-400" />
                </div>
            )}

            <div>
                <Titulo>Plan de mejora</Titulo>
                {a.planMejora.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Sin plan de mejora.</p>
                ) : (
                    <ol className="space-y-3">
                        {a.planMejora.map((p, i) => (
                            <li key={i} className="rounded-xl border border-border px-4 py-3 space-y-2">
                                <p className="flex gap-2 text-[13px] font-semibold text-foreground">
                                    <Target className="w-4 h-4 mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
                                    {i + 1}. {p.objetivo}
                                </p>
                                {p.acciones.filter(Boolean).length > 0 && (
                                    <ul className="list-disc pl-10 text-body text-foreground space-y-0.5">
                                        {p.acciones.filter(Boolean).map((ac, j) => (
                                            <li key={j}>{ac}</li>
                                        ))}
                                    </ul>
                                )}
                                <dl className="grid sm:grid-cols-3 gap-2 pl-6 text-xs">
                                    <div>
                                        <dt className="text-muted-foreground">Indicador</dt>
                                        <dd className="text-foreground">{p.indicador || '—'}</dd>
                                    </div>
                                    <div>
                                        <dt className="text-muted-foreground">Plazo</dt>
                                        <dd className="text-foreground">{p.plazo || '—'}</dd>
                                    </div>
                                    <div>
                                        <dt className="text-muted-foreground">Responsable</dt>
                                        <dd className="text-foreground">{p.responsable || '—'}</dd>
                                    </div>
                                </dl>
                            </li>
                        ))}
                    </ol>
                )}
            </div>

            <div>
                <div className="flex items-center gap-2 mb-2">
                    <h3 className="eyebrow">Comparación con el informe anterior</h3>
                    <Badge tone={t.tone}>{t.label}</Badge>
                </div>
                {a.comparacion.resumen && <p className="text-body text-foreground whitespace-pre-line mb-3">{a.comparacion.resumen}</p>}
                {a.comparacion.cambios.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-border">
                        <table className="w-full text-sm">
                            <thead className="bg-surface-sunken text-xs text-muted-foreground">
                                <tr>
                                    <th className="text-left font-medium px-3 py-2">Aspecto</th>
                                    <th className="text-left font-medium px-3 py-2">Antes</th>
                                    <th className="text-left font-medium px-3 py-2">Ahora</th>
                                    <th className="text-left font-medium px-3 py-2">Tendencia</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {a.comparacion.cambios.map((c, i) => (
                                    <tr key={i}>
                                        <td className="px-3 py-2 font-medium">{c.aspecto}</td>
                                        <td className="px-3 py-2 text-muted-foreground">{c.antes}</td>
                                        <td className="px-3 py-2">{c.ahora}</td>
                                        <td className="px-3 py-2">
                                            <Badge tone={TENDENCIA_INFO[c.tendencia]?.tone ?? 'neutral'}>{TENDENCIA_INFO[c.tendencia]?.label ?? c.tendencia}</Badge>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}

/** Escaneo (PDF o imagen) visto dentro de la app. */
export function ArchivoVisor({ url, tipo, nombre }: { url: string; tipo: string | null; nombre: string | null }) {
    const esPdf = tipo === 'application/pdf' || /\.pdf$/i.test(nombre || '');
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="eyebrow truncate">Documento escaneado{nombre ? ` · ${nombre}` : ''}</h3>
                <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm shrink-0">
                    <ExternalLink className="w-4 h-4" aria-hidden="true" /> Abrir aparte
                </a>
            </div>
            {esPdf ? (
                <iframe src={url} title={nombre || 'Documento escaneado'} className="w-full h-[70dvh] rounded-lg border border-border bg-white" />
            ) : (
                <div className="flex items-center justify-center rounded-lg bg-surface-sunken p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={nombre || 'Documento escaneado'} className="max-h-[70dvh] w-auto object-contain" />
                </div>
            )}
        </div>
    );
}
