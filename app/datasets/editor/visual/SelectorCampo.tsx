'use client';

/**
 * Elegir una columna de las tablas de la consulta (agrupadas por tabla, con su tipo y si es clave) o un campo
 * calculado (al final, con el tipo que da su fórmula).
 */
import { useMemo, type ReactNode } from 'react';
import { Key, Link2, SquareFunction } from 'lucide-react';
import type { RefCampo, TipoCampo } from '@/lib/datos/compilador';
import { refCalculado } from '@/lib/datos/edicionVisual';
import MenuBuscable, { type GrupoMenu } from './MenuBuscable';
import { refDe, TIPO_CORTO, type CalculadoVisual, type GrupoCampos } from './tipos';

const CALCULADO = '\u0001';

interface Props {
    grupos: GrupoCampos[];
    /** Campos calculados de la definición (los que tienen error no se ofrecen). */
    calculados?: CalculadoVisual[];
    onElegir: (ref: RefCampo) => void;
    etiqueta: string;
    children: ReactNode;
    className?: string;
    /** Solo las columnas que sirven (p. ej., numéricas para una suma). */
    filtro?: (c: { tipo: TipoCampo }) => boolean;
    ayuda?: string;
    valor?: RefCampo | null;
    disabled?: boolean;
}

export default function SelectorCampo({ grupos, calculados, onElegir, etiqueta, children, className, filtro, ayuda, valor, disabled }: Props) {
    const menu: GrupoMenu[] = useMemo(() => {
        const tablas: GrupoMenu[] = grupos.map(g => ({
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
        }));
        const usables = (calculados ?? []).filter(x => x.tipo && !x.error && (!filtro || filtro({ tipo: x.tipo })));
        if (usables.length === 0) return tablas;
        return [...tablas, {
            id: 'calculados',
            titulo: 'Campos calculados',
            opciones: usables.map(x => ({
                id: `${CALCULADO}${x.c.id}`,
                texto: x.c.nombre,
                detalle: TIPO_CORTO[x.tipo!],
                titulo: x.c.formula,
                buscar: x.c.formula,
                icono: <SquareFunction className="text-brand-600 dark:text-brand-400" aria-label="Campo calculado" />,
            })),
        }];
    }, [grupos, calculados, filtro]);

    const elegir = (id: string) => {
        if (id.startsWith(CALCULADO)) {
            const x = calculados?.find(k => k.c.id === id.slice(1));
            if (x) onElegir(refCalculado(x.c, x.tipo ?? undefined));
            return;
        }
        const [alias, campo] = id.split('\u0000');
        const c = grupos.find(g => g.alias === alias)?.campos.find(k => k.nombreCampo === campo);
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
            valorId={valor ? (valor.calculado ? `${CALCULADO}${valor.calculado}` : `${valor.alias}\u0000${valor.campo}`) : null}
            disabled={disabled}
        >
            {children}
        </MenuBuscable>
    );
}
