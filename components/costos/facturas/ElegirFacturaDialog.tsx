'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Dialog, EmptyState, ErrorState, Input, LoadingState } from '@/components/ui';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';
import { coincideBusqueda } from '@/lib/tablas/filtrar';
import type { FacturaResumen } from '@/lib/costos/facturasServer';

const VISIBLES = 30;

/** Facturas a las que les falta asignar todo o una parte, para elegir una desde el proyecto. */
export default function ElegirFacturaDialog({ onClose, onElegir }: { onClose: () => void; onElegir: (id: string) => void }) {
    const [facturas, setFacturas] = useState<FacturaResumen[] | null>(null);
    const [falla, setFalla] = useState<string | null>(null);
    const [q, setQ] = useState('');

    const cargar = useCallback(() => {
        setFalla(null);
        api<{ facturas: FacturaResumen[] }>('/api/costos/facturas')
            .then((d) => setFacturas(d.facturas.filter((f) => f.estado === 'sin_asignar' || f.estado === 'parcial')))
            .catch((e) => setFalla(e.message));
    }, []);
    useEffect(cargar, [cargar]);

    const lista = useMemo(() => (facturas ?? []).filter((f) => coincideBusqueda(q, [f.numero, f.proveedor, f.descripcion, f.codigoGasto])), [facturas, q]);

    return (
        <Dialog open onClose={onClose} title="Elegí la factura" description="Facturas de Gastos y facturas con una parte sin asignar" footer={<Button variant="secondary" onClick={onClose}>Cancelar</Button>}>
            {falla ? <ErrorState title="No se pudieron cargar las facturas" description={falla} onRetry={cargar} /> : !facturas ? <LoadingState label="Cargando facturas…" /> : facturas.length === 0 ? (
                <EmptyState title="No hay facturas para asignar" description="Las facturas se cargan en Finanzas, Gastos y facturas." />
            ) : (
                <div className="space-y-3">
                    <Input label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Proveedor o número" autoFocus />
                    {lista.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Ninguna factura coincide con la búsqueda.</p> : (
                        <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
                            {lista.slice(0, VISIBLES).map((f) => (
                                <li key={f.id}>
                                    <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => onElegir(f.id)}>
                                        <span className="min-w-0"><span className="block truncate">{f.proveedor}</span><span className="block text-xs text-muted-foreground">{f.numero} · {fechaCorta(f.fecha)}</span></span>
                                        <span className="shrink-0 text-right tabular-nums">{pesos(f.neto - f.asignado)}{f.estado === 'parcial' && <Badge tone="info" className="ml-2">Resto</Badge>}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {lista.length > VISIBLES && <p className="text-xs text-muted-foreground">Se muestran las {VISIBLES} más nuevas de {lista.length}. Buscá para encontrar otra.</p>}
                </div>
            )}
        </Dialog>
    );
}
