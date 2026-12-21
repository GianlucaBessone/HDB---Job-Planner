'use client';

/** Elegir una columna de las tablas de la consulta (agrupadas por tabla, con su tipo y si es clave). */
import { useMemo, type ReactNode } from 'react';
import { Key, Link2 } from 'lucide-react';
import type { RefCampo } from '@/lib/datos/compilador';
import MenuBuscable, { type GrupoMenu } from './MenuBuscable';
import { refDe, type CampoVisual, type GrupoCampos } from './tipos';

interface Props {
    grupos: GrupoCampos[];
    onElegir: (ref: RefCampo) => void;
    etiqueta: string;
    children: ReactNode;
    className?: string;
    /** Solo las columnas que sirven (p. ej., numéricas para una suma). */
    filtro?: (c: CampoVisual) => boolean;
    ayuda?: string;
    valor?: RefCampo | null;
    disabled?: boolean;
}

export default function SelectorCampo({ grupos, onElegir, etiqueta, children, className, filtro, ayuda, valor, disabled }: Props) {
    const menu: GrupoMenu[] = useMemo(() => grupos.map(g => ({
        id: g.alias,
        titulo: <>{g.tabla} <span className="font-normal normal-case">({g.alias})</span></>,
        opciones: g.campos.filter(c => !filtro || filtro(c)).map(c => ({
            id: `${g.alias}\u0000${c.nombreCampo}`,
            texto: c.nombreCampo,
            detalle: c.tipoTexto,
            titulo: c.descripcion ?? undefined,
            buscar: `${g.alias} ${g.tabla} ${c.descripcion ?? ''}`,
            icono: c.clave === 'PK' ? <Key className="text-warning-600" aria-label="Clave primaria" />
                : c.clave === 'FK' ? <Link2 className="text-info-600" aria-label="Clave foránea" /> : null,
        })),
    })), [grupos, filtro]);

    const elegir = (id: string) => {
        const [alias, campo] = id.split('\u0000');
        const c = grupos.find(g => g.alias === alias)?.campos.find(x => x.nombreCampo === campo);
        if (c) onElegir(refDe(alias, c));
    };

    return (
        <MenuBuscable
            grupos={menu}
            onElegir={elegir}
            etiqueta={etiqueta}
            className={className}
            ayuda={ayuda}
            placeholder="Buscar columna…"
            vacio={grupos.length === 0 ? 'Elegí primero la tabla de datos.' : 'Ninguna columna coincide.'}
            valorId={valor ? `${valor.alias}\u0000${valor.campo}` : null}
            disabled={disabled}
        >
            {children}
        </MenuBuscable>
    );
}
