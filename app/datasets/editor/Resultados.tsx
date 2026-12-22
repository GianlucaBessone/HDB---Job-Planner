'use client';

/**
 * Resultado de probar la consulta en el editor: filas (hasta 100), un perfil por columna (completitud, distintos,
 * mínimo y máximo), las filas como gráfico (sin guardar nada), el SQL tal como se ejecutó (con las variables
 * resueltas y el límite) y los avisos de costo que anticipa el plan de la consulta completa (tablas grandes enteras,
 * productos cruzados, resultados que se cortan).
 */
import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { AlertCircle, AlertTriangle, Copy } from 'lucide-react';
import { DataTable, EmptyState, Select, Skeleton, Tabs, type ColumnaTabla } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { duracionLegible } from '@/lib/datos/listadoDatasets';
import {
    MAXIMO_SERIES,
    TIPOS_GRAFICO_PRUEBA,
    columnasNumericas,
    configInicial,
    opcionGraficoPrueba,
    type ConfigGraficoPrueba,
    type TipoGraficoPrueba,
} from '@/lib/datos/graficoPrueba';

const PanelGrafico = dynamic(() => import('@/components/ui/PanelGrafico').then(m => m.PanelGrafico), {
    ssr: false,
    loading: () => <Skeleton className="h-[290px] w-full rounded-2xl" />,
});

export interface ResultadoPrueba {
    datos: Record<string, any>[];
    schema: { nombre: string; tipo: string }[];
    cantidadRegistros: number;
    duracionMs: number;
    consultaEjecutada: string;
    /** Lo que costaría la consulta completa, según el plan de PostgreSQL. */
    avisosCosto?: string[];
    /** "Muestra de Tabla" o la consulta del editor. */
    origen: string;
}

export interface ErrorPrueba {
    mensaje: string;
    sugerencia?: string | null;
}

type Fila = Record<string, any> & { __i: number };
type Pestana = 'filas' | 'perfil' | 'grafico' | 'sql';

const LIMITES = [10, 50, 100];

function texto(valor: unknown): string {
    if (valor === null || valor === undefined) return '';
    if (typeof valor === 'object') return JSON.stringify(valor);
    return String(valor);
}

interface Perfil {
    columna: string;
    tipo: string;
    completas: number;
    distintos: number;
    minimo: string;
    maximo: string;
}

function perfilar(datos: Record<string, any>[], schema: ResultadoPrueba['schema']): Perfil[] {
    return schema.map(({ nombre, tipo }) => {
        const valores = datos.map(f => f[nombre]).filter(v => v !== null && v !== undefined && v !== '');
        const distintos = new Set(valores.map(texto)).size;
        let minimo = '';
        let maximo = '';
        if (valores.length > 0) {
            const numericos = valores.every(v => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))));
            if (numericos) {
                const n = valores.map(Number);
                minimo = Math.min(...n).toLocaleString('es-AR');
                maximo = Math.max(...n).toLocaleString('es-AR');
            } else if (tipo === 'date' || valores.every(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v))) {
                const ordenados = valores.map(texto).sort();
                minimo = ordenados[0];
                maximo = ordenados[ordenados.length - 1];
            }
        }
        return { columna: nombre, tipo, completas: valores.length, distintos, minimo, maximo };
    });
}

interface Props {
    resultado: ResultadoPrueba | null;
    error: ErrorPrueba | null;
    cargando: boolean;
    limite: number;
    onLimite: (n: number) => void;
}

export default function Resultados({ resultado, error, cargando, limite, onLimite }: Props) {
    const [pestana, setPestana] = useState<Pestana>('filas');

    const filas: Fila[] = useMemo(() => (resultado?.datos ?? []).map((d, i) => ({ ...d, __i: i })), [resultado]);
    const columnas: ColumnaTabla<Fila>[] = useMemo(() => (resultado?.schema ?? []).map(c => ({
        id: `c_${c.nombre}`,
        encabezado: c.nombre,
        alinear: c.tipo === 'number' ? 'fin' as const : 'inicio' as const,
        valor: (f: Fila) => {
            const v = f[c.nombre];
            return v === null || v === undefined ? null : typeof v === 'number' ? v : texto(v);
        },
        celda: (f: Fila) => {
            const v = f[c.nombre];
            if (v === null || v === undefined) return <span className="text-muted-foreground">null</span>;
            return <span className="block max-w-[320px] truncate" title={texto(v)}>{texto(v)}</span>;
        },
        clase: c.tipo === 'number' ? 'tabular-nums' : undefined,
    })), [resultado]);
    const perfil = useMemo(() => (resultado ? perfilar(resultado.datos, resultado.schema) : []), [resultado]);
    const columnasPerfil: ColumnaTabla<Perfil>[] = [
        { id: 'columna', encabezado: 'Columna', valor: p => p.columna, clase: 'font-medium' },
        { id: 'tipo', encabezado: 'Tipo', ancho: 90, valor: p => p.tipo, clase: 'text-muted-foreground' },
        {
            id: 'completas', encabezado: 'Con dato', ancho: 110, alinear: 'fin',
            valor: p => p.completas,
            celda: p => <span className="tabular-nums">{p.completas} de {resultado?.cantidadRegistros ?? 0}</span>,
        },
        { id: 'distintos', encabezado: 'Distintos', ancho: 90, alinear: 'fin', valor: p => p.distintos, clase: 'tabular-nums' },
        { id: 'minimo', encabezado: 'Mínimo', ancho: 140, valor: p => p.minimo, clase: 'tabular-nums' },
        { id: 'maximo', encabezado: 'Máximo', ancho: 140, valor: p => p.maximo, clase: 'tabular-nums' },
    ];

    const barra = (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
            <Tabs
                label="Vista del resultado"
                value={pestana}
                onChange={id => setPestana(id as Pestana)}
                tabs={[
                    { id: 'filas', label: 'Filas', count: resultado?.cantidadRegistros },
                    { id: 'perfil', label: 'Perfil' },
                    { id: 'grafico', label: 'Gráfico' },
                    { id: 'sql', label: 'SQL ejecutado' },
                ]}
            />
            <div className="flex items-center gap-3 text-[12px] text-muted-foreground">
                {resultado && <span>{resultado.origen} · {duracionLegible(resultado.duracionMs)}</span>}
                <label className="flex items-center gap-1.5 whitespace-nowrap">
                    Probar con
                    <Select aria-label="Filas de la prueba" className="h-7 w-auto py-0 text-[12px]" value={limite} onChange={e => onLimite(Number(e.target.value))}>
                        {LIMITES.map(n => <option key={n} value={n}>{n} filas</option>)}
                    </Select>
                </label>
            </div>
        </div>
    );

    let contenido: React.ReactNode;
    if (error) {
        contenido = (
            <div role="alert" className="m-3 flex gap-2.5 rounded-md border border-danger-200 bg-danger-50 px-3 py-2.5 text-[13px] text-danger-800 dark:border-danger-900 dark:bg-danger-950/40 dark:text-danger-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                    <p className="font-medium">{error.mensaje}</p>
                    {error.sugerencia && <p className="mt-0.5 text-danger-700 dark:text-danger-300">{error.sugerencia}</p>}
                </div>
            </div>
        );
    } else if (!resultado && !cargando) {
        contenido = <EmptyState title="Probá la consulta para ver el resultado" description="Ctrl+Enter ejecuta la consulta con un límite de filas, sin guardar nada." />;
    } else if (pestana === 'sql' && resultado) {
        contenido = (
            <div className="relative m-3">
                <button
                    type="button"
                    className="btn btn-ghost btn-sm absolute right-1.5 top-1.5"
                    onClick={() => navigator.clipboard.writeText(resultado.consultaEjecutada).then(() => showToast('SQL copiado', 'success'))}
                >
                    <Copy aria-hidden="true" /> Copiar
                </button>
                <pre className="max-h-[320px] overflow-auto rounded-md border border-border bg-surface-sunken p-3 pr-20 font-mono text-[12px] text-foreground">{resultado.consultaEjecutada}</pre>
            </div>
        );
    } else if (pestana === 'grafico' && resultado) {
        contenido = <GraficoResultado resultado={resultado} />;
    } else if (pestana === 'perfil') {
        contenido = (
            <DataTable etiqueta="Perfil de columnas" datos={perfil} columnas={columnasPerfil} idFila={p => p.columna} cargando={cargando} unidad={['columna', 'columnas']} genero="f" />
        );
    } else {
        contenido = (
            <DataTable
                etiqueta="Resultado de la prueba"
                datos={filas}
                columnas={columnas}
                idFila={f => String(f.__i)}
                cargando={cargando}
                unidad={['fila', 'filas']}
                genero="f"
                exportar="prueba-dataset"
                vacio={<EmptyState title="La consulta no devolvió filas" />}
            />
        );
    }

    const avisosCosto = !error && resultado?.avisosCosto?.length ? resultado.avisosCosto : null;
    return (
        <div className="flex h-full min-h-0 flex-col">
            {barra}
            {avisosCosto && (
                <ul aria-label="Avisos de costo de la consulta" className="max-h-24 shrink-0 overflow-y-auto border-b border-warning-200 bg-warning-50 px-3 py-1.5 text-[12.5px] text-warning-900 dark:border-warning-900 dark:bg-warning-950/30 dark:text-warning-200">
                    {avisosCosto.map((a, i) => (
                        <li key={i} className="flex items-start gap-1.5 py-0.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{a}</span>
                        </li>
                    ))}
                </ul>
            )}
            {/* Debajo de lg la columna no tiene alto fijo: el resultado toma el alto de su contenido. */}
            <div className="flex-auto overflow-auto lg:min-h-0 lg:flex-1">{contenido}</div>
        </div>
    );
}

/**
 * Las filas de la prueba como gráfico: tipo, categorías y hasta 4 series numéricas. Sirve para ver la forma de los
 * datos antes de usarlos en un indicador; no se guarda.
 */
function GraficoResultado({ resultado }: { resultado: ResultadoPrueba }) {
    const numericas = useMemo(() => columnasNumericas(resultado.schema, resultado.datos), [resultado]);
    const [config, setConfig] = useState<ConfigGraficoPrueba | null>(() => configInicial(resultado.schema, resultado.datos));
    // Otra consulta con otras columnas: se vuelve a elegir; si las columnas siguen, se conserva lo elegido.
    useEffect(() => {
        setConfig(actual => {
            const nombres = resultado.schema.map(c => c.nombre);
            if (actual && nombres.includes(actual.x) && actual.series.some(s => numericas.includes(s))) {
                return { ...actual, series: actual.series.filter(s => numericas.includes(s)) };
            }
            return configInicial(resultado.schema, resultado.datos);
        });
    }, [resultado, numericas]);
    const opcion = useMemo(() => (config ? opcionGraficoPrueba(resultado.datos, config) : null), [resultado, config]);

    if (!config) {
        return (
            <EmptyState
                title="No hay columnas numéricas para graficar"
                description="El gráfico necesita al menos una columna con números (un total, una cantidad o un promedio) y otra para las categorías."
            />
        );
    }

    const torta = config.tipo === 'torta';
    const alternarSerie = (nombre: string) => setConfig(c => {
        if (!c) return c;
        if (torta) return { ...c, series: [nombre] };
        const tiene = c.series.includes(nombre);
        if (tiene) return c.series.length > 1 ? { ...c, series: c.series.filter(s => s !== nombre) } : c;
        return c.series.length < MAXIMO_SERIES ? { ...c, series: [...c.series, nombre] } : c;
    });

    return (
        <div className="space-y-2 p-2.5">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                    Tipo
                    <Select
                        aria-label="Tipo de gráfico"
                        className="h-8 w-auto py-0 text-[13px]"
                        value={config.tipo}
                        onChange={e => {
                            const tipo = e.target.value as TipoGraficoPrueba;
                            setConfig(c => (c ? { ...c, tipo, series: tipo === 'torta' ? c.series.slice(0, 1) : c.series } : c));
                        }}
                    >
                        {TIPOS_GRAFICO_PRUEBA.map(t => <option key={t.id} value={t.id}>{t.etiqueta}</option>)}
                    </Select>
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                    {torta ? 'Porciones' : 'Categorías (eje X)'}
                    <Select
                        aria-label="Columna de las categorías"
                        className="h-8 w-auto py-0 text-[13px]"
                        value={config.x}
                        onChange={e => setConfig(c => (c ? { ...c, x: e.target.value } : c))}
                    >
                        {resultado.schema.map(c => <option key={c.nombre} value={c.nombre}>{c.nombre}</option>)}
                    </Select>
                </label>
                <fieldset className="flex min-w-0 flex-col gap-1">
                    <legend className="mb-1 text-[12px] text-muted-foreground">
                        {torta ? 'Valor' : `Valores (hasta ${MAXIMO_SERIES})`}
                    </legend>
                    <div className="flex flex-wrap gap-1.5">
                        {numericas.map(n => {
                            const elegida = config.series.includes(n);
                            const lleno = !elegida && !torta && config.series.length >= MAXIMO_SERIES;
                            return (
                                <button
                                    key={n}
                                    type="button"
                                    aria-pressed={elegida}
                                    disabled={lleno}
                                    onClick={() => alternarSerie(n)}
                                    className={elegida
                                        ? 'btn btn-sm btn-tonal'
                                        : 'btn btn-sm btn-ghost text-muted-foreground'}
                                >
                                    {n}
                                </button>
                            );
                        })}
                    </div>
                </fieldset>
            </div>
            <PanelGrafico
                titulo={torta ? `${config.series[0]} por ${config.x}` : `${config.series.join(', ')} por ${config.x}`}
                subtitulo={`Con las ${resultado.cantidadRegistros} filas de la prueba · no se guarda`}
                alto="M"
                opcion={opcion ?? undefined}
                vacio={!opcion}
                mensajeVacio="Las filas de la prueba no tienen valores para graficar con esas columnas."
            />
        </div>
    );
}
