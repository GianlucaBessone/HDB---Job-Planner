'use client';

import React, { useEffect, useId, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { validarEliminacion } from '@/lib/confirmacion';
import { Dialog } from './Dialog';

/**
 * Confirmación de una eliminación importante: nombra el elemento, lista lo que se afecta,
 * pide el motivo (queda en la auditoría) y, si hay datos históricos, que se escriba el código.
 * El foco empieza en "Cancelar" para que Enter no elimine por accidente.
 */
export function ConfirmarEliminacion({
    open,
    onCancel,
    onConfirm,
    tipo,
    nombre,
    codigo,
    afectados = [],
    consecuencia,
    pedirMotivo = true,
    motivoMinimo = 5,
    exigirCodigo = false,
    cargando = false,
    accion = 'Eliminar',
}: {
    open: boolean;
    onCancel: () => void;
    /** Recibe el motivo escrito (vacío si no se pide). */
    onConfirm: (motivo: string) => void;
    /** "indicador", "objetivo"… */
    tipo: string;
    /** Nombre visible del elemento. */
    nombre: string;
    /** Código del elemento (KPI-012); es lo que se pide escribir. */
    codigo?: string;
    /** Lo que se afecta: "14 registros históricos", "2 planes de acción abiertos". */
    afectados?: string[];
    /** Qué pasa después ("Deja de verse en listas y tableros; el historial se conserva"). */
    consecuencia?: React.ReactNode;
    pedirMotivo?: boolean;
    motivoMinimo?: number;
    /** Pedir que se escriba el código (cuando el elemento tiene historia). */
    exigirCodigo?: boolean;
    cargando?: boolean;
    accion?: string;
}) {
    const [motivo, setMotivo] = useState('');
    const [codigoEscrito, setCodigoEscrito] = useState('');
    const [intento, setIntento] = useState(false);
    const idMotivo = useId();
    const idCodigo = useId();

    useEffect(() => {
        if (open) {
            setMotivo('');
            setCodigoEscrito('');
            setIntento(false);
        }
    }, [open]);

    const v = validarEliminacion({ motivo, motivoMinimo, pedirMotivo, codigoEscrito, codigo, exigirCodigo });

    const confirmar = (e?: React.FormEvent) => {
        e?.preventDefault();
        setIntento(true);
        if (!v.valido || cargando) return;
        onConfirm(motivo.trim());
    };

    return (
        <Dialog
            open={open}
            onClose={onCancel}
            size="sm"
            dismissible={!cargando}
            icon={
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-danger-50 text-danger-600 dark:bg-danger-950 dark:text-danger-300">
                    <Trash2 className="w-[18px] h-[18px]" />
                </div>
            }
            title={`¿${accion} ${tipo}?`}
            description={
                <>
                    <span className="font-medium text-foreground">{nombre}</span>
                    {codigo && <span className="text-muted-foreground"> · {codigo}</span>}
                </>
            }
            footer={
                <>
                    <button type="button" onClick={onCancel} disabled={cargando} className="btn btn-secondary" data-autofocus>
                        Cancelar
                    </button>
                    <button type="submit" form={`${idMotivo}-form`} disabled={cargando || (intento && !v.valido)} className="btn btn-danger">
                        {cargando && <Loader2 className="animate-spin" aria-hidden="true" />}
                        {cargando ? 'Eliminando…' : accion}
                    </button>
                </>
            }
        >
            <form id={`${idMotivo}-form`} onSubmit={confirmar} className="space-y-3" noValidate>
                {(afectados.length > 0 || consecuencia) && (
                    <div className="text-[13px] text-slate-600 dark:text-slate-300 bg-surface-sunken border border-border rounded-lg p-3 space-y-1.5">
                        {afectados.length > 0 && (
                            <ul className="list-disc pl-4 space-y-0.5">
                                {afectados.map(a => (
                                    <li key={a}>{a}</li>
                                ))}
                            </ul>
                        )}
                        {consecuencia && <p>{consecuencia}</p>}
                    </div>
                )}
                {pedirMotivo && (
                    <div>
                        <label htmlFor={idMotivo} className="field-label">
                            Motivo<span className="text-danger-600 ml-0.5" aria-hidden="true">*</span>
                        </label>
                        <textarea
                            id={idMotivo}
                            value={motivo}
                            onChange={e => setMotivo(e.target.value)}
                            rows={2}
                            maxLength={500}
                            className="input min-h-[64px]"
                            placeholder="Por qué se elimina (queda en la auditoría)"
                            aria-invalid={intento && !v.motivoValido ? true : undefined}
                            aria-describedby={intento && !v.motivoValido ? `${idMotivo}-error` : undefined}
                        />
                        {intento && !v.motivoValido && (
                            <p id={`${idMotivo}-error`} className="field-error" role="alert">
                                Escribí el motivo (al menos {motivoMinimo} caracteres).
                            </p>
                        )}
                    </div>
                )}
                {exigirCodigo && codigo && (
                    <div>
                        <label htmlFor={idCodigo} className="field-label">
                            Para confirmar, escribí <span className="font-mono font-semibold text-foreground">{codigo}</span>
                        </label>
                        <input
                            id={idCodigo}
                            value={codigoEscrito}
                            onChange={e => setCodigoEscrito(e.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                            className={cn('input font-mono')}
                            aria-invalid={intento && !v.codigoValido ? true : undefined}
                            aria-describedby={intento && !v.codigoValido ? `${idCodigo}-error` : undefined}
                        />
                        {intento && !v.codigoValido && (
                            <p id={`${idCodigo}-error`} className="field-error" role="alert">
                                El código no coincide.
                            </p>
                        )}
                    </div>
                )}
            </form>
        </Dialog>
    );
}

export default ConfirmarEliminacion;
