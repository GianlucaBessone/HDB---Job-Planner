'use client';

import React from 'react';
import { ListTree, Trash2 } from 'lucide-react';
import { EstadoCumplimiento, MenuAcciones, type AccionMenu } from '@/components/ui';
import type { KpiFila, OkrFila } from '@/lib/okr/tipos';
import { formatearValor, textoObjetivo } from '@/lib/okr/indicadores';
import { fechaCorta } from './formato';

/** Indicadores de un objetivo, debajo de su fila: valor contra objetivo, último registro y pendientes. */
export default function DetalleKpisOkr({
    okr,
    puedeEliminar,
    onIrAIndicadores,
    onEliminarKpi,
}: {
    okr: OkrFila;
    puedeEliminar: boolean;
    onIrAIndicadores?: () => void;
    onEliminarKpi: (k: KpiFila) => void;
}) {
    if (okr.kpis.length === 0) {
        return (
            <p className="py-3 pl-10 text-sm text-muted-foreground">
                Este objetivo todavía no tiene indicadores.
                {onIrAIndicadores && (
                    <> <button type="button" onClick={onIrAIndicadores} className="btn-icon-inline text-primary hover:underline">Agregalos desde Indicadores</button>.</>
                )}
            </p>
        );
    }

    const acciones = (k: KpiFila): AccionMenu[] => [
        ...(onIrAIndicadores ? [{ id: 'ir', etiqueta: 'Ver en Indicadores', icono: <ListTree />, onClick: onIrAIndicadores }] : []),
        ...(puedeEliminar ? [{ id: 'eliminar', etiqueta: 'Eliminar indicador', icono: <Trash2 />, peligro: true, onClick: () => onEliminarKpi(k) }] : []),
    ];

    return (
        <div className="py-2 pl-10 pr-2 overflow-x-auto">
            <table className="w-full text-[13px] border-collapse" aria-label={`Indicadores de ${okr.codigoOkr}`}>
                <thead>
                    <tr className="text-xs text-muted-foreground">
                        <th scope="col" className="text-left font-medium py-1 pr-3 w-20">Código</th>
                        <th scope="col" className="text-left font-medium py-1 pr-3">Indicador</th>
                        <th scope="col" className="text-left font-medium py-1 pr-3">Carga</th>
                        <th scope="col" className="text-right font-medium py-1 pr-3">Último valor</th>
                        <th scope="col" className="text-right font-medium py-1 pr-3">Objetivo</th>
                        <th scope="col" className="text-left font-medium py-1 pr-3">Registro</th>
                        <th scope="col" className="text-left font-medium py-1 pr-3">Cumplimiento</th>
                        <th scope="col" className="text-right font-medium py-1 pr-3">Planes</th>
                        <th scope="col" className="w-10"><span className="sr-only">Acciones</span></th>
                    </tr>
                </thead>
                <tbody>
                    {okr.kpis.map(k => {
                        const lista = acciones(k);
                        const inactivo = k.estado !== 'Activo';
                        return (
                            <tr key={k.id} className={`border-t border-border/70 ${inactivo ? 'text-muted-foreground' : ''}`}>
                                <td className="py-1.5 pr-3 font-mono text-xs text-muted-foreground whitespace-nowrap">{k.codigoKpi}</td>
                                <td className="py-1.5 pr-3">
                                    <span className="text-foreground">{k.nombre}</span>
                                    {inactivo && <span className="ml-1.5 text-xs">({k.estado.toLowerCase()})</span>}
                                </td>
                                <td className="py-1.5 pr-3 whitespace-nowrap">
                                    {k.automatico ? 'Automática' : 'Manual'}
                                    <span className="text-muted-foreground"> · {k.frecuencia.toLowerCase()}</span>
                                    {k.responsableCarga && <div className="text-xs text-muted-foreground truncate max-w-[12rem]">{k.responsableCarga.nombreCompleto}</div>}
                                </td>
                                <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap">{formatearValor(k.ultimoValor, k)}</td>
                                <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap text-muted-foreground">{textoObjetivo(k, k)}</td>
                                <td className="py-1.5 pr-3 whitespace-nowrap">
                                    {k.ultimoPeriodo ? <span>{k.ultimoPeriodo.etiqueta}</span> : <span className="text-muted-foreground">Nunca</span>}
                                    {k.ultimoRegistro && <div className="text-xs text-muted-foreground tabular-nums">cargado {fechaCorta(k.ultimoRegistro.fecha)}</div>}
                                    {k.pendiente && <div className="text-xs text-info-700 dark:text-info-300">Falta {k.pendiente.etiqueta}</div>}
                                    {k.desactualizado && <div className="text-xs text-warning-700 dark:text-warning-300">Sin actualizar {k.desactualizado.etiqueta}</div>}
                                </td>
                                <td className="py-1.5 pr-3"><EstadoCumplimiento estado={k.ultimoValor === null ? null : k.estadoCumplimiento} variante="punto" /></td>
                                <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">
                                    {k.planesAbiertos > 0 ? (
                                        <>
                                            {k.planesAbiertos} {k.planesAbiertos === 1 ? 'abierto' : 'abiertos'}
                                            {k.planesVencidos > 0 && <div className="text-xs text-danger-700 dark:text-danger-400">{k.planesVencidos} {k.planesVencidos === 1 ? 'vencido' : 'vencidos'}</div>}
                                        </>
                                    ) : <span className="text-muted-foreground">—</span>}
                                </td>
                                <td className="py-1 text-right">{lista.length > 0 && <MenuAcciones etiqueta={`Acciones de ${k.codigoKpi}`} acciones={lista} />}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
