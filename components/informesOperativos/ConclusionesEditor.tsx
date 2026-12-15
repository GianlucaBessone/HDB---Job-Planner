'use client';

import { useEffect, useState } from 'react';
import { Lock, Save, Sparkles } from 'lucide-react';
import { Badge, Button, Panel, Textarea, useConfirmar } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api } from '@/components/presupuestosServicio/cliente';
import { Rotulo } from './piezas';

export interface TextosInforme {
    observaciones: string | null;
    resumenEjecutivo: string | null;
    conclusiones: string | null;
    puntosAtencion: string | null;
    conclusionesConIa: boolean;
}

const vacio = (s: string | null | undefined) => s ?? '';

/**
 * Observaciones manuales y conclusiones del informe. La IA propone un borrador sobre los datos guardados; queda en los
 * campos para revisar y editar, y solo se guarda con "Guardar". Validado = solo lectura.
 */
export default function ConclusionesEditor({
    informeId,
    textos,
    editable,
    puedeIa,
    onGuardado,
}: {
    informeId: string;
    textos: TextosInforme;
    editable: boolean;
    puedeIa: boolean;
    onGuardado: () => void;
}) {
    const [obs, setObs] = useState(vacio(textos.observaciones));
    const [resumen, setResumen] = useState(vacio(textos.resumenEjecutivo));
    const [concl, setConcl] = useState(vacio(textos.conclusiones));
    const [puntos, setPuntos] = useState(vacio(textos.puntosAtencion));
    const [conIa, setConIa] = useState(textos.conclusionesConIa);
    const [analisisIa, setAnalisisIa] = useState<Record<string, unknown> | null>(null);
    const [guardando, setGuardando] = useState(false);
    const [pidiendo, setPidiendo] = useState(false);
    const [confirmar, dialogoConfirmar] = useConfirmar();

    useEffect(() => {
        setObs(vacio(textos.observaciones));
        setResumen(vacio(textos.resumenEjecutivo));
        setConcl(vacio(textos.conclusiones));
        setPuntos(vacio(textos.puntosAtencion));
        setConIa(textos.conclusionesConIa);
    }, [textos]);

    const cambiado =
        obs !== vacio(textos.observaciones) || resumen !== vacio(textos.resumenEjecutivo) || concl !== vacio(textos.conclusiones) || puntos !== vacio(textos.puntosAtencion);

    const guardar = async () => {
        setGuardando(true);
        try {
            await api(`/api/informes-operativos/${informeId}`, {
                method: 'PATCH',
                json: { observaciones: obs, resumenEjecutivo: resumen, conclusiones: concl, puntosAtencion: puntos, conclusionesConIa: conIa, ...(analisisIa && { analisisIa }) },
            });
            showToast('Conclusiones guardadas', 'success');
            setAnalisisIa(null);
            onGuardado();
        } catch (e) {
            showToast((e as Error).message, 'error');
        } finally {
            setGuardando(false);
        }
    };

    const pedirIa = async () => {
        if (resumen || concl || puntos) {
            const ok = await confirmar({
                title: 'Reemplazar las conclusiones',
                message: 'La IA va a reemplazar el resumen, las conclusiones y los puntos de atención que están en los campos. Las observaciones se conservan.',
                confirmLabel: 'Reemplazar',
                tone: 'warning',
            });
            if (!ok) return;
        }
        setPidiendo(true);
        try {
            const r = await api<{ propuesta: Record<string, unknown>; textos: { resumenEjecutivo: string; conclusiones: string; puntosAtencion: string } }>(`/api/informes-operativos/${informeId}/ia`, {
                method: 'POST',
                json: { observaciones: obs || null },
            });
            setResumen(r.textos.resumenEjecutivo);
            setConcl(r.textos.conclusiones);
            setPuntos(r.textos.puntosAtencion);
            setConIa(true);
            setAnalisisIa(r.propuesta);
            showToast('Borrador de la IA cargado. Revisalo y guardalo.', 'info');
        } catch (e) {
            showToast((e as Error).message, 'error');
        } finally {
            setPidiendo(false);
        }
    };

    if (!editable) {
        return (
            <Panel title="Observaciones y conclusiones" actions={<Badge tone="success"><Lock className="w-3 h-3" /> Validado</Badge>}>
                <Rotulo tipo="conclusiones">Texto del informe</Rotulo>
                <Bloque titulo="Resumen ejecutivo" texto={textos.resumenEjecutivo} />
                <Bloque titulo="Conclusiones" texto={textos.conclusiones} />
                <Bloque titulo="Puntos de atención para el próximo período" texto={textos.puntosAtencion} />
                <Bloque titulo="Observaciones del responsable" texto={textos.observaciones} />
                {textos.conclusionesConIa && <p className="text-xs text-slate-500 mt-2">Redactado con asistencia de IA sobre los datos del informe y revisado antes de validar.</p>}
            </Panel>
        );
    }

    return (
        <Panel
            title="Observaciones y conclusiones"
            description="Las conclusiones se pueden editar hasta validar el informe. La IA trabaja solo con los datos consolidados de este informe."
            actions={
                <>
                    {conIa && <Badge tone="info"><Sparkles className="w-3 h-3" /> Con asistencia de IA</Badge>}
                    {puedeIa && (
                        <Button variant="secondary" size="sm" icon={<Sparkles />} isLoading={pidiendo} onClick={pedirIa}>
                            {resumen || concl ? 'Volver a redactar con IA' : 'Redactar con IA'}
                        </Button>
                    )}
                    <Button size="sm" icon={<Save />} isLoading={guardando} disabled={!cambiado && !analisisIa} onClick={guardar}>
                        Guardar
                    </Button>
                </>
            }
        >
            <Rotulo tipo="conclusiones">Texto del informe</Rotulo>
            <div className="grid gap-3">
                <Textarea label="Observaciones del responsable" hint="Contexto que no está en el sistema: clima, cambios de alcance, pedidos del cliente. La IA las tiene en cuenta como datos." rows={3} value={obs} onChange={(e) => setObs(e.target.value)} maxLength={10000} />
                <Textarea label="Resumen ejecutivo" rows={5} value={resumen} onChange={(e) => setResumen(e.target.value)} maxLength={6000} />
                <Textarea label="Conclusiones" rows={10} value={concl} onChange={(e) => setConcl(e.target.value)} maxLength={10000} />
                <Textarea label="Puntos de atención para el próximo período" rows={5} value={puntos} onChange={(e) => setPuntos(e.target.value)} maxLength={6000} />
            </div>
            {analisisIa && <p className="text-xs text-warning-700 dark:text-warning-300 mt-2">Hay un borrador de la IA sin guardar. Revisá que cada número coincida con los datos antes de guardar.</p>}
            {dialogoConfirmar}
        </Panel>
    );
}

function Bloque({ titulo, texto }: { titulo: string; texto: string | null }) {
    return (
        <div className="mb-3">
            <h4 className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">{titulo}</h4>
            {texto ? <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line mt-0.5">{texto}</p> : <p className="text-xs text-slate-400 mt-0.5">Sin cargar</p>}
        </div>
    );
}
