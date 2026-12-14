'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCheck, ClipboardList, FileWarning, Lock, NotebookPen, Paperclip, Pencil, Share2, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Button, ConfirmDialogBase, Dialog, EmptyState, ErrorState, Input, LoadingState, Panel, SegmentedControl, Select, Stat, Textarea } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api } from '@/components/presupuestosServicio/cliente';
import {
    ARCHIVO_DESEMPENO_MAX_BYTES,
    CALIFICACION_INFO,
    GRAVEDAD_INFO,
    GRAVEDADES,
    hoyArgentina,
    sumarMeses,
    TENDENCIA_INFO,
    TIPO_REGISTRO_INFO,
    VISIBILIDAD_INFO,
    VISIBILIDADES,
    type Gravedad,
    type HistorialDesempeno,
    type RegistroDesempeno,
    type TipoRegistro,
    type Visibilidad,
} from '@/lib/desempenoTipos';
import InformeEditor from './InformeEditor';
import { AnalisisVista, ArchivoVisor, CalificacionBadge, CriteriosVista, fechaCorta, MetricasVista } from './vistas';

/**
 * Pestaña "Desempeño" de la ficha de la persona: historial de informes de desempeño, llamados de atención y notas de
 * RRHH. Quien gestiona crea informes asistidos por IA, llamados y notas; la persona ve sus llamados de atención y lo
 * que se compartió con ella, y deja constancia de que lo leyó. Documentación: docs/rrhh/DESEMPENO.md.
 */

type Filtro = 'todos' | TipoRegistro;
const ICONO: Record<TipoRegistro, React.ReactNode> = { informe: <ClipboardList />, llamado_atencion: <FileWarning />, nota: <NotebookPen /> };
const urlArchivo = (id: string) => `/api/rrhh/desempeno/registros/${id}/archivo`;

export default function DesempenoFicha({ operatorId }: { operatorId: string }) {
    const [datos, setDatos] = useState<HistorialDesempeno | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [filtro, setFiltro] = useState<Filtro>('todos');
    const [abierto, setAbierto] = useState<RegistroDesempeno | null>(null);
    const [informe, setInforme] = useState<{ registro: RegistroDesempeno | null } | null>(null);
    const [registro, setRegistro] = useState<{ tipo: 'llamado_atencion' | 'nota'; registro: RegistroDesempeno | null } | null>(null);
    const [borrando, setBorrando] = useState<RegistroDesempeno | null>(null);
    const [ocupado, setOcupado] = useState(false);

    const cargar = useCallback(async () => {
        try {
            setDatos(await api<HistorialDesempeno>(`/api/rrhh/desempeno/${operatorId}`));
            setError(null);
        } catch (e: any) {
            setError(e.message || 'No se pudo cargar el desempeño');
        }
    }, [operatorId]);

    useEffect(() => {
        cargar();
    }, [cargar]);

    const registros = useMemo(() => datos?.registros ?? [], [datos]);
    const informes = registros.filter((r) => r.tipo === 'informe');
    const ultimoInforme = useMemo(() => [...informes].sort((a, b) => (b.periodoHasta || b.fecha).localeCompare(a.periodoHasta || a.fecha))[0] ?? null, [informes]);
    const haceUnAnio = sumarMeses(hoyArgentina(), -12);
    const llamados12 = registros.filter((r) => r.tipo === 'llamado_atencion' && r.fecha >= haceUnAnio);
    const sinLeer = registros.filter((r) => !r.conocidoAt);
    const visibles = filtro === 'todos' ? registros : registros.filter((r) => r.tipo === filtro);
    const cuenta = (t: TipoRegistro) => registros.filter((r) => r.tipo === t).length;

    const tomarConocimiento = async (r: RegistroDesempeno) => {
        setOcupado(true);
        try {
            const { conocidoAt } = await api<{ conocidoAt: string }>(`/api/rrhh/desempeno/registros/${r.id}/conocimiento`, { method: 'POST' });
            showToast('Quedó registrado que lo leíste');
            setAbierto({ ...r, conocidoAt });
            await cargar();
        } catch (e: any) {
            showToast(e.message || 'No se pudo registrar', 'error');
        } finally {
            setOcupado(false);
        }
    };

    const borrar = async () => {
        if (!borrando) return;
        setOcupado(true);
        try {
            await api(`/api/rrhh/desempeno/registros/${borrando.id}`, { method: 'DELETE' });
            showToast('Registro borrado');
            setBorrando(null);
            setAbierto(null);
            await cargar();
        } catch (e: any) {
            showToast(e.message || 'No se pudo borrar', 'error');
        } finally {
            setOcupado(false);
        }
    };

    const editar = (r: RegistroDesempeno) => {
        setAbierto(null);
        if (r.tipo === 'informe') setInforme({ registro: r });
        else setRegistro({ tipo: r.tipo, registro: r });
    };

    if (error) return <ErrorState title="No se pudo cargar el desempeño" description={error} />;
    if (!datos) return <LoadingState label="Cargando desempeño…" />;

    const tendencia = ultimoInforme?.analisis?.comparacion?.tendencia;

    return (
        <div className="w-full space-y-5">
            {datos.propia ? (
                <p className="text-sm text-muted-foreground">Acá ves tus llamados de atención y los informes y notas que RRHH compartió con vos. Al abrir uno, dejá constancia de que lo leíste.</p>
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <Stat
                        label="Último informe"
                        value={ultimoInforme?.calificacion ? `${ultimoInforme.calificacion}/5` : ultimoInforme ? 'Sin calificar' : '—'}
                        hint={ultimoInforme ? [ultimoInforme.calificacion ? CALIFICACION_INFO[ultimoInforme.calificacion]?.label : null, `al ${fechaCorta(ultimoInforme.periodoHasta || ultimoInforme.fecha)}`].filter(Boolean).join(' · ') : 'Todavía no hay informes'}
                    />
                    <Stat label="Evolución" value={tendencia ? TENDENCIA_INFO[tendencia].label : '—'} hint="Respecto del informe anterior" tone={tendencia === 'mejora' ? 'success' : tendencia === 'empeora' ? 'danger' : 'neutral'} />
                    <Stat label="Llamados de atención" value={llamados12.length} hint="Últimos 12 meses" tone={llamados12.length ? 'danger' : 'success'} />
                    <Stat label="Sin leer por la persona" value={sinLeer.filter((r) => r.tipo === 'llamado_atencion' || r.visibilidad === 'compartido').length} hint="Llamados y registros compartidos" />
                </div>
            )}

            <Panel
                title="Historial de desempeño"
                description="Informes de desempeño, llamados de atención y notas de RRHH"
                padded={false}
                actions={
                    datos.gestiona && (
                        <div className="flex flex-wrap gap-2">
                            <Button size="sm" variant="secondary" icon={<NotebookPen />} onClick={() => setRegistro({ tipo: 'nota', registro: null })}>
                                Nota de RRHH
                            </Button>
                            <Button size="sm" variant="secondary" icon={<FileWarning />} onClick={() => setRegistro({ tipo: 'llamado_atencion', registro: null })}>
                                Llamado de atención
                            </Button>
                            <Button size="sm" icon={<Sparkles />} onClick={() => setInforme({ registro: null })}>
                                Nuevo informe
                            </Button>
                        </div>
                    )
                }
            >
                {registros.length > 0 && (
                    <div className="px-4 py-3 border-b border-border overflow-x-auto">
                        <SegmentedControl<Filtro>
                            label="Filtrar por tipo"
                            value={filtro}
                            onChange={setFiltro}
                            options={[
                                { value: 'todos', label: `Todos (${registros.length})` },
                                { value: 'informe', label: `Informes (${cuenta('informe')})` },
                                { value: 'llamado_atencion', label: `Llamados (${cuenta('llamado_atencion')})` },
                                { value: 'nota', label: `Notas (${cuenta('nota')})` },
                            ]}
                        />
                    </div>
                )}
                {visibles.length === 0 ? (
                    <EmptyState
                        icon={<ClipboardList />}
                        title={registros.length ? 'Nada de este tipo' : datos.propia ? 'Sin registros' : 'Sin historial de desempeño'}
                        description={datos.propia ? 'No tenés llamados de atención ni registros compartidos.' : datos.gestiona ? 'Creá el primer informe de desempeño: la IA junta los datos del período y propone un plan de mejora.' : undefined}
                    />
                ) : (
                    <ul className="divide-y divide-border">
                        {visibles.map((r) => (
                            <li key={r.id}>
                                <button type="button" onClick={() => setAbierto(r)} className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-surface-sunken focus-visible:bg-surface-sunken transition-colors">
                                    <span className={`mt-0.5 shrink-0 [&>svg]:w-5 [&>svg]:h-5 ${r.tipo === 'llamado_atencion' ? 'text-danger-600' : r.tipo === 'informe' ? 'text-brand-600' : 'text-info-600'}`} aria-hidden="true">
                                        {ICONO[r.tipo]}
                                    </span>
                                    <span className="min-w-0 flex-1 space-y-1">
                                        <span className="block text-[13px] font-medium text-foreground">{r.titulo}</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {TIPO_REGISTRO_INFO[r.tipo].corto} · {fechaCorta(r.fecha)}
                                            {r.tipo === 'informe' && r.periodoDesde ? ` · período ${fechaCorta(r.periodoDesde)} – ${fechaCorta(r.periodoHasta)}` : ''}
                                            {r.creadoPorNombre ? ` · ${r.creadoPorNombre}` : ''}
                                        </span>
                                        <span className="flex flex-wrap items-center gap-1.5">
                                            {r.tipo === 'informe' && <CalificacionBadge valor={r.calificacion} />}
                                            {r.gravedad && <Badge tone={GRAVEDAD_INFO[r.gravedad].tone}>{GRAVEDAD_INFO[r.gravedad].label}</Badge>}
                                            {!datos.propia && r.tipo !== 'llamado_atencion' && <VisibilidadBadge v={r.visibilidad} />}
                                            {(r.tipo === 'llamado_atencion' || r.visibilidad === 'compartido') &&
                                                (r.conocidoAt ? (
                                                    <Badge tone="success">Leído {fechaCorta(r.conocidoAt)}</Badge>
                                                ) : (
                                                    <Badge tone="warning">{datos.propia ? 'Pendiente de leer' : 'Sin leer'}</Badge>
                                                ))}
                                            {r.tieneArchivo && (
                                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                                    <Paperclip className="w-3.5 h-3.5" aria-hidden="true" /> Escaneo
                                                </span>
                                            )}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </Panel>

            {abierto && (
                <DetalleRegistro
                    r={abierto}
                    propia={datos.propia}
                    gestiona={datos.gestiona}
                    ocupado={ocupado}
                    onClose={() => setAbierto(null)}
                    onLeido={() => tomarConocimiento(abierto)}
                    onEditar={() => editar(abierto)}
                    onBorrar={() => setBorrando(abierto)}
                />
            )}
            {informe && (
                <InformeEditor
                    operatorId={operatorId}
                    informe={informe.registro}
                    ultimoInforme={ultimoInforme}
                    adjuntos={datos.adjuntos}
                    onClose={() => setInforme(null)}
                    onGuardado={async () => {
                        setInforme(null);
                        await cargar();
                    }}
                />
            )}
            {registro && (
                <RegistroDialog
                    operatorId={operatorId}
                    tipo={registro.tipo}
                    registro={registro.registro}
                    adjuntos={datos.adjuntos}
                    onClose={() => setRegistro(null)}
                    onGuardado={async () => {
                        setRegistro(null);
                        await cargar();
                    }}
                />
            )}
            <ConfirmDialogBase
                open={!!borrando}
                onCancel={() => setBorrando(null)}
                onConfirm={borrar}
                loading={ocupado}
                title={`¿Borrar "${borrando?.titulo}"?`}
                message={`Se borra del historial${borrando?.tieneArchivo ? ' junto con el escaneo' : ''}. No se puede deshacer.`}
                confirmLabel="Borrar"
                cancelLabel="Volver"
            />
        </div>
    );
}

function VisibilidadBadge({ v }: { v: Visibilidad }) {
    return v === 'compartido' ? (
        <Badge tone="info">
            <Share2 className="w-3 h-3" aria-hidden="true" /> Compartido
        </Badge>
    ) : (
        <Badge tone="neutral">
            <Lock className="w-3 h-3" aria-hidden="true" /> Interno
        </Badge>
    );
}

function DetalleRegistro({
    r,
    propia,
    gestiona,
    ocupado,
    onClose,
    onLeido,
    onEditar,
    onBorrar,
}: {
    r: RegistroDesempeno;
    propia: boolean;
    gestiona: boolean;
    ocupado: boolean;
    onClose: () => void;
    onLeido: () => void;
    onEditar: () => void;
    onBorrar: () => void;
}) {
    const puedeConfirmar = propia && !r.conocidoAt;
    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!ocupado}
            size={r.tipo === 'informe' || r.tieneArchivo ? 'full' : 'lg'}
            title={r.titulo}
            description={[
                TIPO_REGISTRO_INFO[r.tipo].label,
                fechaCorta(r.fecha),
                r.tipo === 'informe' && r.periodoDesde ? `Período ${fechaCorta(r.periodoDesde)} – ${fechaCorta(r.periodoHasta)}` : null,
                r.creadoPorNombre ? `Cargado por ${r.creadoPorNombre}` : null,
            ]
                .filter(Boolean)
                .join(' · ')}
            footer={
                <>
                    {gestiona && (
                        <>
                            <Button variant="danger-ghost" icon={<Trash2 />} onClick={onBorrar} disabled={ocupado}>
                                Borrar
                            </Button>
                            <Button variant="secondary" icon={<Pencil />} onClick={onEditar} disabled={ocupado}>
                                Editar
                            </Button>
                        </>
                    )}
                    {puedeConfirmar ? (
                        <Button icon={<CheckCheck />} onClick={onLeido} isLoading={ocupado}>
                            Tomé conocimiento
                        </Button>
                    ) : (
                        <Button variant={gestiona ? 'primary' : 'secondary'} onClick={onClose}>
                            Cerrar
                        </Button>
                    )}
                </>
            }
        >
            <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={TIPO_REGISTRO_INFO[r.tipo].tone}>{TIPO_REGISTRO_INFO[r.tipo].corto}</Badge>
                    {r.tipo === 'informe' && <CalificacionBadge valor={r.calificacion} />}
                    {r.gravedad && <Badge tone={GRAVEDAD_INFO[r.gravedad].tone}>Gravedad {GRAVEDAD_INFO[r.gravedad].label.toLowerCase()}</Badge>}
                    {!propia && r.tipo !== 'llamado_atencion' && <VisibilidadBadge v={r.visibilidad} />}
                    {r.tipo === 'informe' && r.analizadoConIa && <Badge tone="brand">Asistido por IA</Badge>}
                    {(r.tipo === 'llamado_atencion' || r.visibilidad === 'compartido') && (
                        <Badge tone={r.conocidoAt ? 'success' : 'warning'}>
                            {r.conocidoAt ? `Leído por la persona el ${new Date(r.conocidoAt).toLocaleString('es-AR')}` : 'La persona todavía no confirmó la lectura'}
                        </Badge>
                    )}
                </div>

                {r.tipo !== 'informe' && r.contenido && <p className="text-body text-foreground whitespace-pre-line">{r.contenido}</p>}

                {r.tipo === 'informe' && (
                    <>
                        {r.criterios.length > 0 && (
                            <section>
                                <h3 className="eyebrow mb-2">Evaluación por criterio</h3>
                                <CriteriosVista criterios={r.criterios} />
                            </section>
                        )}
                        {r.contenido && (
                            <section>
                                <h3 className="eyebrow mb-2">Observaciones del evaluador</h3>
                                <p className="text-body text-foreground whitespace-pre-line">{r.contenido}</p>
                            </section>
                        )}
                        {r.analisis && (
                            <section className="border-t border-border pt-5">
                                <h3 className="text-heading text-foreground mb-3">Análisis y plan de mejora</h3>
                                <AnalisisVista a={r.analisis} />
                            </section>
                        )}
                        {r.metricas && (
                            <section className="border-t border-border pt-5">
                                <h3 className="text-heading text-foreground mb-3">Datos del período</h3>
                                <MetricasVista m={r.metricas} />
                            </section>
                        )}
                    </>
                )}

                {r.tieneArchivo && (
                    <section className={r.tipo === 'informe' ? 'border-t border-border pt-5' : undefined}>
                        <ArchivoVisor url={urlArchivo(r.id)} tipo={r.archivoTipo} nombre={r.archivoNombre} />
                    </section>
                )}

                {r.actualizadoPorNombre && <p className="text-xs text-muted-foreground">Última modificación: {r.actualizadoPorNombre}, {new Date(r.updatedAt).toLocaleString('es-AR')}</p>}
            </div>
        </Dialog>
    );
}

function RegistroDialog({
    operatorId,
    tipo,
    registro,
    adjuntos,
    onClose,
    onGuardado,
}: {
    operatorId: string;
    tipo: 'llamado_atencion' | 'nota';
    registro: RegistroDesempeno | null;
    adjuntos: boolean;
    onClose: () => void;
    onGuardado: () => void;
}) {
    const esLlamado = tipo === 'llamado_atencion';
    const [titulo, setTitulo] = useState(registro?.titulo ?? '');
    const [fecha, setFecha] = useState(registro?.fecha ?? hoyArgentina());
    const [gravedad, setGravedad] = useState<Gravedad>(registro?.gravedad ?? 'leve');
    const [visibilidad, setVisibilidad] = useState<Visibilidad>(registro?.visibilidad ?? 'interno');
    const [contenido, setContenido] = useState(registro?.contenido ?? '');
    const [archivo, setArchivo] = useState<File | null>(null);
    const [quitar, setQuitar] = useState(false);
    const [guardando, setGuardando] = useState(false);

    const guardar = async () => {
        if (!titulo.trim()) return showToast(esLlamado ? 'Poné el motivo del llamado de atención' : 'Poné un título a la nota', 'error');
        const quedaArchivo = !!archivo || (!!registro?.tieneArchivo && !quitar);
        if (!contenido.trim() && !quedaArchivo) return showToast('Escribí el contenido o adjuntá el escaneo', 'error');
        if (archivo && archivo.size > ARCHIVO_DESEMPENO_MAX_BYTES) return showToast(`El archivo supera los ${ARCHIVO_DESEMPENO_MAX_BYTES / (1024 * 1024)} MB`, 'error');
        const datos: Record<string, unknown> = { titulo: titulo.trim(), fecha, contenido: contenido.trim() || null };
        if (!registro) datos.tipo = tipo;
        if (esLlamado) datos.gravedad = gravedad;
        else datos.visibilidad = visibilidad;
        const fd = new FormData();
        fd.set('datos', JSON.stringify(datos));
        if (archivo) fd.set('archivo', archivo);
        if (quitar && !archivo) fd.set('quitarArchivo', '1');
        setGuardando(true);
        try {
            await api(registro ? `/api/rrhh/desempeno/registros/${registro.id}` : `/api/rrhh/desempeno/${operatorId}`, { method: registro ? 'PATCH' : 'POST', body: fd });
            showToast(registro ? 'Registro actualizado' : esLlamado ? 'Llamado de atención registrado: la persona recibe un aviso' : 'Nota guardada');
            onGuardado();
        } catch (e: any) {
            showToast(e.message || 'No se pudo guardar', 'error');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!guardando}
            size="lg"
            title={`${registro ? 'Editar' : 'Nuevo'} ${esLlamado ? 'llamado de atención' : 'nota de RRHH'}`}
            description={esLlamado ? 'La persona lo ve en su ficha y recibe un aviso. Podés escribirlo o subir el escrito firmado escaneado.' : 'Interna (solo supervisión, RRHH y administración) o compartida con la persona.'}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={guardando}>
                        Cancelar
                    </Button>
                    <Button onClick={guardar} isLoading={guardando}>
                        Guardar
                    </Button>
                </>
            }
        >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                    <Input
                        label={esLlamado ? 'Motivo' : 'Título'}
                        value={titulo}
                        maxLength={160}
                        onChange={(e) => setTitulo(e.target.value)}
                        placeholder={esLlamado ? 'Ej.: Llegadas tarde reiteradas, no uso de EPP en obra' : 'Ej.: Entrevista de seguimiento, reconocimiento'}
                    />
                </div>
                <Input label={esLlamado ? 'Fecha del hecho' : 'Fecha'} type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoyArgentina())} />
                {esLlamado ? (
                    <Select label="Gravedad" value={gravedad} onChange={(e) => setGravedad(e.target.value as Gravedad)}>
                        {GRAVEDADES.map((g) => (
                            <option key={g} value={g}>
                                {GRAVEDAD_INFO[g].label}
                            </option>
                        ))}
                    </Select>
                ) : (
                    <Select label="Visibilidad" value={visibilidad} hint={VISIBILIDAD_INFO[visibilidad].ayuda} onChange={(e) => setVisibilidad(e.target.value as Visibilidad)}>
                        {VISIBILIDADES.map((v) => (
                            <option key={v} value={v}>
                                {VISIBILIDAD_INFO[v].label}
                            </option>
                        ))}
                    </Select>
                )}
                <div className="sm:col-span-2">
                    <Textarea
                        label={esLlamado ? 'Descripción' : 'Nota'}
                        rows={6}
                        value={contenido}
                        maxLength={20000}
                        onChange={(e) => setContenido(e.target.value)}
                        placeholder={esLlamado ? 'Qué pasó, cuándo y dónde, y qué se espera de acá en adelante. Si subís el escrito escaneado, podés dejarlo vacío.' : undefined}
                    />
                </div>
                <div className="sm:col-span-2 space-y-1">
                    {adjuntos ? (
                        <>
                            <Input
                                label={registro?.tieneArchivo ? 'Reemplazar escaneo (PDF o imagen)' : 'Escrito escaneado (PDF o imagen)'}
                                type="file"
                                accept="application/pdf,image/jpeg,image/png,image/webp"
                                onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
                            />
                            {registro?.tieneArchivo && !archivo && (
                                <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                                    <input type="checkbox" checked={quitar} onChange={(e) => setQuitar(e.target.checked)} />
                                    Quitar el archivo actual ({registro.archivoNombre})
                                </label>
                            )}
                        </>
                    ) : (
                        <p className="text-xs text-muted-foreground">El almacenamiento de archivos no está configurado: escribí el contenido.</p>
                    )}
                </div>
            </div>
        </Dialog>
    );
}
