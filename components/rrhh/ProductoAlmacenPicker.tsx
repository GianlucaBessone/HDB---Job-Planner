'use client';

import React, { useEffect, useState } from 'react';
import { Search, Warehouse, X } from 'lucide-react';
import { safeApiRequest } from '@/lib/offline';

export interface ProductoAlmacen {
    id: string;
    sku: string;
    descripcion: string;
}

/**
 * P42: elegir el producto del almacén con el que se vincula un elemento de EPP. Vinculado, el stock del EPP es el
 * del almacén y las entregas mueven el kardex general.
 */
export default function ProductoAlmacenPicker({
    value,
    onChange,
    stockEnEpp,
}: {
    value: ProductoAlmacen | null;
    onChange: (p: ProductoAlmacen | null) => void;
    /** Stock que hoy lleva el EPP: al vincular, pasa al almacén. */
    stockEnEpp?: number;
}) {
    const [q, setQ] = useState('');
    const [resultados, setResultados] = useState<ProductoAlmacen[]>([]);
    const [buscando, setBuscando] = useState(false);

    useEffect(() => {
        const termino = q.trim();
        if (termino.length < 2) { setResultados([]); return; }
        let cancelado = false;
        const t = setTimeout(async () => {
            setBuscando(true);
            try {
                const res = await safeApiRequest(`/api/ventas/productos?${new URLSearchParams({ q: termino, limit: '15' })}`);
                const data = res.ok ? await res.json() : null;
                if (!cancelado) setResultados((data?.productos || []).map((p: any) => ({ id: p.id, sku: p.sku, descripcion: p.descripcion })));
            } catch {
                if (!cancelado) setResultados([]);
            } finally {
                if (!cancelado) setBuscando(false);
            }
        }, 300);
        return () => { cancelado = true; clearTimeout(t); };
    }, [q]);

    return (
        <div className="p-3.5 rounded-2xl border border-border bg-surface-sunken space-y-2">
            <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Warehouse className="w-4 h-4 text-muted-foreground" aria-hidden="true" /> Stock en el almacén
            </span>
            {value ? (
                <div className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 text-[13px] text-foreground truncate">
                        <span className="font-mono">{value.sku}</span> · {value.descripcion}
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>
                        <X aria-hidden="true" /> Desvincular
                    </button>
                </div>
            ) : (
                <>
                    <div className="relative">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
                        <input
                            type="search"
                            className="input !pl-9"
                            placeholder="Buscar producto por SKU o descripción…"
                            aria-label="Buscar producto del almacén"
                            value={q}
                            onChange={e => setQ(e.target.value)}
                        />
                    </div>
                    {(buscando || resultados.length > 0) && (
                        <ul className="max-h-44 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border">
                            {buscando && <li className="px-3 py-2 text-xs text-muted-foreground">Buscando…</li>}
                            {resultados.map(p => (
                                <li key={p.id}>
                                    <button type="button" className="w-full text-left px-3 py-2 text-[13px] hover:bg-muted" onClick={() => { onChange(p); setQ(''); setResultados([]); }}>
                                        <span className="font-mono">{p.sku}</span> · {p.descripcion}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
            <p className="text-[11px] text-muted-foreground leading-snug">
                {value
                    ? 'El stock, los ingresos y los ajustes se gestionan en Almacén. Las entregas descuentan del almacén predeterminado.'
                    : `Opcional. Si lo vinculás a un producto, el stock pasa a llevarse en Almacén${stockEnEpp ? ` (las ${stockEnEpp} unidades de hoy entran al almacén predeterminado)` : ''}.`}
            </p>
        </div>
    );
}
