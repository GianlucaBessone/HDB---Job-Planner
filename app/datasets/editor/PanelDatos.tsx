'use client';

/**
 * Panel izquierdo del editor: tablas y columnas del diccionario (sin las protegidas) y variables.
 * - Modo SQL: un clic inserta el nombre en el cursor del editor, entre comillas dobles cuando PostgreSQL lo exige.
 * - Modo visual (`visual`): un clic en una tabla la usa en la consulta (como tabla de datos o unida) y uno en una
 *   columna la agrega al resultado; las tablas que ya están muestran su alias.
 */
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Eye, Key, Link2, Search, Table2 } from 'lucide-react';
import { Spinner } from '@/components/ui';
import { cn } from '@/lib/cn';
import { coincideBusqueda, normalizarTexto } from '@/lib/tablas/filtrar';
import type { VariableDefinicion } from '@/lib/datos/variables';

export interface CampoDatos {
    nombreCampo: string;
    tipo: string;
    descripcion: string | null;
    clave: 'PK' | 'FK' | null;
}

export interface TablaDatos {
    nombreTabla: string;
    descripcion: string | null;
    cantidadRegistros: number | null;
    campos: CampoDatos[];
}

export const VARIABLES_SISTEMA: { nombre: string; descripcion: string }[] = [
    { nombre: 'FECHA_ACTUAL', descripcion: 'Hoy (AAAA-MM-DD)' },
    { nombre: 'AYER', descripcion: 'Ayer' },
    { nombre: 'INICIO_MES', descripcion: 'Primer día del mes' },
    { nombre: 'FIN_MES', descripcion: 'Último día del mes' },
    { nombre: 'HACE_7_DIAS', descripcion: 'Hace 7 días' },
    { nombre: 'HACE_30_DIAS', descripcion: 'Hace 30 días' },
    { nombre: 'INICIO_ANIO', descripcion: 'Primer día del año' },
    { nombre: 'FIN_ANIO', descripcion: 'Último día del año' },
    { nombre: 'MES_ACTUAL', descripcion: 'Número del mes (1-12)' },
    { nombre: 'ANIO_ACTUAL', descripcion: 'Año (ej. 2026)' },
    { nombre: 'DIA_ACTUAL', descripcion: 'Día del mes' },
    { nombre: 'INICIO_PERIODO', descripcion: 'Primer día del período que calcula un indicador (sin indicador, el del mes en curso)' },
    { nombre: 'FIN_PERIODO', descripcion: 'Último día del período que calcula un indicador (con hora: columna::date <= {{FIN_PERIODO}})' },
];

const identificador = (nombre: string) => (/^[a-z_][a-z_\d]*$/.test(nombre) ? nombre : `"${nombre.replace(/"/g, '""')}"`);

interface Props {
    tablas: TablaDatos[];
    cargando: boolean;
    error: string | null;
    variables: VariableDefinicion[];
    onInsertar: (texto: string) => void;
    onMuestra: (tabla: string) => void;
    soloLectura?: boolean;
    /** Modo visual: qué hace un clic y qué tablas ya están en la consulta (con sus alias). */
    visual?: {
        onTabla: (tabla: string) => void;
        onCampo: (tabla: string, campo: string) => void;
        aliases: Record<string, string[]>;
    };
}

export default function PanelDatos({ tablas, cargando, error, variables, onInsertar, onMuestra, soloLectura, visual }: Props) {
    const [busqueda, setBusqueda] = useState('');
    const [abiertas, setAbiertas] = useState<Set<string>>(new Set());

    const visibles = useMemo(() => {
        const q = normalizarTexto(busqueda.trim());
        if (!q) return tablas.map(t => ({ tabla: t, campos: t.campos, porCampo: false }));
        return tablas
            .map(t => {
                const porNombre = coincideBusqueda(busqueda, [t.nombreTabla, t.descripcion]);
                const campos = t.campos.filter(c => coincideBusqueda(busqueda, [c.nombreCampo]));
                const nombre = normalizarTexto(t.nombreTabla);
                // Primero el nombre exacto, después los que empiezan así, los que lo contienen y, al final, por columna.
                const orden = nombre === q ? 0 : nombre.startsWith(q) ? 1 : nombre.includes(q) ? 2 : porNombre ? 3 : 4;
                return { tabla: t, campos: porNombre ? t.campos : campos, porCampo: !porNombre && campos.length > 0, porNombre, orden };
            })
            .filter(x => x.porNombre || x.porCampo)
            .sort((a, b) => a.orden - b.orden);
    }, [tablas, busqueda]);

    const alternar = (nombre: string) => setAbiertas(prev => {
        const sig = new Set(prev);
        if (sig.has(nombre)) sig.delete(nombre); else sig.add(nombre);
        return sig;
    });

    const personalizadas = variables.filter(v => v.tipo === 'personalizada' && v.nombre);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="border-b border-border p-2.5">
                <label className="relative block">
                    <span className="sr-only">Buscar tabla o columna</span>
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input
                        type="search"
                        value={busqueda}
                        onChange={e => setBusqueda(e.target.value)}
                        placeholder="Buscar tabla o columna…"
                        className="input h-8 pl-8 text-[13px]"
                    />
                </label>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto py-1" aria-label="Tablas del diccionario">
                {cargando ? (
                    <div className="flex items-center gap-2 px-3 py-4 text-[13px] text-muted-foreground"><Spinner className="h-4 w-4" /> Cargando tablas…</div>
                ) : error ? (
                    <p className="px-3 py-4 text-[13px] text-muted-foreground">{error}</p>
                ) : visibles.length === 0 ? (
                    <p className="px-3 py-4 text-[13px] text-muted-foreground">{tablas.length === 0 ? 'El diccionario está vacío: sincronizalo desde Diccionario de datos.' : 'Ninguna tabla coincide.'}</p>
                ) : (
                    <ul>
                        {visibles.map(({ tabla, campos, porCampo }) => {
                            const abierta = abiertas.has(tabla.nombreTabla) || porCampo;
                            return (
                                <li key={tabla.nombreTabla}>
                                    <div className="group flex items-center gap-0.5 px-1.5">
                                        <button
                                            type="button"
                                            aria-expanded={abierta}
                                            aria-label={`${abierta ? 'Cerrar' : 'Ver'} columnas de ${tabla.nombreTabla}`}
                                            onClick={() => alternar(tabla.nombreTabla)}
                                            className="btn btn-ghost btn-icon btn-sm btn-icon-inline"
                                        >
                                            {abierta ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={soloLectura}
                                            onClick={() => (visual ? visual.onTabla(tabla.nombreTabla) : onInsertar(identificador(tabla.nombreTabla)))}
                                            title={`${tabla.descripcion ?? tabla.nombreTabla}\n${visual ? (visual.aliases[tabla.nombreTabla] ? 'Ya está en la consulta. Clic: unirla otra vez' : 'Clic: usarla en la consulta') : 'Clic: insertar el nombre'}`}
                                            className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-1 text-left text-[13px] text-foreground hover:bg-slate-50 dark:hover:bg-slate-800/40 disabled:cursor-default"
                                        >
                                            <Table2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                            <span className="truncate font-medium">{tabla.nombreTabla}</span>
                                            {visual?.aliases[tabla.nombreTabla] && (
                                                <span className="shrink-0 rounded bg-brand-50 px-1 text-[11px] font-medium text-brand-700 dark:bg-brand-950/40 dark:text-brand-300" title="En la consulta, con este alias">
                                                    {visual.aliases[tabla.nombreTabla].join(', ')}
                                                </span>
                                            )}
                                            {tabla.cantidadRegistros != null && (
                                                <span className="ml-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">{tabla.cantidadRegistros.toLocaleString('es-AR')}</span>
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`Ver 5 filas de ${tabla.nombreTabla}`}
                                            title="Ver 5 filas de ejemplo"
                                            onClick={() => onMuestra(tabla.nombreTabla)}
                                            className="btn btn-ghost btn-icon btn-sm btn-icon-inline opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                                        >
                                            <Eye aria-hidden="true" />
                                        </button>
                                    </div>
                                    {abierta && (
                                        <ul className="mb-1 ml-7 border-l border-border pl-1.5">
                                            {campos.map(c => (
                                                <li key={c.nombreCampo}>
                                                    <button
                                                        type="button"
                                                        disabled={soloLectura}
                                                        onClick={() => (visual ? visual.onCampo(tabla.nombreTabla, c.nombreCampo) : onInsertar(identificador(c.nombreCampo)))}
                                                        title={`${c.descripcion ?? c.nombreCampo} · ${c.tipo}\n${visual ? 'Clic: agregarla al resultado' : 'Clic: insertar el nombre'}`}
                                                        className="flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[12.5px] hover:bg-slate-50 dark:hover:bg-slate-800/40 disabled:cursor-default"
                                                    >
                                                        {c.clave === 'PK' ? <Key className="h-3 w-3 shrink-0 text-warning-600" aria-label="Clave primaria" />
                                                            : c.clave === 'FK' ? <Link2 className="h-3 w-3 shrink-0 text-info-600" aria-label="Clave foránea" />
                                                                : <span className="w-3 shrink-0" />}
                                                        <span className="truncate text-foreground">{c.nombreCampo}</span>
                                                        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{c.tipo}</span>
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            <section aria-label="Variables" className="max-h-[40%] shrink-0 overflow-y-auto border-t border-border px-2.5 py-2">
                <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Variables</h3>
                <p className="mb-1.5 text-[12px] text-muted-foreground">
                    Se calculan al ejecutar, en la zona horaria del dataset.{visual && ' Elegilas en el valor de un filtro.'}
                </p>
                <ul className="flex flex-col">
                    {[...VARIABLES_SISTEMA.map(v => ({ ...v, propia: false })), ...personalizadas.map(v => ({ nombre: v.nombre, descripcion: `Valor: ${v.valorDefecto ?? '—'}`, propia: true }))].map(v => (
                        <li key={v.nombre}>
                            <button
                                type="button"
                                disabled={soloLectura || !!visual}
                                onClick={() => onInsertar(`{{${v.nombre}}}`)}
                                className={cn('flex w-full items-baseline gap-2 rounded px-1.5 py-0.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 disabled:cursor-default')}
                            >
                                <code className="shrink-0 text-[12px] text-brand-700 dark:text-brand-300">{`{{${v.nombre}}}`}</code>
                                <span className="truncate text-[12px] text-muted-foreground">{v.descripcion}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    );
}
