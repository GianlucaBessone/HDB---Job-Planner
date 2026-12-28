'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { useAcceso } from '@/lib/store/useAccessStore';
import { api } from '@/components/presupuestosServicio/cliente';
import VigenciaDialog, { type FilaVigencia } from '@/components/manoObra/VigenciaDialog';

interface Datos { hoy: string; vigente: { porcentaje: number; origen: 'proyecto' | 'cliente' } | null; historial: FilaVigencia[] }

/**
 * Recargo sobre el costo hora de un cliente o de un proyecto (el del proyecto reemplaza al del cliente).
 * Sin permiso para ver costos no muestra nada.
 */
export default function RecargoCosto({ tipo, id, nombre, onCambio }: { tipo: 'cliente' | 'proyecto'; id: string; nombre: string; onCambio?: () => void }) {
    const { puede } = useAcceso();
    const edita = puede('mano_obra.costos_gestionar');
    const ve = edita || puede('mano_obra.costos_ver');
    const [datos, setDatos] = useState<Datos | null>(null);
    const [editando, setEditando] = useState(false);

    const cargar = useCallback(() => {
        if (!ve) return;
        api<Datos>(`/api/mano-obra/recargos?${tipo === 'cliente' ? 'clientId' : 'projectId'}=${id}`).then(setDatos).catch(() => setDatos(null));
    }, [ve, tipo, id]);
    useEffect(() => { cargar(); }, [cargar]);

    if (!ve || !datos) return null;
    const v = datos.vigente;
    const heredado = tipo === 'proyecto' && v?.origen === 'cliente';

    return (
        <div className="surface flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <p>
                Recargo sobre el costo hora:{' '}
                <strong className="tabular-nums">{v ? `${v.porcentaje.toLocaleString('es-AR')} %` : 'sin recargo'}</strong>
                {heredado && <span className="text-muted-foreground"> (del cliente)</span>}
                <span className="block text-xs text-muted-foreground">
                    {tipo === 'cliente' ? 'Lo que suma al costo de cada hora trabajar para este cliente. Un proyecto puede tener el suyo.' : 'Si cargás uno en el proyecto, reemplaza al del cliente.'}
                </span>
            </p>
            {edita && <Button variant="secondary" size="sm" onClick={() => setEditando(true)}>Cambiar recargo</Button>}
            {editando && (
                <VigenciaDialog
                    destino={{ tipo: tipo === 'cliente' ? 'recargo_cliente' : 'recargo_proyecto', id, nombre }}
                    actual={v?.porcentaje ?? null}
                    historial={datos.historial}
                    hoy={datos.hoy}
                    onClose={() => setEditando(false)}
                    onGuardado={() => { setEditando(false); cargar(); onCambio?.(); }}
                />
            )}
        </div>
    );
}
