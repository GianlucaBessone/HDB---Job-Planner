'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, FileChartColumn, FileDown, RefreshCw, RotateCcw, Send, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import ModuleHeader, { type ModuleAction } from '@/components/ModuleHeader';
import { Badge, EmptyState, ErrorState, LoadingState, Panel, useConfirmar } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api } from '@/components/presupuestosServicio/cliente';
import { useAcceso } from '@/lib/store/useAccessStore';
import { ESTADO_INFORME_INFO, type DatosInforme, type EstadoInforme, type TipoInforme } from '@/lib/informesOperativos/tipos';
import InformeVista, { SECCIONES, type SeccionInforme } from '@/components/informesOperativos/InformeVista';
import ConclusionesEditor, { type TextosInforme } from '@/components/informesOperativos/ConclusionesEditor';
import { DocumentoImprimible, type MetaInforme } from '@/components/informesOperativos/DocumentoInforme';

interface InformeCompleto extends MetaInforme, TextosInforme {
    id: string;
    tipo: TipoInforme;
    periodoDesde: string;
    periodoHasta: string;
    datos: DatosInforme;
    datosCalculadosAt: string;
    analisisIa: Record<string, unknown> | null;
    estado: EstadoInforme;
}

interface Respuesta {
    informe: InformeCompleto;
    integro: boolean | null;
    permisos: { gestionar: boolean; validar: boolean };
}

type Pestana = SeccionInforme | 'conclusiones';

const fechaHora = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function InformeOperativoPage() {
    const { id } = useParams<{ id: string }>();
    const router = useRouter();
    const { cargado, puede } = useAcceso();
    const puedeVer = puede('informes_operativos.ver') || puede('informes_operativos.gestionar');
    const [r, setR] = useState<Respuesta | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pestana, setPestana] = useState<Pestana>('resumen');
    const [trabajando, setTrabajando] = useState<string | null>(null);
    const [confirmar, dialogoConfirmar] = useConfirmar();

    const cargar = useCallback(async () => {
        setError(null);
        try {
            setR(await api<Respuesta>(`/api/informes-operativos/${id}`));
        } catch (e) {
            setError((e as Error).message);
        }
    }, [id]);

    useEffect(() => {
        if (cargado && puedeVer) cargar();
    }, [cargado, puedeVer, cargar]);

    const accion = async (a: 'recalcular' | 'generar' | 'volver_a_borrador' | 'validar', ok: string) => {
        setTrabajando(a);
        try {
            await api(`/api/informes-operativos/${id}`, { method: 'PATCH', json: { accion: a } });
            showToast(ok, 'success');
            await cargar();
        } catch (e) {
            showToast((e as Error).message, 'error');
        } finally {
            setTrabajando(null);
        }
    };

    const borrar = async () => {
        const si = await confirmar({ title: 'Borrar informe', message: `Se borra el informe de ${r?.informe.etiqueta} con sus observaciones y conclusiones.`, confirmLabel: 'Borrar' });
        if (!si) return;
        setTrabajando('borrar');
        try {
            await api(`/api/informes-operativos/${id}`, { method: 'DELETE' });
            showToast('Informe borrado', 'success');
            router.push(`/informes-operativos?tipo=${r?.informe.tipo ?? 'semanal'}`);
        } catch (e) {
            showToast((e as Error).message, 'error');
            setTrabajando(null);
        }
    };

    const exportarPdf = () => {
        if (!r) return;
        const anterior = document.title;
        document.title = `Informe operativo ${r.informe.tipo} - ${r.informe.etiqueta}`;
        const restaurar = () => {
            document.title = anterior;
            window.removeEventListener('afterprint', restaurar);
        };
        window.addEventListener('afterprint', restaurar);
        window.print();
    };

    const informe = r?.informe;
    const textos: TextosInforme | null = informe
        ? {
              observaciones: informe.observaciones,
              resumenEjecutivo: informe.resumenEjecutivo,
              conclusiones: informe.conclusiones,
              puntosAtencion: informe.puntosAtencion,
              conclusionesConIa: informe.conclusionesConIa,
          }
        : null;

    const acciones = useMemo<ModuleAction[]>(() => {
        if (!r || !informe) return [];
        const { gestionar, validar } = r.permisos;
        const lista: ModuleAction[] = [
            { id: 'volver', label: 'Historial', icon: <ArrowLeft />, onClick: () => router.push(`/informes-operativos?tipo=${informe.tipo}`), variant: 'ghost', hideLabelOnMobile: true },
            { id: 'pdf', label: 'Exportar PDF', icon: <FileDown />, onClick: exportarPdf, variant: 'outline' },
        ];
        if (gestionar && informe.estado !== 'validado')
            lista.push({ id: 'borrar', label: 'Borrar', icon: <Trash2 />, onClick: borrar, variant: 'ghost', disabled: !!trabajando, hideLabelOnMobile: true });
        if (gestionar && informe.estado === 'borrador') {
            lista.push({ id: 'recalcular', label: 'Recalcular', icon: <RefreshCw />, onClick: () => accion('recalcular', 'Datos recalculados desde los registros'), variant: 'outline', disabled: !!trabajando });
            lista.push({ id: 'generar', label: 'Generar', icon: <Send />, onClick: () => accion('generar', 'Informe generado: los datos quedaron fijos'), variant: 'primary', disabled: !!trabajando });
        }
        if (gestionar && informe.estado === 'generado')
            lista.push({ id: 'borrador', label: 'Volver a borrador', icon: <RotateCcw />, onClick: () => accion('volver_a_borrador', 'El informe volvió a borrador'), variant: 'outline', disabled: !!trabajando });
        if (validar && informe.estado === 'generado')
            lista.push({
                id: 'validar',
                label: 'Validar',
                icon: <CheckCircle2 />,
                variant: 'primary',
                disabled: !!trabajando,
                onClick: async () => {
                    const si = await confirmar({
                        title: 'Validar informe',
                        message: 'El informe queda definitivo: datos, observaciones y conclusiones se sellan y no se pueden modificar ni borrar.',
                        detail: 'Revisá antes la pestaña Conclusiones.',
                        confirmLabel: 'Validar',
                        tone: 'primary',
                    });
                    if (si) accion('validar', 'Informe validado');
                },
            });
        return lista;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [r, trabajando]);

    if (cargado && !puedeVer)
        return (
            <>
                <ModuleHeader title="Informe operativo" icon={<FileChartColumn />} />
                <EmptyState title="Sin acceso" description="No tenés permiso para ver los informes operativos." />
            </>
        );
    if (error)
        return (
            <>
                <ModuleHeader title="Informe operativo" icon={<FileChartColumn />} actions={[{ id: 'volver', label: 'Historial', icon: <ArrowLeft />, onClick: () => router.push('/informes-operativos'), variant: 'ghost' }]} />
                <ErrorState description={error} onRetry={cargar} />
            </>
        );
    if (!r || !informe || !textos)
        return (
            <>
                <ModuleHeader title="Informe operativo" icon={<FileChartColumn />} />
                <LoadingState label="Cargando informe…" />
            </>
        );

    const info = ESTADO_INFORME_INFO[informe.estado];
    const editable = informe.estado !== 'validado' && r.permisos.gestionar;
    const tieneTextos = !!(textos.resumenEjecutivo || textos.conclusiones || textos.puntosAtencion || textos.observaciones);

    const bloqueConclusiones = (
        <Panel
            title="Resumen ejecutivo y conclusiones"
            description={informe.estado === 'validado' ? 'Validadas con el informe' : 'Se editan en la pestaña Conclusiones'}
            actions={
                <button type="button" className="text-xs text-brand-700 dark:text-brand-300 hover:underline" onClick={() => setPestana('conclusiones')}>
                    {tieneTextos ? 'Ver todo' : editable ? 'Redactar' : 'Ver'}
                </button>
            }
        >
            {textos.resumenEjecutivo ? (
                <p className="text-sm whitespace-pre-line">{textos.resumenEjecutivo}</p>
            ) : (
                <p className="text-sm text-slate-500">Todavía no se cargó el resumen ejecutivo.</p>
            )}
            {textos.puntosAtencion && (
                <div className="mt-3">
                    <div className="eyebrow mb-1">Puntos de atención</div>
                    <p className="text-sm whitespace-pre-line">{textos.puntosAtencion}</p>
                </div>
            )}
        </Panel>
    );

    return (
        <>
            <ModuleHeader
                title={`Informe ${informe.tipo === 'semanal' ? 'semanal' : 'mensual'} · ${informe.etiqueta}`}
                description="Informe operativo"
                icon={<FileChartColumn />}
                tabs={[...SECCIONES, { id: 'conclusiones', label: 'Conclusiones' }]}
                activeTabId={pestana}
                onTabChange={(t) => setPestana(t as Pestana)}
                actions={acciones}
            />

            <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-4 py-3 text-sm">
                    <Badge tone={info.tone} dot>
                        {info.label}
                    </Badge>
                    <span className="text-slate-600 dark:text-slate-300">{info.ayuda}</span>
                    <span className="text-xs text-slate-500">Datos calculados el {fechaHora(informe.datosCalculadosAt)}</span>
                    {informe.creadoPorNombre && <span className="text-xs text-slate-500">Creó {informe.creadoPorNombre}</span>}
                    {informe.generadoPorNombre && (
                        <span className="text-xs text-slate-500">
                            Generó {informe.generadoPorNombre} · {fechaHora(informe.generadoAt)}
                        </span>
                    )}
                    {informe.validadoPorNombre && (
                        <span className="text-xs text-slate-500">
                            Validó {informe.validadoPorNombre} · {fechaHora(informe.validadoAt)}
                        </span>
                    )}
                    {r.integro === true && (
                        <span className="inline-flex items-center gap-1 text-xs text-success-700 dark:text-success-300">
                            <ShieldCheck className="w-3.5 h-3.5" /> Sello íntegro
                        </span>
                    )}
                    {r.integro === false && (
                        <span className="inline-flex items-center gap-1 text-xs text-danger-700 dark:text-danger-300">
                            <ShieldAlert className="w-3.5 h-3.5" /> El contenido no coincide con el sello de validación
                        </span>
                    )}
                </div>

                {pestana === 'conclusiones' ? (
                    <ConclusionesEditor informeId={informe.id} textos={textos} editable={editable} puedeIa={r.permisos.gestionar && editable} onGuardado={cargar} />
                ) : (
                    <InformeVista
                        datos={informe.datos}
                        seccion={pestana}
                        onSeccion={setPestana}
                        onVerPeriodo={(desde) => router.push(`/informes-operativos?tipo=${informe.tipo}&fecha=${desde}&previa=1`)}
                        conclusiones={bloqueConclusiones}
                    />
                )}
            </div>

            <DocumentoImprimible datos={informe.datos} meta={informe} textos={textos} />
            {dialogoConfirmar}
        </>
    );
}
