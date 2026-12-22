import { useConfirmar } from '@/components/ui/useConfirmar';
import { useState, useEffect, useMemo } from 'react';
import { safeApiRequest } from '@/lib/offline';
import {
    Award, Star, GraduationCap, Clock, AlertTriangle,
    Calendar, CheckCircle, Activity, Heart, ShieldAlert, Sparkles, Loader2, User,
    Check, X, Trash2, FileText, CheckCircle2, Shield, Eye, ThumbsUp, ThumbsDown, Info, Settings,
    RotateCw
} from 'lucide-react';
import { showToast } from '@/components/Toast';
import { Badge, BarraAvance, DataTable, EmptyState, IndicadorCabecera, Skeleton, type ColumnaTabla } from '@/components/ui';
import { useAcceso } from '@/lib/store/useAccessStore';

interface ScoreConfig {
    enableCompetency: boolean;
    enableCsat: boolean;
    enableAttendance: boolean;
    enableCompliance: boolean;
    enableSafetyPenalty: boolean;
    enableReworkPenalty: boolean;
    enableDelayPenalty: boolean;
    enableOvertimeBonus: boolean;
}

const DEFAULT_SCORE_CONFIG: ScoreConfig = {
    enableCompetency: true,
    enableCsat: true,
    enableAttendance: true,
    enableCompliance: false, // Disabled by default (GPS feature not fully rolled out)
    enableSafetyPenalty: true,
    enableReworkPenalty: true,
    enableDelayPenalty: true,
    enableOvertimeBonus: true,
};

const SCORE_CONFIG_ITEMS: { key: keyof ScoreConfig; label: string; description: string; category: 'base' | 'modifier'; icon: string }[] = [
    { key: 'enableCompetency', label: 'Competencias Técnicas', description: 'Matriz de habilidades ponderada (Peso base: 35%)', category: 'base', icon: '🎓' },
    { key: 'enableCsat', label: 'Opinión Cliente (CSAT/NPS)', description: 'Satisfacción del cliente y encuestas (Peso base: 20%)', category: 'base', icon: '⭐' },
    { key: 'enableAttendance', label: 'Asistencia / Presentismo', description: 'Faltas justificadas e injustificadas (Peso base: 20%)', category: 'base', icon: '📅' },
    { key: 'enableCompliance', label: 'Cumplimiento de Fichaje', description: 'Horas trabajadas vs horas esperadas (Peso base: 25%)', category: 'base', icon: '⏱️' },
    { key: 'enableSafetyPenalty', label: 'Penalidad SST (Seguridad)', description: 'Infracciones de seguridad (-15 pts c/u)', category: 'modifier', icon: '🛡️' },
    { key: 'enableReworkPenalty', label: 'Penalidad Re-Trabajos (FTFR)', description: 'Órdenes repetidas (hasta -30 pts)', category: 'modifier', icon: '🔄' },
    { key: 'enableDelayPenalty', label: 'Penalidad por Demoras', description: 'Retrasos en proyectos (hasta -10 pts)', category: 'modifier', icon: '⏳' },
    { key: 'enableOvertimeBonus', label: 'Bono Horas Extras', description: 'Horas sobre las 180hs mensuales (+pts)', category: 'modifier', icon: '💪' },
];

const NO_CUENTA = 'no cuenta en el puntaje';

/** Nivel del puntaje global (mismos cortes que la fórmula). */
function nivel(puntaje: number): { texto: string; tono: 'success' | 'info' | 'warning' | 'danger' } {
    if (puntaje >= 90) return { texto: 'Excelente', tono: 'success' };
    if (puntaje >= 75) return { texto: 'Destacado', tono: 'info' };
    if (puntaje >= 60) return { texto: 'Regular', tono: 'warning' };
    return { texto: 'A mejorar', tono: 'danger' };
}

function fechaCorta(iso: string) {
    const d = new Date(iso);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

/**
 * Qué explica el puntaje y qué hacer, con reglas fijas en orden de prioridad (no es un análisis automático:
 * mira el primer factor que resta).
 */
function lecturaDelPuntaje(op: any): { diagnostico: string; sugerencia: string } {
    const m = op.metrics || {};
    const nombre = op.operatorName;
    if (op.globalScore >= 90) return { diagnostico: `${nombre} tiene un desempeño sobresaliente en todos los factores.`, sugerencia: 'Considerarlo como referente para nuevos ingresos y para trabajos de mayor complejidad.' };
    if (m.safetyInfractionsCount > 0) return { diagnostico: `${m.safetyInfractionsCount} ${m.safetyInfractionsCount === 1 ? 'desvío' : 'desvíos'} de seguridad en auditorías restan ${m.safetyPenalty} puntos.`, sugerencia: 'Coordinar una nueva capacitación en seguridad eléctrica y uso de EPP y bloqueo (LOTO).' };
    if (m.reworkCount > 0) return { diagnostico: `${m.reworkCount} ${m.reworkCount === 1 ? 'orden de servicio marcada' : 'órdenes de servicio marcadas'} como re-trabajo restan ${m.reworkPenalty} puntos.`, sugerencia: 'Revisar las órdenes originales y el procedimiento en campo con su supervisor.' };
    if (m.unjustifiedAbsences > 0) return { diagnostico: `${m.unjustifiedAbsences} ${m.unjustifiedAbsences === 1 ? 'falta injustificada baja' : 'faltas injustificadas bajan'} la asistencia.`, sugerencia: 'Conversar con su supervisor directo sobre las inasistencias.' };
    if (m.surveysCount > 0 && m.csat < 8.5) return { diagnostico: `La opinión de los clientes (${m.csat}/10) tiene margen de mejora.`, sugerencia: 'Inscribirlo en las capacitaciones de calidad de servicio y atención al cliente.' };
    if (m.completedTrainings < m.totalTrainings) return { diagnostico: `Tiene capacitaciones obligatorias pendientes (${m.completedTrainings} de ${m.totalTrainings} aprobadas).`, sugerencia: 'Recordarle completar las capacitaciones pendientes antes del vencimiento.' };
    return { diagnostico: `${nombre} muestra un rendimiento sólido en fichaje y trabajos.`, sugerencia: 'Seguir con el seguimiento habitual.' };
}

export default function OperadoresTab() {
    const [confirmar, dialogoConfirmar] = useConfirmar();
    const { puede } = useAcceso();
    // Mismo permiso que exigen las API de competencias y de certificados de otras personas.
    const puedeGestionarFormacion = puede('formacion.gestionar');
    const [scoreboard, setScoreboard] = useState<any[]>([]);
    const [selectedOperator, setSelectedOperator] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [showAuditModal, setShowAuditModal] = useState(false);
    const [showConfigModal, setShowConfigModal] = useState(false);
    const [scoreConfig, setScoreConfig] = useState<ScoreConfig>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('scoreConfig');
            if (saved) { try { return { ...DEFAULT_SCORE_CONFIG, ...JSON.parse(saved) }; } catch { } }
        }
        return DEFAULT_SCORE_CONFIG;
    });

    // Competencies and Certificates states
    const [competencies, setCompetencies] = useState<any[]>([]);
    const [loadingCompetencies, setLoadingCompetencies] = useState(false);
    const [certificates, setCertificates] = useState<any[]>([]);
    const [loadingCertificates, setLoadingCertificates] = useState(false);
    const [previewCert, setPreviewCert] = useState<any>(null);
    const [isEditingCert, setIsEditingCert] = useState(false);
    const [editCertData, setEditCertData] = useState<any>({
        nombreCurso: '',
        institucion: '',
        horas: '',
        fechaEmision: '',
        descripcion: '',
        habilidadesRelevantes: '',
        otrasHabilidades: ''
    });

    useEffect(() => {
        // Load current user from local storage
        const stored = localStorage.getItem('currentUser');
        if (stored) {
            try {
                setCurrentUser(JSON.parse(stored));
            } catch (e) {
                console.error(e);
            }
        }
        loadScoreboard();
    }, []);

    // Load competencies and certificates when selected operator changes
    useEffect(() => {
        if (selectedOperator?.operatorId && puedeGestionarFormacion) {
            loadOperatorCompetencies(selectedOperator.operatorId);
            loadOperatorCertificates(selectedOperator.operatorId);
        }
    }, [selectedOperator?.operatorId, puedeGestionarFormacion]); // eslint-disable-line react-hooks/exhaustive-deps


    const buildFlagParams = (config: ScoreConfig) => {
        const params = new URLSearchParams();
        Object.entries(config).forEach(([k, v]) => {
            if (!v) params.set(k, 'false');
        });
        return params.toString();
    };

    const loadScoreboard = async (config?: ScoreConfig) => {
        setLoading(true);
        try {
            const flagStr = buildFlagParams(config || scoreConfig);
            const url = `/api/dashboard/operator-scoreboard${flagStr ? `?${flagStr}` : ''}`;
            const res = await safeApiRequest(url);
            if (res.ok) {
                const data = await res.json();
                setScoreboard(data);
                if (data.length > 0) {
                    setSelectedOperator(data[0]); // default to first place
                }
            } else {
                showToast('Error al cargar la tabla de puntajes', 'error');
            }
        } catch (e) {
            console.error('Error fetching operator scoreboard:', e);
            showToast('Error de conexión', 'error');
        } finally {
            setLoading(false);
        }
    };

    const loadOperatorCompetencies = async (operatorId: string, silent = false) => {
        if (!silent) setLoadingCompetencies(true);
        try {
            const res = await safeApiRequest(`/api/dashboard/operator-scoreboard/competencies?operatorId=${operatorId}`);
            if (res.ok) {
                const data = await res.json();
                setCompetencies(data.matrix || []);
            }
        } catch (e) {
            console.error('Error loading competencies:', e);
        } finally {
            if (!silent) setLoadingCompetencies(false);
        }
    };

    const loadOperatorCertificates = async (operatorId: string, silent = false) => {
        if (!silent) setLoadingCertificates(true);
        try {
            const res = await safeApiRequest(`/api/qms/certificados?operatorId=${operatorId}`);
            if (res.ok) {
                const data = await res.json();
                setCertificates(data || []);
            }
        } catch (e) {
            console.error('Error loading certificates:', e);
        } finally {
            if (!silent) setLoadingCertificates(false);
        }
    };

    // Toggle skill manually
    const handleToggleSkill = async (skillName: string, currentlyActive: boolean) => {
        if (!selectedOperator || !puedeGestionarFormacion) return;
        try {
            const res = await safeApiRequest('/api/dashboard/operator-scoreboard/competencies', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    operatorId: selectedOperator.operatorId,
                    skillName,
                    active: !currentlyActive,
                    userId: currentUser?.id,
                    userName: currentUser?.nombreCompleto
                })
            });

            if (res.ok) {
                showToast(`Competencia actualizada con éxito`, 'success');
                // Reload competencies and scoreboard to update score
                loadOperatorCompetencies(selectedOperator.operatorId, true);
                loadScoreboardSilently();
            } else {
                showToast('Error al actualizar competencia', 'error');
            }
        } catch (e) {
            console.error(e);
            showToast('Error de conexión', 'error');
        }
    };

    // Approve/Reject skill extracted from external certificate
    const handleApproveCompetency = async (competencyId: string, approve: boolean) => {
        if (!selectedOperator || !puedeGestionarFormacion) return;
        try {
            const res = await safeApiRequest('/api/dashboard/operator-scoreboard/competencies', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    competencyId,
                    approve,
                    userId: currentUser?.id,
                    userName: currentUser?.nombreCompleto
                })
            });

            if (res.ok) {
                showToast(approve ? 'Habilidad aprobada e incorporada a la matriz' : 'Habilidad rechazada', 'success');
                loadOperatorCompetencies(selectedOperator.operatorId, true);
                loadScoreboardSilently();
            } else {
                showToast('Error al procesar la habilidad', 'error');
            }
        } catch (e) {
            console.error(e);
            showToast('Error de conexión', 'error');
        }
    };

    // Approve/Reject certificate
    const handleApproveCertificate = async (certificateId: string, approved: boolean) => {
        if (!selectedOperator || !puedeGestionarFormacion) return;
        try {
            const res = await safeApiRequest('/api/qms/certificados', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: certificateId,
                    estado: approved ? 'aprobado' : 'rechazado',
                    userId: currentUser?.id,
                    userName: currentUser?.nombreCompleto
                })
            });

            if (res.ok) {
                showToast(approved ? 'Certificado aprobado' : 'Certificado rechazado', 'success');
                if (previewCert && previewCert.id === certificateId) {
                    setPreviewCert({ ...previewCert, estado: approved ? 'aprobado' : 'rechazado' });
                }
                loadOperatorCertificates(selectedOperator.operatorId, true);
                loadOperatorCompetencies(selectedOperator.operatorId, true);
                loadScoreboardSilently();
            } else {
                showToast('Error al procesar el certificado', 'error');
            }
        } catch (e) {
            console.error(e);
            showToast('Error de conexión', 'error');
        }
    };

    // Delete certificate
    const handleDeleteCertificate = async (certificateId: string) => {
        if (!selectedOperator) return;
        if (!(await confirmar({ title: '¿Eliminar el certificado?', message: 'También se elimina la habilidad sugerida asociada.', confirmLabel: 'Eliminar' }))) return;

        try {
            const res = await safeApiRequest(`/api/qms/certificados?id=${certificateId}`, {
                method: 'DELETE'
            });

            if (res.ok) {
                showToast('Certificado eliminado correctamente', 'success');
                if (previewCert && previewCert.id === certificateId) {
                    setPreviewCert(null);
                }
                loadOperatorCertificates(selectedOperator.operatorId, true);
                loadOperatorCompetencies(selectedOperator.operatorId, true);
                loadScoreboardSilently();
            } else {
                showToast('Error al eliminar certificado', 'error');
            }
        } catch (e) {
            console.error(e);
            showToast('Error de conexión', 'error');
        }
    };

    // Save edited certificate data
    const handleSaveCertEdit = async () => {
        try {
            const res = await safeApiRequest('/api/qms/certificados', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: previewCert.id,
                    estado: previewCert.estado,
                    nombreCurso: editCertData.nombreCurso,
                    institucion: editCertData.institucion,
                    horas: editCertData.horas ? parseFloat(editCertData.horas) : null,
                    fechaEmision: editCertData.fechaEmision ? new Date(editCertData.fechaEmision).toISOString() : null,
                    fechaVencimiento: editCertData.fechaVencimiento || null,
                    descripcion: editCertData.descripcion,
                    aiData: {
                        ...previewCert.aiData,
                        habilidadesRelevantes: typeof editCertData.habilidadesRelevantes === 'string'
                            ? editCertData.habilidadesRelevantes.split(',').map((s: string) => s.trim()).filter(Boolean)
                            : editCertData.habilidadesRelevantes,
                        otrasHabilidades: typeof editCertData.otrasHabilidades === 'string'
                            ? editCertData.otrasHabilidades.split(',').map((s: string) => s.trim()).filter(Boolean)
                            : editCertData.otrasHabilidades
                    },
                    userId: currentUser?.id,
                    userName: currentUser?.nombreCompleto
                })
            });

            if (res.ok) {
                showToast('Certificado actualizado con éxito', 'success');
                setIsEditingCert(false);
                const updatedCert = {
                    ...previewCert,
                    ...editCertData,
                    horas: editCertData.horas ? parseFloat(editCertData.horas) : null,
                    aiData: {
                        ...previewCert.aiData,
                        habilidadesRelevantes: typeof editCertData.habilidadesRelevantes === 'string'
                            ? editCertData.habilidadesRelevantes.split(',').map((s: string) => s.trim()).filter(Boolean)
                            : editCertData.habilidadesRelevantes,
                        otrasHabilidades: typeof editCertData.otrasHabilidades === 'string'
                            ? editCertData.otrasHabilidades.split(',').map((s: string) => s.trim()).filter(Boolean)
                            : editCertData.otrasHabilidades
                    }
                };
                setPreviewCert(updatedCert);
                if (selectedOperator?.operatorId) {
                    loadOperatorCertificates(selectedOperator.operatorId, true);
                    loadOperatorCompetencies(selectedOperator.operatorId, true);
                }
            } else {
                showToast('Error al guardar los cambios', 'error');
            }
        } catch (e) {
            console.error(e);
            showToast('Error de conexión', 'error');
        }
    };

    const loadScoreboardSilently = async (config?: ScoreConfig) => {
        try {
            const flagStr = buildFlagParams(config || scoreConfig);
            const url = `/api/dashboard/operator-scoreboard${flagStr ? `?${flagStr}` : ''}`;
            const res = await safeApiRequest(url);
            if (res.ok) {
                const data = await res.json();
                setScoreboard(data);
                const updatedTech = data.find((tech: any) => tech.operatorId === selectedOperator?.operatorId);
                if (updatedTech) {
                    setSelectedOperator(updatedTech);
                }
            }
        } catch (e) {
            console.error(e);
        }
    };

    const handleToggleConfig = (key: keyof ScoreConfig) => {
        const updated = { ...scoreConfig, [key]: !scoreConfig[key] };
        setScoreConfig(updated);
        localStorage.setItem('scoreConfig', JSON.stringify(updated));
        loadScoreboardSilently(updated);
    };

    // Orden de llegada de la API (mayor puntaje primero): el puesto no cambia al reordenar la tabla.
    const ranking = useMemo(() => scoreboard.map((r: any, i: number) => ({ ...r, puesto: i + 1 })), [scoreboard]);
    const columnasRanking: ColumnaTabla<any>[] = useMemo(() => [
        { id: 'puesto', encabezado: '#', alinear: 'fin', ancho: 44, valor: r => r.puesto, ocultable: false },
        {
            id: 'persona', encabezado: 'Persona', ocultable: false, valor: r => r.operatorName,
            celda: r => (
                <span className="block min-w-0">
                    <span className="block truncate text-foreground">{r.operatorName}</span>
                    <span className="block truncate text-xs text-muted-foreground">{r.role}</span>
                </span>
            ),
        },
        {
            id: 'puntaje', encabezado: 'Puntaje', alinear: 'fin', ancho: 96, valor: r => r.globalScore,
            celda: r => <Badge tone={nivel(r.globalScore).tono}>{r.globalScore}</Badge>,
        },
    ], []);

    const abrirCertificado = (cert: any) => {
        setPreviewCert(cert);
        setEditCertData({
            nombreCurso: cert.nombreCurso || '',
            institucion: cert.institucion || '',
            horas: cert.horas || '',
            fechaEmision: cert.fechaEmision ? cert.fechaEmision.split('T')[0] : '',
            fechaVencimiento: cert.fechaVencimiento || '',
            descripcion: cert.descripcion || '',
            habilidadesRelevantes: cert.aiData?.habilidadesRelevantes?.join(', ') || '',
            otrasHabilidades: cert.aiData?.otrasHabilidades?.join(', ') || ''
        });
        setIsEditingCert(false);
    };

    if (loading) {
        return (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12" aria-busy="true" aria-label="Cargando el puntaje de las personas">
                <Skeleton className="h-[420px] rounded-2xl lg:col-span-4" />
                <div className="space-y-3 lg:col-span-8">
                    <Skeleton className="h-16 rounded-2xl" />
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                        {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
                    </div>
                </div>
            </div>
        );
    }

    const op = selectedOperator;
    const lectura = op ? lecturaDelPuntaje(op) : null;

    return (
        <div className="space-y-3">
            {dialogoConfirmar}
            <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-xs text-muted-foreground">
                    Puntaje de 0 a 100 de cada persona: competencias, opinión del cliente, asistencia y fichaje, con bonos y penalidades.
                </p>
                <button type="button" onClick={() => setShowConfigModal(true)} className="btn btn-secondary btn-sm">
                    <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    Configurar el puntaje
                </button>
                <button type="button" onClick={() => setShowAuditModal(true)} className="btn btn-ghost btn-sm">
                    <Info className="w-3.5 h-3.5" aria-hidden="true" />
                    Cómo se calcula
                </button>
            </div>

            <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-12">
                <div className="lg:col-span-4">
                    <DataTable
                        etiqueta="Ranking de puntaje"
                        datos={ranking}
                        columnas={columnasRanking}
                        idFila={r => r.operatorId}
                        nombreFila={r => r.operatorName}
                        unidad={['persona', 'personas']}
                        genero="f"
                        onFila={r => setSelectedOperator(r)}
                        filaActiva={op?.operatorId ?? null}
                        exportar="puntaje-de-personas"
                        vacio={<EmptyState compact icon={<User />} title="Sin personas para puntuar" description="El puntaje se calcula para técnicos y supervisores activos." />}
                    />
                </div>

                <div className="space-y-3 lg:col-span-8">
                    {!op ? (
                        <div className="surface">
                            <EmptyState icon={<User />} title="Elegí una persona" description="Tocá una fila del ranking para ver el detalle de su puntaje." />
                        </div>
                    ) : (
                        <>
                            <section className="surface flex flex-wrap items-center gap-4 px-4 py-3" aria-label={`Puntaje de ${op.operatorName}`}>
                                <div className="min-w-0 flex-1">
                                    <h2 className="truncate text-base font-semibold text-foreground">{op.operatorName}</h2>
                                    <p className="text-xs text-muted-foreground">{op.role}</p>
                                </div>
                                <div className="flex items-center gap-3">
                                    <div className="w-40">
                                        <BarraAvance porcentaje={op.globalScore} tono={nivel(op.globalScore).tono} />
                                    </div>
                                    <span className="text-2xl font-semibold tabular-nums text-foreground">{op.globalScore}</span>
                                    <Badge tone={nivel(op.globalScore).tono}>{nivel(op.globalScore).texto}</Badge>
                                </div>
                            </section>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                                <IndicadorCabecera
                                    rotulo="Opinión del cliente"
                                    valor={op.metrics.surveysCount > 0 ? (op.metrics.csat ?? '—') : '—'}
                                    unidad={op.metrics.surveysCount > 0 ? '/ 10' : undefined}
                                    estado={scoreConfig.enableCsat && op.metrics.surveysCount > 0 ? (op.metrics.csat >= 8 ? 'Cumple' : 'En Riesgo') : null}
                                    detalle={!scoreConfig.enableCsat
                                        ? NO_CUENTA
                                        : op.metrics.surveysCount > 0
                                            ? `NPS ${op.metrics.nps > 0 ? '+' : ''}${op.metrics.nps ?? '—'} · ${op.metrics.surveysCount} enc.`
                                            : 'sin encuestas en el mes: el puntaje toma 9 / 10 como base'}
                                />
                                <IndicadorCabecera
                                    rotulo="Competencias"
                                    valor={`${op.metrics.competencyScore || 0} %`}
                                    estado={scoreConfig.enableCompetency ? ((op.metrics.competencyScore || 0) >= 75 ? 'Cumple' : 'En Riesgo') : null}
                                    detalle={scoreConfig.enableCompetency ? `capacitaciones ${op.metrics.completedTrainings}/${op.metrics.totalTrainings}` : NO_CUENTA}
                                />
                                <IndicadorCabecera
                                    rotulo="Asistencia y fichaje"
                                    valor={scoreConfig.enableCompliance ? `${op.metrics.timeCompliance} %` : `${op.metrics.unjustifiedAbsences || 0}`}
                                    estado={scoreConfig.enableAttendance && (op.metrics.unjustifiedAbsences || 0) > 0 ? 'En Riesgo' : null}
                                    detalle={!scoreConfig.enableAttendance && !scoreConfig.enableCompliance
                                        ? NO_CUENTA
                                        : scoreConfig.enableCompliance
                                            ? `fichaje · ${op.metrics.unjustifiedAbsences || 0} faltas injustif.`
                                            : `faltas injustificadas · ${op.metrics.justifiedAbsences || 0} justif.`}
                                />
                                <IndicadorCabecera
                                    rotulo="Horas confirmadas"
                                    valor={`${op.metrics.totalWorkedHours || 0}`}
                                    unidad="h"
                                    detalle={scoreConfig.enableOvertimeBonus ? `bono +${op.metrics.hoursRewardBonus || 0} pts` : 'sin bono'}
                                />
                                <IndicadorCabecera
                                    rotulo="Seguridad (SST)"
                                    valor={`${op.metrics.safetyInfractionsCount || 0}`}
                                    unidad={(op.metrics.safetyInfractionsCount || 0) === 1 ? 'desvío' : 'desvíos'}
                                    estado={scoreConfig.enableSafetyPenalty ? ((op.metrics.safetyInfractionsCount || 0) > 0 ? 'No Cumple' : 'Cumple') : null}
                                    detalle={scoreConfig.enableSafetyPenalty ? `−${op.metrics.safetyPenalty || 0} pts` : NO_CUENTA}
                                />
                                <IndicadorCabecera
                                    rotulo="Re-trabajos"
                                    valor={`${op.metrics.reworkCount || 0}`}
                                    unidad={(op.metrics.reworkCount || 0) === 1 ? 'orden' : 'órdenes'}
                                    estado={scoreConfig.enableReworkPenalty ? ((op.metrics.reworkCount || 0) > 0 ? 'En Riesgo' : 'Cumple') : null}
                                    detalle={scoreConfig.enableReworkPenalty ? `−${op.metrics.reworkPenalty || 0} pts` : NO_CUENTA}
                                />
                            </div>

                            {lectura && (
                                <section className="surface px-4 py-3" aria-labelledby="lectura-puntaje">
                                    <h3 id="lectura-puntaje" className="text-[13px] font-semibold text-foreground">Lectura del puntaje</h3>
                                    <p className="mt-1 text-sm text-foreground">{lectura.diagnostico}</p>
                                    <p className="mt-1 text-sm text-muted-foreground"><span className="font-medium text-foreground">Sugerencia: </span>{lectura.sugerencia}</p>
                                    <p className="mt-2 text-xs text-muted-foreground">Se arma con reglas fijas sobre los números de arriba, en el orden de prioridad de la fórmula.</p>
                                </section>
                            )}

                            {puedeGestionarFormacion && (
                                <section className="surface" aria-labelledby="matriz-competencias">
                                    <header className="surface-header">
                                        <div>
                                            <h3 id="matriz-competencias" className="text-[13px] font-semibold text-foreground">Matriz de competencias</h3>
                                            <p className="text-xs text-muted-foreground">Habilidades que suman al puntaje: del aula virtual, de certificados externos o habilitadas por un supervisor.</p>
                                        </div>
                                        <span className="text-xs text-muted-foreground">Cumple {op.metrics.competencyScore}% de la matriz</span>
                                    </header>
                                    {loadingCompetencies ? (
                                        <div className="p-4"><Skeleton className="h-24 w-full rounded-lg" /></div>
                                    ) : competencies.length === 0 ? (
                                        <EmptyState compact title="Sin competencias definidas" />
                                    ) : (
                                        <ul className="divide-y divide-border">
                                            {competencies.map((skill: any) => {
                                                const vigente = skill.status === 'vigente';
                                                const pendiente = skill.status === 'pendiente';
                                                return (
                                                    <li key={skill.id ?? skill.name} className="flex flex-wrap items-center gap-3 px-4 py-2">
                                                        <div className="min-w-0 flex-1">
                                                            <p className="truncate text-sm text-foreground">{skill.name}</p>
                                                            <p className="text-xs text-muted-foreground">{skill.category} · peso {skill.weight} · {skill.source}</p>
                                                        </div>
                                                        <Badge tone={vigente ? 'success' : pendiente ? 'warning' : 'neutral'}>{vigente ? 'Vigente' : pendiente ? 'Por aprobar' : 'Inactiva'}</Badge>
                                                        {pendiente ? (
                                                            <span className="flex items-center gap-1">
                                                                <button type="button" onClick={() => handleApproveCompetency(skill.id, true)} className="btn btn-secondary btn-sm">
                                                                    <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />Aprobar
                                                                </button>
                                                                <button type="button" onClick={() => handleApproveCompetency(skill.id, false)} className="btn btn-ghost btn-sm">
                                                                    <ThumbsDown className="w-3.5 h-3.5" aria-hidden="true" />Rechazar
                                                                </button>
                                                            </span>
                                                        ) : skill.source?.startsWith('LMS') ? (
                                                            <span className="flex items-center gap-1 text-xs text-muted-foreground" title="La valida el aula virtual">
                                                                <Shield className="w-3.5 h-3.5" aria-hidden="true" />Automática
                                                            </span>
                                                        ) : (
                                                            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                                                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={vigente} onChange={() => handleToggleSkill(skill.name, vigente)} />
                                                                Habilitada
                                                            </label>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </section>
                            )}

                            {puedeGestionarFormacion && (
                            <section className="surface" aria-labelledby="certificados-externos">
                                <header className="surface-header">
                                    <div>
                                        <h3 id="certificados-externos" className="text-[13px] font-semibold text-foreground">Certificados externos</h3>
                                        <p className="text-xs text-muted-foreground">Capacitaciones presentadas por la persona, para validar.</p>
                                    </div>
                                </header>
                                {loadingCertificates ? (
                                    <div className="p-4"><Skeleton className="h-16 w-full rounded-lg" /></div>
                                ) : certificates.length === 0 ? (
                                    <EmptyState compact icon={<FileText />} title="Sin certificados cargados" />
                                ) : (
                                    <ul className="divide-y divide-border">
                                        {certificates.map(cert => {
                                            const habilidades: string[] = [...(cert.aiData?.habilidadesRelevantes ?? []), ...(cert.aiData?.otrasHabilidades ?? [])];
                                            return (
                                                <li key={cert.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                                                    <div className="min-w-0 flex-1">
                                                        <p className="truncate text-sm text-foreground">{cert.nombreCurso}</p>
                                                        <p className="truncate text-xs text-muted-foreground">
                                                            {[cert.institucion, cert.horas ? `${cert.horas} h` : null, cert.fechaEmision ? fechaCorta(cert.fechaEmision) : null].filter(Boolean).join(' · ')}
                                                            {habilidades.length > 0 && ` · ${habilidades.length} ${habilidades.length === 1 ? 'habilidad sugerida' : 'habilidades sugeridas'}`}
                                                        </p>
                                                    </div>
                                                    <Badge tone={cert.estado === 'aprobado' ? 'success' : cert.estado === 'rechazado' ? 'danger' : 'warning'}>
                                                        {cert.estado === 'aprobado' ? 'Aprobado' : cert.estado === 'rechazado' ? 'Rechazado' : 'Por revisar'}
                                                    </Badge>
                                                    <span className="flex items-center gap-1">
                                                        <button type="button" onClick={() => abrirCertificado(cert)} className="btn btn-ghost btn-sm" aria-label={`Ver ${cert.nombreCurso}`}>
                                                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />Ver
                                                        </button>
                                                        {cert.estado === 'pendiente' && puedeGestionarFormacion && (
                                                            <>
                                                                <button type="button" onClick={() => handleApproveCertificate(cert.id, true)} className="btn btn-secondary btn-sm">Aprobar</button>
                                                                <button type="button" onClick={() => handleApproveCertificate(cert.id, false)} className="btn btn-ghost btn-sm">Rechazar</button>
                                                            </>
                                                        )}
                                                        {puedeGestionarFormacion && (
                                                            <button type="button" onClick={() => handleDeleteCertificate(cert.id)} className="btn btn-ghost btn-sm text-danger-600" aria-label={`Eliminar ${cert.nombreCurso}`}>
                                                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                            </button>
                                                        )}
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </section>
                            )}
                        </>
                    )}
                </div>
            </div>
            {/* Detailed Certificate preview modal */}
            {previewCert && (
                <div className="fixed inset-0 bg-slate-950/50 z-[999] flex justify-center items-center p-4 animate-in fade-in duration-200">
                    <div className="bg-card text-card-foreground w-full max-w-5xl h-[85vh] rounded-xl overflow-hidden flex flex-col border border-slate-105 dark:border-slate-700 shadow-lg animate-in zoom-in-95 duration-200">
                        {/* Header */}
                        <div className="p-5 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50/50 dark:bg-slate-900/40">
                            <div>
                                <h4 className="font-bold text-slate-850 dark:text-slate-100 text-sm md:text-base">{previewCert.nombreCurso}</h4>
                                <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">SGI Acreditaciones</p>
                            </div>
                            <div className="flex items-center gap-3">
                                <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border uppercase tracking-wider ${
                                    previewCert.estado === 'aprobado'
                                        ? 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-950/20 dark:text-emerald-400'
                                        : previewCert.estado === 'rechazado'
                                            ? 'bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-950/20 dark:text-rose-400'
                                            : 'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-950/20 dark:text-amber-400 animate-pulse'
                                }`}>
                                    {previewCert.estado === 'pendiente' ? 'Pendiente' : previewCert.estado === 'aprobado' ? 'Aprobado' : 'Rechazado'}
                                </span>
                                <button
                                    onClick={() => { setPreviewCert(null); setIsEditingCert(false); }}
                                    className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-650 rounded-xl text-slate-500 dark:text-slate-400 transition-colors"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                        </div>
                        
                        {/* Content */}
                        <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
                            {/* Left Column: Iframe/Image file viewer */}
                            <div className="flex-1 bg-secondary text-secondary-foreground p-4 flex justify-center items-center overflow-auto min-h-[300px] md:min-h-0">
                                {previewCert.archivoUrl ? (
                                    previewCert.archivoUrl.startsWith('data:application/pdf') || previewCert.archivoUrl.endsWith('.pdf') ? (
                                        <iframe src={previewCert.archivoUrl} className="w-full h-full rounded-2xl border-0" />
                                    ) : (
                                        <img src={previewCert.archivoUrl} alt="Certificado" className="max-w-full max-h-full rounded-2xl shadow-md object-contain" />
                                    )
                                ) : (
                                    <div className="p-8 text-center bg-background text-foreground rounded-2xl text-slate-400 text-xs">
                                        Vista previa no soportada para este formato de archivo.
                                    </div>
                                )}
                            </div>

                            {/* Right Column: Metadata & AI details & Actions */}
                            <div className="w-full md:w-[450px] border-t md:border-t-0 md:border-l border-slate-100 dark:border-slate-700 bg-card text-card-foreground p-6 overflow-y-auto flex flex-col justify-between">
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between">
                                        <p className="text-[11px] font-semibold text-indigo-600 uppercase tracking-wider flex items-center gap-1">
                                            <FileText className="w-3.5 h-3.5" /> Datos del Certificado
                                        </p>
                                        {previewCert.estado !== 'aprobado' && !isEditingCert && puedeGestionarFormacion && (
                                            <button 
                                                onClick={() => setIsEditingCert(true)} 
                                                className="text-[11px] font-bold px-2 py-1 bg-card text-card-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition-colors"
                                            >
                                                Editar Datos
                                            </button>
                                        )}
                                    </div>

                                    {isEditingCert ? (
                                        <div className="space-y-3">
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500">Curso / Título</label>
                                                <input type="text" value={editCertData.nombreCurso} onChange={(e) => setEditCertData({...editCertData, nombreCurso: e.target.value})} className="w-full px-3 py-2 bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-750 dark:text-slate-250 focus:outline-none focus:border-indigo-500" />
                                            </div>
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500">Institución</label>
                                                <input type="text" value={editCertData.institucion} onChange={(e) => setEditCertData({...editCertData, institucion: e.target.value})} className="w-full px-3 py-2 bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-755 dark:text-slate-250 focus:outline-none focus:border-indigo-500" />
                                            </div>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div className="space-y-1">
                                                    <label className="text-[11px] font-bold text-slate-500">Horas</label>
                                                    <input type="number" step="any" value={editCertData.horas} onChange={(e) => setEditCertData({...editCertData, horas: e.target.value})} className="w-full px-3 py-2 bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-760 dark:text-slate-250 focus:outline-none focus:border-indigo-500" />
                                                </div>
                                                <div className="space-y-1">
                                                    <label className="text-[11px] font-bold text-slate-500">Fecha Emisión</label>
                                                    <input type="date" value={editCertData.fechaEmision} onChange={(e) => setEditCertData({...editCertData, fechaEmision: e.target.value})} className="w-full px-3 py-2 bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-765 dark:text-slate-250 focus:outline-none focus:border-indigo-500" />
                                                </div>
                                                <div className="space-y-1">
                                                    <label className="text-[11px] font-bold text-slate-500" htmlFor="cert-vence-op">Vence (si corresponde)</label>
                                                    <input id="cert-vence-op" type="date" value={editCertData.fechaVencimiento || ''} onChange={(e) => setEditCertData({...editCertData, fechaVencimiento: e.target.value})} className="input" />
                                                </div>
                                            </div>
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500">Descripción / Resumen</label>
                                                <textarea value={editCertData.descripcion} onChange={(e) => setEditCertData({...editCertData, descripcion: e.target.value})} className="w-full h-20 px-3 py-2 bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-770 dark:text-slate-250 focus:outline-none focus:border-indigo-500 resize-none" />
                                            </div>
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500">Habilidades Relevantes (separadas por coma)</label>
                                                <input type="text" value={editCertData.habilidadesRelevantes} onChange={(e) => setEditCertData({...editCertData, habilidadesRelevantes: e.target.value})} className="w-full px-3 py-2 bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-775 dark:text-slate-250 focus:outline-none focus:border-indigo-500" />
                                            </div>
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500">Otras Habilidades (separadas por coma)</label>
                                                <input type="text" value={editCertData.otrasHabilidades} onChange={(e) => setEditCertData({...editCertData, otrasHabilidades: e.target.value})} className="w-full px-3 py-2 bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-780 dark:text-slate-250 focus:outline-none focus:border-indigo-500" />
                                            </div>
                                            <div className="flex gap-2 justify-end pt-2">
                                                <button onClick={() => setIsEditingCert(false)} className="px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors">Cancelar</button>
                                                <button onClick={handleSaveCertEdit} className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1">
                                                    <Check className="w-3.5 h-3.5" /> Guardar
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-3 text-xs">
                                            <div className="grid grid-cols-2 gap-3 bg-background text-foreground/40 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800">
                                                <div>
                                                    <p className="text-[11px] text-slate-400 font-bold uppercase">Curso:</p>
                                                    <p className="font-bold text-slate-850 dark:text-slate-250">{previewCert.nombreCurso || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <p className="text-[11px] text-slate-400 font-bold uppercase">Institución:</p>
                                                    <p className="font-bold text-slate-850 dark:text-slate-250">{previewCert.institucion || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <p className="text-[11px] text-slate-400 font-bold uppercase">Horas:</p>
                                                    <p className="font-bold text-slate-850 dark:text-slate-250">{previewCert.horas || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <p className="text-[11px] text-slate-400 font-bold uppercase">Fecha Emisión:</p>
                                                    <p className="font-bold text-slate-850 dark:text-slate-250">
                                                        {previewCert.fechaEmision 
                                                            ? (() => {
                                                                const d = new Date(previewCert.fechaEmision);
                                                                return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
                                                            })() 
                                                            : 'N/A'}
                                                    </p>
                                                </div>
                                            </div>
                                            
                                            {/* Description / Resumen view */}
                                            <div className="bg-background text-foreground/40 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800">
                                                <p className="text-[11px] text-slate-400 font-bold uppercase mb-1">Descripción / Resumen:</p>
                                                <p className="text-slate-700 dark:text-slate-300 leading-relaxed font-semibold">{previewCert.descripcion || 'Sin descripción'}</p>
                                            </div>

                                            {/* AI Data Skills */}
                                            {previewCert.aiData && (
                                                <div className="mt-3 space-y-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                                                    <p className="text-[11px] font-semibold text-violet-600 uppercase tracking-wider block">Extracción con Gemini</p>
                                                    
                                                    {previewCert.aiData.habilidadesRelevantes?.length > 0 && (
                                                        <div className="space-y-1">
                                                            <p className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider">Habilidades Relevantes</p>
                                                            <div className="flex flex-wrap gap-1">
                                                                {previewCert.aiData.habilidadesRelevantes.map((hab: string, i: number) => (
                                                                    <span key={i} className="px-2 py-0.5 bg-emerald-50 text-emerald-600 border border-emerald-100 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/40 text-[11px] font-bold rounded-lg">{hab}</span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {previewCert.aiData.otrasHabilidades?.length > 0 && (
                                                        <div className="space-y-1">
                                                            <p className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">Otras Habilidades</p>
                                                            <div className="flex flex-wrap gap-1">
                                                                {previewCert.aiData.otrasHabilidades.map((hab: string, i: number) => (
                                                                    <span key={i} className="px-2 py-0.5 bg-amber-50 text-amber-600 border border-amber-100 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/40 text-[11px] font-bold rounded-lg">{hab}</span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Modal Actions */}
                                {!isEditingCert && (
                                    <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-700 flex justify-between items-center gap-3">
                                        {previewCert.estado === 'pendiente' && puedeGestionarFormacion ? (
                                            <div className="flex gap-2 w-full">
                                                <button
                                                    onClick={() => handleApproveCertificate(previewCert.id, true)}
                                                    className="flex-1 py-2 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl transition-colors text-center"
                                                >
                                                    Aprobar
                                                </button>
                                                <button
                                                    onClick={() => handleApproveCertificate(previewCert.id, false)}
                                                    className="flex-1 py-2 bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold rounded-xl transition-colors text-center"
                                                >
                                                    Rechazar
                                                </button>
                                            </div>
                                        ) : (
                                            <span className="text-[11px] text-slate-400 font-bold uppercase italic">
                                                Certificado procesado
                                            </span>
                                        )}
                                        <button
                                            onClick={() => handleDeleteCertificate(previewCert.id)}
                                            className="p-2 bg-slate-100 hover:bg-rose-100 hover:text-rose-600 text-slate-400 rounded-xl transition-colors shadow-sm self-end"
                                            title="Eliminar certificado"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* SGC ISO9001 Audit Modal */}
            {showAuditModal && (
                <div className="fixed inset-0 bg-slate-950/50 z-[999] flex justify-center items-center p-4">
                    <div className="bg-card text-card-foreground w-full max-w-3xl max-h-[85vh] rounded-xl overflow-hidden flex flex-col border border-slate-100 dark:border-slate-700 shadow-lg animate-in zoom-in-95 duration-200">

                        {/* Modal Header */}
                        <div className="p-6 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50/50 dark:bg-slate-900/40">
                            <div className="flex items-center gap-3">
                                <div className="p-2.5 bg-violet-100 dark:bg-violet-950/50 text-violet-600 dark:text-violet-400 rounded-xl">
                                    <Shield className="w-5 h-5" />
                                </div>
                                <div>
                                    <h4 className="font-bold text-slate-850 dark:text-slate-100 text-lg">Cálculo del Score - Auditoría ISO 9001</h4>
                                    <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-0.5">
                                        Procedimiento Registrado del SGC · HDB Servicios Eléctricos
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowAuditModal(false)}
                                className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-650 rounded-xl text-slate-500 dark:text-slate-400 transition-colors"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Modal Content */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-slate-700 dark:text-slate-300">

                            {/* Summary/Introduction */}
                            <div className="bg-background text-foreground p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2">
                                <h5 className="text-xs font-semibold uppercase text-slate-800 dark:text-slate-250 tracking-wider">Objetivo del Procedimiento</h5>
                                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                    Este módulo calcula automáticamente el desempeño global de los técnicos y operadores de campo de HDB Servicios Eléctricos. El sistema consolida datos operativos, capacitaciones homologadas e inasistencias en base mensual para asegurar el cumplimiento del estándar de calidad ISO 9001 y la trazabilidad del personal.
                                </p>
                            </div>

                            {/* Main Pillars */}
                            <div className="space-y-4">
                                <h5 className="text-xs font-semibold uppercase text-slate-800 dark:text-slate-200 tracking-wider flex items-center gap-2">
                                    <span className="w-1.5 h-3 bg-violet-600 rounded-full" />
                                    Pilar Base: Score de Desempeño (100 Puntos Máximos)
                                </h5>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {/* Competencies */}
                                    <div className="p-4 bg-indigo-50/30 dark:bg-indigo-950/10 rounded-2xl border border-indigo-100/50 dark:border-indigo-900/30 space-y-2">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">1. Matriz Competencias (35%)</span>
                                            <span className="px-2 py-0.5 bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-300 text-[11px] font-bold rounded-lg">Peso: 35%</span>
                                        </div>
                                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                            Evalúa las habilidades técnicas validadas y vigentes en el mes. El sistema valora la especialización, midiendo el peso acumulado contra una meta base de 25 puntos (perfil especialista), permitiendo que técnicos enfocados alcancen el 100% sin ser penalizados por no poseer la totalidad de las 8 disciplinas posibles.
                                        </p>
                                        <div className="text-[11px] bg-card p-2 rounded-xl border border-indigo-100/30 dark:border-slate-800 font-mono text-slate-500">
                                            Score = Min(100, Round((Sumatoria_Pesos_Activos / Meta_Especialista_25) * 100))
                                        </div>
                                    </div>

                                    {/* Client Surveys */}
                                    <div className="p-4 bg-amber-50/30 dark:bg-amber-950/10 rounded-2xl border border-amber-100/50 dark:border-amber-900/30 space-y-2">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider">2. Encuestas Cliente (20%)</span>
                                            <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[11px] font-bold rounded-lg">Peso: 20%</span>
                                        </div>
                                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                            Combina la satisfacción CSAT (promedio de atención, calidad y tiempo del cliente, escala 1-10) y el impacto NPS. Promotores (9-10) otorgan 100 pts, Pasivos (7-8) 70 pts y Detractores (0-6) 0 pts.
                                        </p>
                                        <div className="text-[11px] bg-card p-2 rounded-xl border border-amber-100/30 dark:border-slate-800 font-mono text-slate-500">
                                            Score = (CSAT * 10 * 0.70) + (Avg_NPS_Impact * 0.30)
                                        </div>
                                    </div>

                                    {/* Attendance */}
                                    <div className="p-4 bg-emerald-50/30 dark:bg-emerald-950/10 rounded-2xl border border-emerald-100/50 dark:border-emerald-900/30 space-y-2">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">3. Asistencia Neutra (20%)</span>
                                            <span className="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold rounded-lg">Peso: 20%</span>
                                        </div>
                                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                            Calcula la presencia efectiva sobre días hábiles. Las faltas justificadas (médicas, licencias) no penalizan y se restan de los días laborables del mes. Las faltas injustificadas reducen de forma matemáticamente proporcional la tasa de cumplimiento del pilar de asistencia.
                                        </p>
                                        <div className="text-[11px] bg-card p-2 rounded-xl border border-emerald-100/30 dark:border-slate-800 font-mono text-slate-500">
                                            Asistencia = ((Hábiles - Justificadas - Injustificadas) / (Hábiles - Justificadas)) * 100
                                        </div>
                                    </div>

                                    {/* Time Compliance */}
                                    <div className="p-4 bg-sky-50/30 dark:bg-sky-950/10 rounded-2xl border border-sky-100/50 dark:border-sky-900/30 space-y-2">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-semibold text-sky-700 dark:text-sky-400 uppercase tracking-wider">4. Cumplimiento Horario (25%)</span>
                                            <span className="px-2 py-0.5 bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300 text-[11px] font-bold rounded-lg">Peso: 25%</span>
                                        </div>
                                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                            Evalúa la precisión y consistencia del registro de jornada. Descuenta puntos si hay fichadas sospechosas y aplica una penalización (máx 20 pts) si la discrepancia entre horas declaradas manualmente y horas registradas por fichador automático supera el 15%.
                                        </p>
                                        <div className="text-[11px] bg-card p-2 rounded-xl border border-sky-100/30 dark:border-slate-800 font-mono text-slate-500">
                                            Score = 100 - (% Suspicious * 100) - Penalidad_Discrepancia
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Modifiers and Penalties */}
                            <div className="space-y-4">
                                <h5 className="text-xs font-semibold uppercase text-slate-800 dark:text-slate-200 tracking-wider flex items-center gap-2">
                                    <span className="w-1.5 h-3 bg-violet-600 rounded-full" />
                                    Modificadores Directos (Bonos y Penalidades)
                                </h5>

                                <div className="space-y-2.5">
                                    {/* Bonus horas extras */}
                                    <div className="flex items-start gap-3 p-3 bg-emerald-500/5 rounded-xl border border-emerald-500/10">
                                        <span className="mt-0.5 px-2 py-0.5 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold rounded-md uppercase tracking-wider shrink-0">Bono +</span>
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Productividad por Carga Horaria</span>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Se otorga +1 punto por cada 2 horas de trabajo confirmadas que excedan las 180 horas mensuales, hasta un máximo de +15 puntos globales.</p>
                                        </div>
                                    </div>

                                    {/* Penalidad Demoras */}
                                    <div className="flex items-start gap-3 p-3 bg-rose-500/5 rounded-xl border border-rose-500/10">
                                        <span className="mt-0.5 px-2 py-0.5 bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-350 text-[11px] font-semibold rounded-md uppercase tracking-wider shrink-0">Descuento -</span>
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Desvíos y Demoras de Proyectos (Máx: -10 pts)</span>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Descuenta 0.2 puntos por cada hora de demora en los proyectos en los que el operador participó activamente durante el período.</p>
                                        </div>
                                    </div>

                                    {/* Penalidad Seguridad */}
                                    <div className="flex items-start gap-3 p-3 bg-rose-500/5 rounded-xl border border-rose-500/10">
                                        <span className="mt-0.5 px-2 py-0.5 bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-350 text-[11px] font-semibold rounded-md uppercase tracking-wider shrink-0">Descuento -</span>
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Infracciones de Seguridad SST (Sin Límite)</span>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Cada desvío crítico de seguridad reportado (EPP incompleto, no aplicación de bloqueo LOTO o incumplimiento de normativas como NFPA 70E) penaliza directamente con -15 puntos globales.</p>
                                        </div>
                                    </div>

                                    {/* Penalidad Re-Trabajos */}
                                    <div className="flex items-start gap-3 p-3 bg-rose-500/5 rounded-xl border border-rose-500/10">
                                        <span className="mt-0.5 px-2 py-0.5 bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-350 text-[11px] font-semibold rounded-md uppercase tracking-wider shrink-0">Descuento -</span>
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Tasa de Retrabajos (FTFR - First Time Fix Rate)</span>
                                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Penalización progresiva según la cantidad de órdenes de servicio repetidas (retrabajo): 1 retrabajo = -5 pts, 2 retrabajos = -15 pts, 3 o más = -30 pts globales.</p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Consolidated score explanation */}
                            <div className="bg-slate-900 text-white rounded-xl p-6 space-y-4">
                                <div className="flex items-center gap-2">
                                    <Award className="w-5 h-5 text-yellow-400" />
                                    <h5 className="text-xs font-semibold uppercase tracking-wider">Cálculo del Score Global Consolidado</h5>
                                </div>
                                <div className="text-center py-4 bg-black/30 rounded-2xl border border-white/5 font-mono text-xs text-yellow-300">
                                    Score Global = Max( 10, Min( 100, BaseScore + BonoHoras - PenalidadDemoras - PenalidadSeguridad - PenalidadRetrabajo ) )
                                </div>
                                <div className="text-xs leading-relaxed text-slate-300 space-y-1">
                                    <p>• El <strong className="font-bold text-white">BaseScore</strong> es la suma ponderada: <code className="bg-slate-800/80 text-yellow-200 px-1.5 py-0.5 rounded font-mono text-[11px]">Competencias*0.35 + Encuestas*0.20 + Asistencia*0.20 + Cumplimiento*0.25</code>.</p>
                                    <p>• El puntaje final resultante se redondea al entero más cercano y se encuentra acotado en el intervalo <strong className="font-bold text-white">[10, 100]</strong>.</p>
                                    <p>• Los datos son auditables mediante el historial de auditorías de seguridad, partes de horas validados por supervisores, encuestas directas de clientes e historial de aprobaciones del LMS.</p>
                                </div>
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="p-5 border-t border-slate-100 dark:border-slate-700 flex justify-end bg-slate-50/50 dark:bg-slate-900/40">
                            <button
                                onClick={() => setShowAuditModal(false)}
                                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-bold rounded-xl transition-colors shadow-sm"
                            >
                                Entendido
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* SCORE CONFIG MODAL */}
            {showConfigModal && (
                <div className="fixed inset-0 bg-slate-950/50 z-50 flex items-center justify-center p-4">
                    <div className="bg-card text-card-foreground rounded-xl w-full max-w-lg overflow-hidden shadow-lg border border-slate-100 dark:border-slate-700 flex flex-col max-h-[85vh]">
                        {/* Header */}
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-slate-100 dark:bg-slate-700 rounded-xl">
                                    <Settings className="w-5 h-5 text-slate-600 dark:text-slate-300" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Configuración del Score</h2>
                                    <p className="text-[11px] text-slate-400">Activa o desactiva componentes del cálculo global</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowConfigModal(false)}
                                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-slate-400 transition-colors"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-6">
                            {/* Base Components */}
                            <div className="space-y-3">
                                <p className="text-[11px] font-semibold text-indigo-600 uppercase tracking-wider">Componentes Base del Score</p>
                                <p className="text-[11px] text-slate-400">Al desactivar un componente, se ignora su cálculo y se asume un valor neutro (100%)</p>
                                <div className="space-y-2">
                                    {SCORE_CONFIG_ITEMS.filter(i => i.category === 'base').map(item => (
                                        <div key={item.key} className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                                            scoreConfig[item.key]
                                                ? 'bg-card text-card-foreground/50 border-slate-200 dark:border-slate-700'
                                                : 'bg-background text-foreground/80 border-slate-100 dark:border-slate-800 opacity-60'
                                        }`}>
                                            <div className="flex items-center gap-3">
                                                <span className="text-lg">{item.icon}</span>
                                                <div>
                                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{item.label}</p>
                                                    <p className="text-[11px] text-slate-400">{item.description}</p>
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => handleToggleConfig(item.key)}
                                                className={`relative w-11 h-6 rounded-full transition-colors duration-200 ${
                                                    scoreConfig[item.key] ? 'bg-indigo-500' : 'bg-slate-300 dark:bg-slate-600'
                                                }`}
                                            >
                                                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ${
                                                    scoreConfig[item.key] ? 'translate-x-5' : 'translate-x-0'
                                                }`} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Modifiers */}
                            <div className="space-y-3">
                                <p className="text-[11px] font-semibold text-amber-600 uppercase tracking-wider">Modificadores (Bonos y Penalidades)</p>
                                <p className="text-[11px] text-slate-400">Se aplican después del cálculo base</p>
                                <div className="space-y-2">
                                    {SCORE_CONFIG_ITEMS.filter(i => i.category === 'modifier').map(item => (
                                        <div key={item.key} className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                                            scoreConfig[item.key]
                                                ? 'bg-card text-card-foreground/50 border-slate-200 dark:border-slate-700'
                                                : 'bg-background text-foreground/80 border-slate-100 dark:border-slate-800 opacity-60'
                                        }`}>
                                            <div className="flex items-center gap-3">
                                                <span className="text-lg">{item.icon}</span>
                                                <div>
                                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{item.label}</p>
                                                    <p className="text-[11px] text-slate-400">{item.description}</p>
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => handleToggleConfig(item.key)}
                                                className={`relative w-11 h-6 rounded-full transition-colors duration-200 ${
                                                    scoreConfig[item.key] ? 'bg-indigo-500' : 'bg-slate-300 dark:bg-slate-600'
                                                }`}
                                            >
                                                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ${
                                                    scoreConfig[item.key] ? 'translate-x-5' : 'translate-x-0'
                                                }`} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Active summary */}
                            <div className="bg-background text-foreground p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Resumen Activo</p>
                                <div className="flex flex-wrap gap-1.5">
                                    {SCORE_CONFIG_ITEMS.map(item => (
                                        <span key={item.key} className={`px-2 py-1 text-[11px] font-bold rounded-lg ${
                                            scoreConfig[item.key]
                                                ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                                : 'bg-slate-200 dark:bg-slate-700 text-slate-400 dark:text-slate-500 border border-slate-300 dark:border-slate-600 line-through'
                                        }`}>
                                            {item.icon} {item.label}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="p-5 border-t border-slate-100 dark:border-slate-700 flex justify-end bg-slate-50/50 dark:bg-slate-900/40">
                            <button
                                onClick={() => setShowConfigModal(false)}
                                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-bold rounded-xl transition-colors shadow-sm"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
