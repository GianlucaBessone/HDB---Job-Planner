'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarClock, Info } from 'lucide-react';
import { Field, Input, Select } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { useAcceso } from '@/lib/store/useAccessStore';
import { ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import {
    AGREGACIONES,
    AYUDA_AGREGACION,
    AYUDA_PERIODO_CALCULO,
    ETIQUETA_AGREGACION,
    ETIQUETA_PERIODO_CALCULO,
    PERIODOS_CALCULO,
    agregacionParaCampo,
    agregacionesPara,
    errorDeAgregacion,
    etiquetaTipoColumna,
    periodoACalcular,
    type Agregacion,
    type PeriodoCalculo,
} from '@/lib/okr/automaticos';
import { formatearValor, type TipoValor } from '@/lib/okr/indicadores';
import type { Frecuencia } from '@/lib/okr/periodos';
import type { FuenteDataset } from '@/lib/okr/tipos';
import { fechaHora } from '../okr/formato';

export interface ValorFuente {
    datasetId: string;
    campoValor: string;
    agregacion: Agregacion;
    periodoCalculo: PeriodoCalculo;
}

type Vista = { valor: number | null; fecha: string | null; filas: number; error: string | null };

/** En el selector de campo: contar filas, sin columna (se guarda campo vacío y función Cantidad). */
const FILAS = '__filas__';

/**
 * De dónde sale el valor de un indicador automático: el dataset (con su categoría, su estado y su programación), la
 * columna del resultado (con su tipo), la función (solo las que sirven para ese tipo), el período que se calcula y una
 * vista previa con el último resultado guardado. Nadie escribe nombres de columnas a mano salvo que el dataset todavía
 * no se haya ejecutado.
 */
export default function SelectorFuenteDatos({
    valor,
    onChange,
    errores,
    frecuencia,
    tipoValor,
    unidadMedida,
    junto,
}: {
    valor: ValorFuente;
    onChange: (cambio: Partial<ValorFuente>) => void;
    errores: Partial<Record<'datasetId' | 'campoValor' | 'funcionAgregacion' | 'periodoCalculo', string>>;
    frecuencia: Frecuencia;
    tipoValor: TipoValor;
    unidadMedida: string;
    /** Va al lado del período (p. ej., el interruptor de carga manual del formulario). */
    junto?: React.ReactNode;
}) {
    const { puedeVer } = useAcceso();
    const idDataset = useId();
    const [fuentes, setFuentes] = useState<FuenteDataset[] | null>(null);
    const [errorFuentes, setErrorFuentes] = useState(false);
    const [vista, setVista] = useState<Vista | null>(null);

    useEffect(() => {
        let vivo = true;
        fetch('/api/okr-kpi/fuentes')
            .then(r => (r.ok ? r.json() : Promise.reject()))
            .then(lista => vivo && setFuentes(Array.isArray(lista) ? lista : []))
            .catch(() => {
                if (!vivo) return;
                setFuentes([]);
                setErrorFuentes(true);
            });
        return () => { vivo = false; };
    }, []);

    const fuente = fuentes?.find(f => f.id === valor.datasetId) ?? null;
    const columnas = fuente?.columnas ?? [];
    const columna = columnas.find(c => c.nombre === valor.campoValor) ?? null;
    const conColumnas = columnas.length > 0;
    // Con las columnas a la vista, la función se elige después del campo (depende de su tipo).
    const sinCampo = conColumnas && !valor.campoValor && valor.agregacion !== 'COUNT';
    const posibles: Agregacion[] = !valor.campoValor ? (conColumnas ? ['COUNT'] : [...AGREGACIONES]) : agregacionesPara(columna?.tipo, true);
    const errorFuncion = errores.funcionAgregacion || (valor.campoValor ? errorDeAgregacion(valor.agregacion, valor.campoValor, columna?.tipo) : null) || undefined;

    const opciones = useMemo(
        () => (fuentes ?? []).map(f => ({
            id: f.id,
            nombre: `${f.codigoDataset} · ${f.nombre}`,
            extra: [f.categoria, !f.habilitado || f.estado === 'Inactivo' ? 'deshabilitado' : f.conError ? 'con error' : null, f.programado ? null : 'sin programación'].filter(Boolean).join(' · ') || null,
        })),
        [fuentes]
    );

    // Vista previa con el último resultado guardado (sin ejecutar el dataset).
    const listo = !!valor.datasetId && (!!valor.campoValor || valor.agregacion === 'COUNT') && !errorFuncion;
    useEffect(() => {
        setVista(null);
        if (!listo) return;
        const q = new URLSearchParams({ datasetId: valor.datasetId, tipoValor });
        if (valor.campoValor) q.set('campoValor', valor.campoValor);
        if (valor.agregacion !== 'PRIMERO') q.set('funcionAgregacion', valor.agregacion);
        const control = new AbortController();
        const t = setTimeout(() => {
            fetch(`/api/okr-kpi/fuentes/vista-previa?${q}`, { signal: control.signal })
                .then(r => r.json().then(j => (r.ok ? j : { valor: null, fecha: null, filas: 0, error: j?.error || 'No se pudo calcular la vista previa' })))
                .then(j => setVista(j))
                .catch(() => undefined);
        }, 300);
        return () => {
            clearTimeout(t);
            control.abort();
        };
    }, [listo, valor.datasetId, valor.campoValor, valor.agregacion, tipoValor]);

    const elegirDataset = (id: string) => {
        const f = fuentes?.find(x => x.id === id);
        // Sin variables de período la consulta calcula con los datos de hoy: lo coherente es guardarlo en el período en curso.
        onChange({ datasetId: id, campoValor: '', agregacion: 'PRIMERO', ...(f ? { periodoCalculo: f.usaPeriodo ? 'anterior' : 'en_curso' } : {}) });
    };
    const elegirCampo = (nombre: string) => {
        if (nombre === FILAS) return onChange({ campoValor: '', agregacion: 'COUNT' });
        if (!nombre) return onChange({ campoValor: '', agregacion: valor.agregacion === 'COUNT' ? 'PRIMERO' : valor.agregacion });
        const c = columnas.find(x => x.nombre === nombre);
        onChange({ campoValor: nombre, agregacion: agregacionParaCampo(valor.agregacion, c?.tipo, true) });
    };

    const hoyCalcula = periodoACalcular(frecuencia, valor.periodoCalculo, new Date(), ZONA_HORARIA_PREDETERMINADA);
    const sinPeriodo = !!fuente && !fuente.usaPeriodo && valor.periodoCalculo === 'anterior';

    return (
        <>
            <Field
                label="Dataset"
                required
                htmlFor={idDataset}
                error={errores.datasetId}
                hint={fuentes === null ? 'Cargando datasets…' : errorFuentes ? 'No se pudieron leer los datasets.' : fuentes.length === 0 ? 'No hay datasets disponibles.' : undefined}
                className="sm:col-span-2"
            >
                <SearchableSelect
                    id={idDataset}
                    options={opciones}
                    value={valor.datasetId}
                    onChange={elegirDataset}
                    placeholder="Elegí un dataset"
                    searchPlaceholder="Buscar por código, nombre o categoría…"
                    emptyMessage="Ningún dataset coincide"
                    allowClear={false}
                    size="lg"
                    className="text-sm"
                />
            </Field>

            {fuente && (
                <div className="sm:col-span-2 -mt-1 space-y-1 text-xs" aria-live="polite">
                    <p className="flex items-start gap-1.5 text-muted-foreground">
                        <CalendarClock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                            {fuente.programado ? (
                                <>Se ejecuta: <span className="text-foreground">{fuente.programacion}</span>{fuente.proxima ? ` (próxima: ${fechaHora(fuente.proxima)})` : ''}. El indicador se actualiza después de cada ejecución.</>
                            ) : (
                                <>
                                    <span className="font-medium text-warning-700 dark:text-warning-300">{fuente.programacion}.</span>{' '}
                                    El indicador solo se actualiza con «Actualizar ahora» hasta que el dataset tenga una programación
                                    {puedeVer('/datasets') ? <> (<Link href={`/datasets?dataset=${encodeURIComponent(fuente.id)}`} className="text-primary hover:underline">programarlo en Datasets</Link>)</> : ' (pedíselo a quien administra los datasets)'}.
                                </>
                            )}
                        </span>
                    </p>
                    {(!fuente.habilitado || fuente.estado === 'Inactivo') && (
                        <p className="flex items-start gap-1.5 text-warning-700 dark:text-warning-300">
                            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" /> El dataset está deshabilitado: no se ejecuta hasta que lo habiliten.
                        </p>
                    )}
                    {fuente.conError && fuente.habilitado && (
                        <p className="flex items-start gap-1.5 text-danger-700 dark:text-danger-400">
                            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" /> La última ejecución del dataset falló.
                        </p>
                    )}
                </div>
            )}

            {conColumnas ? (
                <Select label="Campo" required value={valor.campoValor || (valor.agregacion === 'COUNT' ? FILAS : '')} onChange={e => elegirCampo(e.target.value)} error={errores.campoValor}
                    hint={fuente?.ultimaEjecucion ? `Columnas de la última ejecución (${fechaHora(fuente.ultimaEjecucion)}).` : 'Columnas de la última ejecución.'}>
                    <option value="">Elegí un campo</option>
                    <option value={FILAS}>Ninguno: contar filas</option>
                    {columnas.map(c => <option key={c.nombre} value={c.nombre}>{c.nombre} ({etiquetaTipoColumna(c.tipo)})</option>)}
                    {valor.campoValor && !columna && <option value={valor.campoValor}>{valor.campoValor} (no está en la última ejecución)</option>}
                </Select>
            ) : (
                <Input label="Campo" required={valor.agregacion !== 'COUNT'} value={valor.campoValor} onChange={e => onChange({ campoValor: e.target.value })} error={errores.campoValor} maxLength={120}
                    disabled={!valor.datasetId}
                    hint={!valor.datasetId ? 'Elegí primero el dataset.' : 'El dataset todavía no se ejecutó: escribí el nombre de la columna o ejecutalo para elegirla de la lista.'} />
            )}

            {sinCampo || !valor.datasetId ? (
                <Select label="Función" value="" disabled hint="Las funciones posibles dependen del campo.">
                    <option value="">Elegí primero el campo</option>
                </Select>
            ) : (
                <Select label="Función" value={valor.agregacion} onChange={e => onChange({ agregacion: e.target.value as Agregacion })} error={errorFuncion}
                    hint={AYUDA_AGREGACION[valor.agregacion]}>
                    {posibles.map(a => <option key={a} value={a}>{ETIQUETA_AGREGACION[a]}</option>)}
                    {!posibles.includes(valor.agregacion) && <option value={valor.agregacion}>{ETIQUETA_AGREGACION[valor.agregacion]} (no sirve para este campo)</option>}
                </Select>
            )}

            <Select label="Período que calcula" value={valor.periodoCalculo} onChange={e => onChange({ periodoCalculo: e.target.value as PeriodoCalculo })} error={errores.periodoCalculo}
                hint={`${AYUDA_PERIODO_CALCULO[valor.periodoCalculo]} Hoy calcularía ${hoyCalcula.etiqueta}.`}>
                {PERIODOS_CALCULO.map(p => <option key={p} value={p}>{ETIQUETA_PERIODO_CALCULO[p]}</option>)}
            </Select>
            {junto}

            {fuente && (
                <div className="sm:col-span-2 space-y-1.5 text-sm" aria-live="polite">
                    {sinPeriodo && (
                        <p className="flex items-start gap-1.5 text-warning-700 dark:text-warning-300">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                                La consulta de {fuente.codigoDataset} no usa {'{{INICIO_PERIODO}}'} ni {'{{FIN_PERIODO}}'}: calcula con los datos de hoy y los guardaría en {hoyCalcula.etiqueta}.
                                Filtrá las fechas del dataset con esas variables o elegí «{ETIQUETA_PERIODO_CALCULO.en_curso}».
                            </span>
                        </p>
                    )}
                    {fuente.usaPeriodo && (
                        <p className="flex items-start gap-1.5 text-muted-foreground">
                            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            La consulta filtra por período: cada actualización la ejecuta con las fechas del período que calcula, y se puede recalcular un período pasado.
                        </p>
                    )}
                    {listo && (
                        <p className={vista?.error ? 'text-warning-700 dark:text-warning-300' : 'text-muted-foreground'}>
                            {!vista ? 'Calculando con el último resultado…'
                                : vista.error ? vista.error
                                : <>Con el último resultado ({fechaHora(vista.fecha)}, {vista.filas} {vista.filas === 1 ? 'fila' : 'filas'}), el valor sería{' '}
                                    <span className="font-semibold tabular-nums text-foreground">{formatearValor(vista.valor, { tipoValor, unidadMedida })}</span>.</>}
                        </p>
                    )}
                </div>
            )}
        </>
    );
}
