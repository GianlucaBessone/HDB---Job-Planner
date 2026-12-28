'use client';

import { useState } from 'react';
import { Button, Dialog, Input } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { safeApiRequest } from '@/lib/offline';

/** Margen por debajo del cual un proyecto tiene alerta. Vale para toda la empresa. */
export default function MargenMinimoDialog({ actual, onClose, onGuardado }: { actual: number; onClose: () => void; onGuardado: () => void }) {
    const [valor, setValor] = useState(String(actual).replace('.', ','));
    const [guardando, setGuardando] = useState(false);
    const numero = valor.trim() ? Number(valor.replace(',', '.')) : NaN;
    const valido = numero >= 0 && numero <= 99;

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!valido || guardando) return;
        setGuardando(true);
        try {
            const res = await safeApiRequest('/api/costos/panel', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ margenMinimo: numero }) });
            const cuerpo = await res.json().catch(() => null);
            if (!res.ok) throw new Error(cuerpo?.error);
            showToast('Margen mínimo actualizado', 'success');
            onGuardado();
            onClose();
        } catch (err) {
            showToast((err as Error).message || 'No se pudo guardar el margen mínimo', 'error');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            size="sm"
            title="Margen mínimo"
            description="Un proyecto que deja menos que esto aparece con la alerta «Margen bajo». Vale para toda la empresa."
            footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" form="margen-minimo" isLoading={guardando} disabled={!valido}>Guardar</Button></>}
        >
            <form id="margen-minimo" onSubmit={guardar}>
                <Input label="Margen mínimo (%)" error={valor.trim() && !valido ? 'Tiene que ser un número de 0 a 99' : undefined} data-autofocus inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
            </form>
        </Dialog>
    );
}
