'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Panel } from '@/components/ui';
import { RUBROS_COSTO, RUBRO_LABEL, armarCuenta } from '@/lib/costos/calculo';
import { costoAdicionales } from '@/lib/presupuestosServicio/adicionales';
import type { ResultadoCalculo } from '@/lib/presupuestosServicio/calculos';
import { api, pesos } from './cliente';

interface Respuesta {
    /** null sin permiso para ver el costo de mano de obra. */
    manoObra: { costo: number; horasSinCosto: number; recargo: { porcentaje: number } | null } | null;
    materiales: { costo: number; sinCosto: number; aproximados: number };
}

const conSigno = (n: number) => (n < 0 ? `-${pesos(-n, 0)}` : pesos(n, 0));
const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-AR')} ${n === 1 ? uno : varios}`;

/** Dato interno: cuánto le va a costar a la empresa lo que se está cotizando y qué margen deja. */
export default function CostoPrevistoPanel({ presupuestoId, clienteId, calculo, costos }: {
    presupuestoId?: string;
    clienteId: string | null;
    calculo: ResultadoCalculo;
    /** Costo unitario de cada adicional, en el mismo orden que `calculo.adicionales`. */
    costos: (number | null)[];
}) {
    const [r, setR] = useState<Respuesta | null>(null);
    const [error, setError] = useState(false);
    const pedido = useMemo(() => JSON.stringify({
        presupuestoId: presupuestoId ?? null,
        clienteId,
        manoObra: calculo.tareas.flatMap((t) => t.manoObra.map((l) => ({ categoriaId: l.categoriaId || null, horas: l.horas }))),
        materiales: calculo.materiales.map((m) => ({ productoId: m.productoId || null, cantidad: m.cantidad })),
    }), [presupuestoId, clienteId, calculo]);

    useEffect(() => {
        let cancelado = false;
        const t = setTimeout(() => {
            api<Respuesta>('/api/presupuestos-servicio/costo-previsto', { method: 'POST', json: JSON.parse(pedido) })
                .then((x) => { if (!cancelado) { setR(x); setError(false); } })
                .catch(() => { if (!cancelado) setError(true); });
        }, 400);
        return () => { cancelado = true; clearTimeout(t); };
    }, [pedido]);

    if (error) return <Panel title="Costo previsto"><p className="text-sm text-muted-foreground">No se pudo calcular el costo previsto. Se vuelve a intentar con el próximo cambio.</p></Panel>;
    if (!r) return <Panel title="Costo previsto"><p className="text-sm text-muted-foreground">Calculando…</p></Panel>;

    const ad = costoAdicionales(calculo.adicionales.map((a, i) => ({ rubro: a.rubro, cantidad: a.cantidad, costoUnitario: costos[i] })));
    const c = armarCuenta([
        { id: 'mano_obra', label: 'Mano de obra', venta: calculo.netoManoObra, costo: r.manoObra ? r.manoObra.costo : null },
        { id: 'materiales', label: 'Materiales', venta: calculo.netoMateriales, costo: r.materiales.costo },
        ...RUBROS_COSTO.map((x) => ({ id: x, label: RUBRO_LABEL[x], venta: calculo.netoRubros[x] ?? null, costo: ad.porRubro[x] })),
    ]);
    const filas = c.filas.filter((f) => f.id === 'mano_obra' || f.id === 'materiales' || f.costo || f.venta);
    const faltan = [
        r.manoObra && r.manoObra.horasSinCosto > 0 && `${r.manoObra.horasSinCosto.toLocaleString('es-AR')} h de posiciones sin costo cargado`,
        r.materiales.sinCosto > 0 && plural(r.materiales.sinCosto, 'material sin costo', 'materiales sin costo'),
        ad.sinCosto > 0 && plural(ad.sinCosto, 'vehículo, alquiler o viático sin costo', 'vehículos, alquileres o viáticos sin costo'),
    ].filter((x): x is string => Boolean(x));

    return (
        <Panel title="Costo previsto" description="Dato interno, sin IVA. No aparece en el documento.">
            <dl className="space-y-2 text-sm tabular-nums">
                {filas.map((f) => (
                    <div key={f.id} className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">{f.label}{f.id === 'mano_obra' && r.manoObra?.recargo?.porcentaje ? ` · recargo ${r.manoObra.recargo.porcentaje.toLocaleString('es-AR')} %` : ''}</dt>
                        <dd className="whitespace-nowrap">{f.costo === null ? <span className="text-muted-foreground">Sin permiso</span> : pesos(f.costo, 0)}</dd>
                    </div>
                ))}
                <div className="flex justify-between gap-3 border-t border-border pt-2 font-semibold"><dt>{c.costo === null ? 'Costo sin mano de obra' : 'Costo previsto'}</dt><dd className="whitespace-nowrap">{pesos(c.costoVisible, 0)}</dd></div>
                {c.margen && (
                    <div className="flex justify-between gap-3 text-base font-semibold">
                        <dt>Margen esperado</dt>
                        <dd className={`whitespace-nowrap ${c.margen.importe < 0 ? 'text-danger-700 dark:text-danger-300' : faltan.length ? 'text-warning-700 dark:text-warning-300' : 'text-success-700 dark:text-success-300'}`}>
                            {c.margen.porcentaje === null ? '—' : `${(c.margen.porcentaje * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`}
                        </dd>
                    </div>
                )}
                {c.margen && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Sobre {pesos(c.venta, 0)} sin IVA</dt><dd className="whitespace-nowrap">{conSigno(c.margen.importe)}</dd></div>}
            </dl>
            {faltan.length > 0 && (
                <div role="status" className="mt-3 flex gap-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-xs text-warning-800 dark:border-warning-900 dark:bg-warning-950 dark:text-warning-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p>{c.margen ? 'El margen real es menor' : 'El costo real es mayor'}: {faltan.join(', ')}.</p>
                </div>
            )}
        </Panel>
    );
}
