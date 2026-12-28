'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui';
import { useAcceso } from '@/lib/store/useAccessStore';
import { api, pesos } from '@/components/presupuestosServicio/cliente';
import VigenciaDialog, { type FilaVigencia, type PosicionCosto } from '@/components/manoObra/VigenciaDialog';

interface Datos {
    hoy: string;
    posiciones: PosicionCosto[];
    persona: { posicionId: string | null; costoPropio: number | null; costoHora: number | null; origen: 'persona' | 'posicion' | 'sin_costo'; historial: FilaVigencia[] } | null;
}

/** Costo hora de una persona dentro de su usuario. Sin permiso para ver costos no muestra nada. */
export default function CostoPersona({ operatorId, nombre, onCambio }: { operatorId: string; nombre: string; onCambio: (posicionId: string | null) => void }) {
    const { puede } = useAcceso();
    const edita = puede('mano_obra.costos_gestionar');
    const ve = edita || puede('mano_obra.costos_ver');
    const [datos, setDatos] = useState<Datos | null>(null);
    const [editando, setEditando] = useState(false);

    const cargar = useCallback(async () => {
        if (!ve) return null;
        const d = await api<Datos>(`/api/mano-obra/costos?persona=${operatorId}`).catch(() => null);
        setDatos(d);
        return d;
    }, [ve, operatorId]);
    useEffect(() => { cargar(); }, [cargar]);

    if (!ve || !datos?.persona) return null;
    const p = datos.persona;

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-sm">
            <p>
                Costo de su hora: <strong className="tabular-nums">{p.costoHora === null ? 'sin cargar' : pesos(p.costoHora)}</strong>
                <span className="block text-xs text-muted-foreground">
                    {p.origen === 'persona' ? 'Costo propio' : p.origen === 'posicion' ? 'El de su posición' : 'Cargá el de su posición en Proyectos → Ajustes, o uno propio'}
                </span>
            </p>
            {edita && <Button type="button" variant="secondary" size="sm" onClick={() => setEditando(true)}>Cambiar costo</Button>}
            {/* En el body: el usuario se edita dentro de un formulario y este diálogo guarda por su cuenta */}
            {editando && createPortal(
                <VigenciaDialog
                    destino={{ tipo: 'persona', id: operatorId, nombre, posicionId: p.posicionId, costoPropio: p.costoPropio }}
                    actual={p.costoPropio}
                    historial={p.historial}
                    hoy={datos.hoy}
                    posiciones={datos.posiciones}
                    onClose={() => setEditando(false)}
                    onGuardado={async () => { setEditando(false); const d = await cargar(); onCambio(d?.persona?.posicionId ?? null); }}
                />,
                document.body
            )}
        </div>
    );
}
