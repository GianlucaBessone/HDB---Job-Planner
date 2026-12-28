'use client';

import { useRef, useState } from 'react';
import { MoneyInput } from '@/components/ui';
import { pesos } from '@/components/presupuestosServicio/cliente';

/**
 * Importe que se edita en la misma tabla: Enter o salir guarda, Escape cancela.
 * Con `onVaciar`, dejarlo vacío quita el valor propio.
 */
export default function CeldaImporte({ valor, etiqueta, onGuardar, onVaciar, vacio = 'Cargar' }: {
    valor: number | null;
    etiqueta: string;
    onGuardar: (v: number) => void;
    onVaciar?: () => void;
    vacio?: string;
}) {
    const [texto, setTexto] = useState<string | null>(null);
    // Al cerrarse, el campo pierde el foco: sin esto, Escape guardaría y Enter guardaría dos veces
    const cerrado = useRef(false);

    if (texto === null) {
        return (
            <button type="button" onClick={() => { cerrado.current = false; setTexto(valor === null ? '' : String(valor)); }} aria-label={`${etiqueta}: ${valor === null ? 'sin cargar' : pesos(valor)}. Editar`} className="btn btn-ghost btn-sm tabular-nums">
                {valor === null ? vacio : pesos(valor)}
            </button>
        );
    }
    const terminar = () => {
        if (cerrado.current) return;
        cerrado.current = true;
        const n = texto.trim() === '' ? null : Number(texto);
        setTexto(null);
        if (n === null) { if (valor !== null) onVaciar?.(); }
        else if (isFinite(n) && n >= 0 && n !== valor) onGuardar(n);
    };
    return (
        <MoneyInput
            autoFocus
            aria-label={etiqueta}
            className="input ml-auto w-32 text-right"
            value={texto}
            onValueChange={setTexto}
            onBlur={terminar}
            onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); terminar(); }
                // Que Escape cancele la edición sin cerrar el diálogo
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); cerrado.current = true; setTexto(null); }
            }}
        />
    );
}
