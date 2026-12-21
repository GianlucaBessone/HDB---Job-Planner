'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { formatDateTimeInline } from '@/lib/formatDate';

interface EstadoDisparador {
    ultimoLlamado: string | null;
    programadas: number;
    atrasado: boolean;
    minutosSinLatido: number;
    configurado?: boolean;
    puedeConfigurar?: boolean;
    motivo?: string | null;
}

/**
 * Aviso del listado cuando hay datasets programados y el cron no llama hace más de 15 minutos (o nunca llamó):
 * las programaciones no se están ejecutando. Con `datasets.gestionar`, ofrece crear o reparar el disparador.
 */
export default function AvisoDisparador({ puedeGestionar, version }: { puedeGestionar: boolean; version: number }) {
    const [estado, setEstado] = useState<EstadoDisparador | null>(null);
    const [configurando, setConfigurando] = useState(false);

    const cargar = useCallback(async () => {
        try {
            const res = await fetch('/api/datasets/disparador');
            if (res.ok) setEstado(await res.json());
        } catch { /* el aviso es secundario: si no carga, no se muestra */ }
    }, []);

    useEffect(() => { cargar(); }, [cargar, version]);

    const configurar = async () => {
        setConfigurando(true);
        try {
            const res = await fetch('/api/datasets/disparador', { method: 'POST' });
            const datos = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(datos.error || 'No se pudo configurar el disparador');
            showToast(datos.creado ? 'Disparador creado: llama cada 5 minutos' : 'Disparador actualizado', 'success');
            await cargar();
        } catch (e) {
            showToast(e instanceof Error ? e.message : 'No se pudo configurar el disparador', 'error');
        } finally {
            setConfigurando(false);
        }
    };

    if (!estado?.atrasado) return null;

    const desde = estado.ultimoLlamado ? `El último llamado fue el ${formatDateTimeInline(estado.ultimoLlamado)}.` : 'Nunca recibió un llamado.';
    return (
        <div role="status" className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border border-warning-300 bg-warning-50 px-3 py-2.5 text-[13px] text-warning-900 dark:border-warning-800 dark:bg-warning-950/40 dark:text-warning-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-600 dark:text-warning-400" aria-hidden="true" />
            <div className="min-w-0 flex-1">
                <p className="font-medium">
                    Las programaciones no se están ejecutando: el disparador automático no responde.
                </p>
                <p className="text-warning-800 dark:text-warning-300">
                    {desde}{' '}
                    {estado.programadas === 1 ? 'Hay 1 dataset programado' : `Hay ${estado.programadas} datasets programados`} esperando.{' '}
                    {puedeGestionar
                        ? estado.puedeConfigurar
                            ? estado.configurado
                                ? 'El disparador está creado en cron-job.org pero no llega: revisalo allá o volvé a configurarlo.'
                                : 'Configuralo para que el servidor se llame cada 5 minutos.'
                            : estado.motivo
                        : 'Avisale a quien administra los datasets.'}
                </p>
            </div>
            {puedeGestionar && estado.puedeConfigurar && (
                <Button variant="secondary" size="sm" isLoading={configurando} onClick={configurar}>
                    {estado.configurado ? 'Volver a configurar' : 'Configurar disparador'}
                </Button>
            )}
        </div>
    );
}
