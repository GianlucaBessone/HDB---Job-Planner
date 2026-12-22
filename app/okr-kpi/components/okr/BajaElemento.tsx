'use client';

import React, { useEffect, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { Button, ConfirmarEliminacion, Dialog, Spinner } from '@/components/ui';
import type { ImpactoBaja } from '@/lib/okr/tipos';

export interface ElementoBaja {
    tipo: 'okr' | 'kpi';
    id: string;
    codigo: string;
    nombre: string;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Eliminar un objetivo o un indicador (baja lógica). Primero pregunta qué afecta: con planes de acción abiertos no
 * se puede; con registros históricos pide escribir el código. Los indicadores de un objetivo se dan de baja con él.
 */
export function BajaElemento({
    elemento,
    onCancelar,
    onHecho,
}: {
    elemento: ElementoBaja | null;
    onCancelar: () => void;
    onHecho: (mensaje: string) => void;
}) {
    const [impacto, setImpacto] = useState<ImpactoBaja | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [enviando, setEnviando] = useState(false);

    const ruta = elemento ? `/api/okr-kpi/${elemento.tipo}/${elemento.id}` : '';

    useEffect(() => {
        setImpacto(null);
        setError(null);
        if (!elemento) return;
        let vigente = true;
        fetch(`${ruta}/impacto`)
            .then(async r => {
                const json = await r.json().catch(() => null);
                if (!vigente) return;
                if (!r.ok) setError(json?.error || 'No se pudo revisar qué afecta la baja');
                else setImpacto(json);
            })
            .catch(() => vigente && setError('No se pudo conectar con el servidor'));
        return () => {
            vigente = false;
        };
    }, [elemento, ruta]);

    if (!elemento) return null;

    const tipo = elemento.tipo === 'okr' ? 'objetivo' : 'indicador';

    // Cargando o error al revisar
    if (!impacto) {
        return (
            <Dialog open onClose={onCancelar} size="sm" title={`Eliminar ${tipo}`} description={`${elemento.codigo} · ${elemento.nombre}`}
                footer={<Button variant="ghost" onClick={onCancelar}>Cerrar</Button>}>
                {error ? <p className="field-error" role="alert">{error}</p> : (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner className="w-4 h-4" /> Revisando registros y planes…</p>
                )}
            </Dialog>
        );
    }

    // Con planes abiertos no se puede: se explica qué hacer.
    if (impacto.planesAbiertos.length > 0) {
        return (
            <Dialog
                open
                onClose={onCancelar}
                size="sm"
                icon={<div className="w-9 h-9 rounded-xl flex items-center justify-center bg-warning-50 text-warning-700 dark:bg-warning-950 dark:text-warning-300"><CircleAlert className="w-5 h-5" /></div>}
                title={`No se puede eliminar ${elemento.codigo}`}
                description="Tiene planes de acción abiertos. Cerralos o cancelalos desde Planes de acción y volvé a intentarlo."
                footer={<Button variant="secondary" onClick={onCancelar}>Entendido</Button>}
            >
                <ul className="text-sm space-y-1">
                    {impacto.planesAbiertos.map(p => (
                        <li key={p.id} className="flex gap-2"><span className="font-mono text-xs text-muted-foreground pt-0.5">{p.kpi}</span><span>{p.titulo}</span></li>
                    ))}
                </ul>
            </Dialog>
        );
    }

    const kpis = impacto.kpis ?? [];
    const afectados = [
        ...(kpis.length > 0 ? [`${plural(kpis.length, 'indicador', 'indicadores')} también se da${kpis.length === 1 ? '' : 'n'} de baja: ${kpis.map(k => k.codigoKpi).join(', ')}`] : []),
        ...(impacto.registros > 0 ? [`${plural(impacto.registros, 'registro histórico', 'registros históricos')} (se conserva${impacto.registros === 1 ? '' : 'n'})`] : []),
        ...(impacto.planesCerrados > 0 ? [`${plural(impacto.planesCerrados, 'plan de acción cerrado', 'planes de acción cerrados')} (se conserva${impacto.planesCerrados === 1 ? '' : 'n'})`] : []),
    ];

    const confirmar = async (motivo: string) => {
        setEnviando(true);
        try {
            const r = await fetch(ruta, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ motivo, codigo: elemento.codigo, incluirKpis: elemento.tipo === 'okr' ? true : undefined }),
            });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                setError(json?.error || `No se pudo eliminar el ${tipo}`);
                setImpacto(null);
                return;
            }
            onHecho(`${elemento.codigo} eliminado${kpis.length > 0 ? ` con ${plural(kpis.length, 'indicador', 'indicadores')}` : ''}. Se puede restaurar desde «Dados de baja».`);
        } catch {
            setError('No se pudo conectar con el servidor');
            setImpacto(null);
        } finally {
            setEnviando(false);
        }
    };

    return (
        <ConfirmarEliminacion
            open
            onCancel={onCancelar}
            onConfirm={confirmar}
            tipo={tipo}
            nombre={elemento.nombre}
            codigo={elemento.codigo}
            afectados={afectados}
            consecuencia="Deja de verse en listas, tableros y cargas. Nada se borra: se puede restaurar desde «Dados de baja» y queda en la auditoría quién lo eliminó y por qué."
            exigirCodigo={impacto.registros > 0}
            cargando={enviando}
        />
    );
}
