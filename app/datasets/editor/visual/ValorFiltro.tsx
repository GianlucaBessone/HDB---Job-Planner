'use client';

/**
 * Valores de un filtro del constructor visual, según el tipo de la columna: fecha con calendario, número, texto con
 * los valores que ya existen en la tabla (`/api/datasets/valores`, hasta 100) y, en fechas y números, una variable
 * del sistema (`{{INICIO_MES}}`) que se calcula al ejecutar. Las variables propias no se ofrecen: se insertan como
 * SQL tal cual y, sin comillas, un texto se tomaría como nombre de columna.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Braces, Plus, Search, X } from 'lucide-react';
import { Spinner } from '@/components/ui';
import { cn } from '@/lib/cn';
import { esFecha, type TipoCampo } from '@/lib/datos/compilador';
import { normalizarTexto } from '@/lib/tablas/filtrar';
import { VARIABLES_SISTEMA } from '../PanelDatos';

const VARIABLES_FECHA = new Set(['FECHA_ACTUAL', 'AYER', 'INICIO_MES', 'FIN_MES', 'HACE_7_DIAS', 'HACE_30_DIAS', 'INICIO_ANIO', 'FIN_ANIO', 'INICIO_PERIODO', 'FIN_PERIODO']);
const VARIABLES_NUMERO = new Set(['MES_ACTUAL', 'ANIO_ACTUAL', 'DIA_ACTUAL']);
const ES_VARIABLE = /^\{\{\s*([A-Za-zÑñ_][A-Za-zÑñ0-9_]*)\s*\}\}$/;

/** Variables del sistema que sirven para comparar con una columna de este tipo. */
export function variablesPara(tipo: TipoCampo | undefined): { nombre: string; descripcion: string }[] {
    return VARIABLES_SISTEMA.filter(v => (esFecha(tipo) ? VARIABLES_FECHA.has(v.nombre) : tipo === 'numero' ? VARIABLES_NUMERO.has(v.nombre) : false));
}

// ── Valores distintos (con caché por columna durante la sesión) ─────────────

const cache = new Map<string, { valores: string[]; hayMas: boolean }>();

export function useValoresDistintos(tabla: string | null, campo: string | null, buscar: string) {
    const [estado, setEstado] = useState<{ valores: string[]; hayMas: boolean; cargando: boolean; error: string | null }>({ valores: [], hayMas: false, cargando: false, error: null });
    const [pedido, setPedido] = useState(false);
    const cargar = useCallback(() => setPedido(true), []);
    const clave = tabla && campo ? `${tabla}.${campo}` : null;

    useEffect(() => { setPedido(false); }, [clave]);

    useEffect(() => {
        if (!pedido || !tabla || !campo) return;
        // Si la primera carga trajo todo, se filtra acá; si había más de 100, se busca en el servidor.
        const base = cache.get(`${tabla}.${campo}`);
        const q = buscar.trim();
        if (base && (!q || !base.hayMas)) {
            const valores = q ? base.valores.filter(v => normalizarTexto(v).includes(normalizarTexto(q))) : base.valores;
            setEstado({ valores, hayMas: q ? false : base.hayMas, cargando: false, error: null });
            return;
        }
        const control = new AbortController();
        const espera = setTimeout(async () => {
            setEstado(e => ({ ...e, cargando: true, error: null }));
            try {
                const res = await fetch('/api/datasets/valores', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ tabla, campo, buscar: q || null }),
                    signal: control.signal,
                });
                const datos = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(datos.error || 'No se pudieron traer los valores');
                if (!q) cache.set(`${tabla}.${campo}`, { valores: datos.valores, hayMas: datos.hayMas });
                setEstado({ valores: datos.valores, hayMas: datos.hayMas, cargando: false, error: null });
            } catch (e) {
                if (!control.signal.aborted) setEstado({ valores: [], hayMas: false, cargando: false, error: e instanceof Error ? e.message : 'No se pudieron traer los valores' });
            }
        }, q ? 300 : 0);
        return () => { clearTimeout(espera); control.abort(); };
    }, [pedido, tabla, campo, buscar]);

    return { ...estado, cargar, pedido };
}

// ── Un valor ─────────────────────────────────────────────────────────────

interface PropsValor {
    valor: string;
    onChange: (v: string) => void;
    tipo: TipoCampo | undefined;
    tabla: string | null;
    campo: string | null;
    etiqueta: string;
    soloLectura?: boolean;
}

export function CampoValor({ valor, onChange, tipo, tabla, campo, etiqueta, soloLectura }: PropsValor) {
    const idLista = useId();
    const opcionesVariables = useMemo(() => variablesPara(tipo), [tipo]);
    const variable = ES_VARIABLE.exec(valor.trim())?.[1] ?? null;
    const sugiereValores = !esFecha(tipo) && tipo !== 'logico';
    const distintos = useValoresDistintos(sugiereValores ? tabla : null, sugiereValores ? campo : null, '');

    if (variable) {
        const desc = opcionesVariables.find(v => v.nombre === variable)?.descripcion ?? VARIABLES_SISTEMA.find(v => v.nombre === variable)?.descripcion;
        return (
            <div className="flex items-center gap-1.5">
                <div className="input flex h-8 min-w-0 flex-1 items-center gap-1.5 text-[13px]" aria-label={etiqueta}>
                    <Braces className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />
                    <code className="truncate text-brand-700 dark:text-brand-300">{`{{${variable}}}`}</code>
                    {desc && <span className="truncate text-[12px] text-muted-foreground">· {desc}</span>}
                </div>
                {!soloLectura && (
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Quitar la variable y escribir un valor" title="Escribir un valor" onClick={() => onChange('')}>
                        <X aria-hidden="true" />
                    </button>
                )}
            </div>
        );
    }

    return (
        <div className="flex items-center gap-1.5">
            <input
                aria-label={etiqueta}
                type={esFecha(tipo) ? 'date' : 'text'}
                inputMode={tipo === 'numero' ? 'decimal' : undefined}
                value={valor}
                disabled={soloLectura}
                list={sugiereValores ? idLista : undefined}
                onFocus={() => { if (sugiereValores) distintos.cargar(); }}
                onChange={e => onChange(e.target.value)}
                placeholder={tipo === 'numero' ? 'Número' : 'Valor'}
                className="input h-8 min-w-0 flex-1 text-[13px]"
            />
            {sugiereValores && (
                <datalist id={idLista}>
                    {distintos.valores.map(v => <option key={v} value={v} />)}
                </datalist>
            )}
            {opcionesVariables.length > 0 && !soloLectura && (
                <select
                    aria-label="Usar una variable"
                    title="Usar una variable (se calcula al ejecutar)"
                    value=""
                    onChange={e => { if (e.target.value) onChange(`{{${e.target.value}}}`); }}
                    className="input h-8 w-[52px] shrink-0 px-1.5 text-[12px]"
                >
                    <option value="">{'{{ }}'}</option>
                    {opcionesVariables.map(v => <option key={v.nombre} value={v.nombre}>{`${v.nombre} · ${v.descripcion}`}</option>)}
                </select>
            )}
        </div>
    );
}

// ── Varios valores ("es uno de") ───────────────────────────────────────────

interface PropsLista {
    valores: string[];
    onChange: (v: string[]) => void;
    tipo: TipoCampo | undefined;
    tabla: string | null;
    campo: string | null;
    soloLectura?: boolean;
}

export function ListaValores({ valores, onChange, tipo, tabla, campo, soloLectura }: PropsLista) {
    const [buscar, setBuscar] = useState('');
    const [nuevo, setNuevo] = useState('');
    const distintos = useValoresDistintos(tabla, campo, buscar);
    const { cargar } = distintos;
    const elegidos = new Set(valores);
    const montado = useRef(false);
    useEffect(() => {
        if (!montado.current && !soloLectura) { montado.current = true; cargar(); }
    }, [cargar, soloLectura]);

    const alternar = (v: string) => onChange(elegidos.has(v) ? valores.filter(x => x !== v) : [...valores, v]);
    const agregar = () => {
        const v = nuevo.trim();
        if (v && !elegidos.has(v)) onChange([...valores, v]);
        setNuevo('');
    };

    return (
        <div className="flex flex-col gap-2">
            {valores.length > 0 && (
                <ul className="flex flex-wrap gap-1" aria-label="Valores elegidos">
                    {valores.map(v => (
                        <li key={v}>
                            <span className="badge badge-neutral max-w-[240px] pr-1">
                                <span className="truncate">{v}</span>
                                {!soloLectura && (
                                    <button type="button" onClick={() => alternar(v)} aria-label={`Quitar ${v}`} className="btn-icon-inline inline-flex h-4 w-4 items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-600">
                                        <X className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                )}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
            {!soloLectura && (
                <>
                    <div className="flex gap-1.5">
                        <input
                            aria-label="Agregar un valor"
                            type={esFecha(tipo) ? 'date' : 'text'}
                            inputMode={tipo === 'numero' ? 'decimal' : undefined}
                            value={nuevo}
                            onChange={e => setNuevo(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } }}
                            placeholder="Escribir un valor"
                            className="input h-8 min-w-0 flex-1 text-[13px]"
                        />
                        <button type="button" className="btn btn-secondary btn-sm" onClick={agregar} disabled={!nuevo.trim()}>
                            <Plus aria-hidden="true" /> Agregar
                        </button>
                    </div>
                    {!esFecha(tipo) && (
                        <div className="rounded-lg border border-border">
                            <label className="relative block border-b border-border">
                                <span className="sr-only">Buscar entre los valores de la columna</span>
                                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                <input
                                    type="search"
                                    value={buscar}
                                    onChange={e => setBuscar(e.target.value)}
                                    placeholder="Buscar en la columna…"
                                    className="h-8 w-full rounded-t-lg bg-transparent pl-8 pr-2 text-[13px] focus:outline-none"
                                />
                            </label>
                            <div className="max-h-48 overflow-y-auto py-1">
                                {distintos.cargando ? (
                                    <p className="flex items-center gap-2 px-2.5 py-2 text-[12.5px] text-muted-foreground"><Spinner className="h-3.5 w-3.5" /> Buscando valores…</p>
                                ) : distintos.error ? (
                                    <p className="px-2.5 py-2 text-[12.5px] text-danger-700 dark:text-danger-400">{distintos.error}</p>
                                ) : distintos.valores.length === 0 ? (
                                    <p className="px-2.5 py-2 text-[12.5px] text-muted-foreground">{buscar ? 'Ningún valor coincide.' : 'La columna no tiene valores.'}</p>
                                ) : (
                                    <ul aria-label="Valores de la columna">
                                        {distintos.valores.map(v => (
                                            <li key={v}>
                                                <label className={cn('flex cursor-pointer items-center gap-2 px-2.5 py-1 text-[13px] hover:bg-slate-50 dark:hover:bg-slate-800/40')}>
                                                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={elegidos.has(v)} onChange={() => alternar(v)} />
                                                    <span className="truncate">{v}</span>
                                                </label>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                            {distintos.hayMas && !distintos.cargando && (
                                <p className="border-t border-border px-2.5 py-1.5 text-[11.5px] text-muted-foreground">Hay más de 100 valores: escribí para buscar.</p>
                            )}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
