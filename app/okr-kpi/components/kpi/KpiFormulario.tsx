'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Database, PencilLine, Settings2 } from 'lucide-react';
import { Button, Dialog, Input, PersonaSelect, Select, Switch, Textarea, type PersonaOpcion } from '@/components/ui';
import { cn } from '@/lib/cn';
import { ETIQUETA_AGREGACION, FUNCIONES_AGREGACION, kpiEsquema } from '@/lib/okr/esquemas';
import {
    AYUDA_SENTIDO,
    ETIQUETA_SENTIDO,
    ETIQUETA_TIPO_VALOR,
    SENTIDOS,
    TIPOS_VALOR,
    parsearNumero,
    textoObjetivo,
    type Sentido,
    type TipoValor,
} from '@/lib/okr/indicadores';
import { FRECUENCIAS, type Frecuencia } from '@/lib/okr/periodos';
import type { AreaFila, CategoriaFila, KpiFila, OkrFila } from '@/lib/okr/tipos';

export interface FuenteDataset {
    id: string;
    codigoDataset: string;
    nombre: string;
    estado: string;
    habilitado: boolean;
    ultimaEjecucion: string | null;
    columnas: { nombre: string; tipo: string }[];
}

interface Datos {
    nombre: string;
    descripcion: string;
    okrId: string;
    areaId: string;
    sectorId: string;
    categoriaId: string;
    responsableCargaId: string;
    esSgi: boolean;
    sentido: Sentido;
    tipoValor: TipoValor;
    unidadMedida: string;
    valorObjetivo: string;
    valorMinimoAceptable: string;
    valorMaximoEsperado: string;
    frecuenciaMedicion: Frecuencia;
    tipoRegistro: 'Manual' | 'Dataset';
    datasetId: string;
    campoValor: string;
    funcionAgregacion: string;
    permiteCargaManual: boolean;
    formulaCalculo: string;
    fuenteDatos: string;
    estado: 'Activo' | 'Inactivo';
}

const vacio = (esSgi: boolean, okrId = ''): Datos => ({
    nombre: '', descripcion: '', okrId, areaId: '', sectorId: '', categoriaId: '', responsableCargaId: '', esSgi,
    sentido: 'mayor', tipoValor: 'numero', unidadMedida: '', valorObjetivo: '', valorMinimoAceptable: '', valorMaximoEsperado: '',
    frecuenciaMedicion: 'Mensual', tipoRegistro: 'Manual', datasetId: '', campoValor: '', funcionAgregacion: '', permiteCargaManual: false,
    formulaCalculo: '', fuenteDatos: '', estado: 'Activo',
});

const numeroATexto = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
    return (
        <fieldset className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3 first:border-t-0 first:pt-0">
            <legend className="sm:col-span-2 float-left w-full mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</legend>
            {children}
        </fieldset>
    );
}

/** Alta y edición de un indicador: identificación, organización, meta según el sentido y cómo se carga. */
export default function KpiFormulario({
    abierto,
    kpi,
    okrInicial,
    esSgiPorDefecto,
    areas,
    categorias,
    personas,
    onCerrar,
    onGuardado,
    onGestionarCategorias,
}: {
    abierto: boolean;
    kpi: KpiFila | null;
    okrInicial?: string | null;
    esSgiPorDefecto?: boolean;
    areas: AreaFila[];
    categorias: CategoriaFila[];
    personas: PersonaOpcion[];
    onCerrar: () => void;
    onGuardado: (kpi: KpiFila) => void;
    onGestionarCategorias?: () => void;
}) {
    const [d, setD] = useState<Datos>(vacio(false));
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);
    const [okrs, setOkrs] = useState<Pick<OkrFila, 'id' | 'codigoOkr' | 'nombre' | 'estado' | 'area' | 'sector'>[]>([]);
    const [fuentes, setFuentes] = useState<FuenteDataset[] | null>(null);

    useEffect(() => {
        if (!abierto) return;
        setErrores({});
        setErrorGeneral(null);
        setD(kpi ? {
            nombre: kpi.nombre,
            descripcion: kpi.descripcion ?? '',
            okrId: kpi.okr?.id ?? '',
            areaId: kpi.area?.id ?? '',
            sectorId: kpi.sector?.id ?? '',
            categoriaId: kpi.categoria?.id ?? '',
            responsableCargaId: kpi.responsableCarga?.id ?? '',
            esSgi: kpi.esSgi,
            sentido: kpi.sentido,
            tipoValor: kpi.tipoValor,
            unidadMedida: kpi.unidadMedida ?? '',
            valorObjetivo: numeroATexto(kpi.valorObjetivo),
            valorMinimoAceptable: kpi.sentido === 'menor' ? '' : numeroATexto(kpi.valorMinimoAceptable),
            valorMaximoEsperado: kpi.sentido === 'mayor' ? '' : numeroATexto(kpi.valorMaximoEsperado),
            frecuenciaMedicion: kpi.frecuencia,
            tipoRegistro: kpi.automatico ? 'Dataset' : 'Manual',
            datasetId: kpi.dataset?.id ?? '',
            campoValor: kpi.campoValor ?? '',
            funcionAgregacion: kpi.funcionAgregacion?.toUpperCase() ?? '',
            permiteCargaManual: kpi.permiteCargaManual,
            formulaCalculo: kpi.formulaCalculo ?? '',
            fuenteDatos: kpi.fuenteDatos ?? '',
            estado: kpi.estado === 'Inactivo' ? 'Inactivo' : 'Activo',
        } : vacio(!!esSgiPorDefecto, okrInicial ?? ''));
        // Objetivos y datasets para elegir (se piden al abrir: no hacen falta para la tabla).
        fetch('/api/okr-kpi/okr').then(r => (r.ok ? r.json() : [])).then(lista => Array.isArray(lista) && setOkrs(lista)).catch(() => undefined);
        fetch('/api/okr-kpi/fuentes').then(r => (r.ok ? r.json() : [])).then(lista => setFuentes(Array.isArray(lista) ? lista : [])).catch(() => setFuentes([]));
    }, [abierto, kpi, okrInicial, esSgiPorDefecto]);

    // Un indicador nuevo con objetivo toma su área si todavía no tiene una.
    useEffect(() => {
        if (!abierto || kpi || !d.okrId || d.areaId) return;
        const o = okrs.find(x => x.id === d.okrId);
        if (o?.area) setD(prev => ({ ...prev, areaId: o.area?.id ?? '', sectorId: o.sector?.id ?? '' }));
    }, [abierto, kpi, d.okrId, d.areaId, okrs]);

    const poner = <K extends keyof Datos>(campo: K, valor: Datos[K]) => {
        setD(prev => ({
            ...prev,
            [campo]: valor,
            ...(campo === 'areaId' && valor !== prev.areaId ? { sectorId: '' } : {}),
            ...(campo === 'datasetId' && valor !== prev.datasetId ? { campoValor: '' } : {}),
        }));
        setErrores(prev => ({ ...prev, [campo]: '' }));
    };

    const areasElegibles = useMemo(() => areas.filter(a => a.activa || a.id === kpi?.area?.id), [areas, kpi]);
    const area = areas.find(a => a.id === d.areaId);
    const sectoresElegibles = (area?.sectores ?? []).filter(s => s.activa || s.id === kpi?.sector?.id);
    const categoriasElegibles = categorias.filter(c => c.activa || c.id === kpi?.categoria?.id);
    const okrsElegibles = okrs.filter(o => o.estado === 'Activo' || o.id === kpi?.okr?.id);
    const fuente = fuentes?.find(f => f.id === d.datasetId) ?? null;
    const columna = fuente?.columnas.find(c => c.nombre === d.campoValor) ?? null;

    const cuerpo = () => ({
        nombre: d.nombre,
        descripcion: d.descripcion,
        okrId: d.okrId || null,
        areaId: d.areaId || null,
        sectorId: d.sectorId || null,
        categoriaId: d.categoriaId || null,
        responsableCargaId: d.responsableCargaId || null,
        esSgi: d.esSgi,
        sentido: d.sentido,
        tipoValor: d.tipoValor,
        unidadMedida: d.tipoValor === 'porcentaje' ? '%' : d.unidadMedida,
        valorObjetivo: d.valorObjetivo.trim() ? parsearNumero(d.valorObjetivo) ?? NaN : null,
        valorMinimoAceptable: d.sentido !== 'menor' && d.valorMinimoAceptable.trim() ? parsearNumero(d.valorMinimoAceptable) ?? NaN : null,
        valorMaximoEsperado: d.sentido !== 'mayor' && d.valorMaximoEsperado.trim() ? parsearNumero(d.valorMaximoEsperado) ?? NaN : null,
        frecuenciaMedicion: d.frecuenciaMedicion,
        tipoRegistro: d.tipoRegistro,
        datasetId: d.tipoRegistro === 'Dataset' ? d.datasetId || null : null,
        campoValor: d.tipoRegistro === 'Dataset' ? d.campoValor || null : null,
        funcionAgregacion: d.tipoRegistro === 'Dataset' && d.funcionAgregacion ? (d.funcionAgregacion as (typeof FUNCIONES_AGREGACION)[number]) : null,
        permiteCargaManual: d.tipoRegistro === 'Dataset' ? d.permiteCargaManual : false,
        formulaCalculo: d.formulaCalculo,
        fuenteDatos: d.fuenteDatos,
        ...(kpi ? { estado: d.estado } : {}),
    });

    // Vista previa del objetivo con lo cargado ("≥ 80 %", "entre 2 y 8 °C").
    const previa = (() => {
        const c = cuerpo();
        if (d.sentido === 'rango' ? c.valorMinimoAceptable === null || c.valorMaximoEsperado === null : c.valorObjetivo === null) return null;
        if ([c.valorObjetivo, c.valorMinimoAceptable, c.valorMaximoEsperado].some(v => typeof v === 'number' && Number.isNaN(v))) return null;
        return textoObjetivo(
            { sentido: d.sentido, valorObjetivo: c.valorObjetivo ?? 0, valorMinimoAceptable: c.valorMinimoAceptable, valorMaximoEsperado: c.valorMaximoEsperado },
            { tipoValor: d.tipoValor, unidadMedida: c.unidadMedida }
        );
    })();

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        const datos = cuerpo();
        const porCampo: Record<string, string> = {};
        (['valorObjetivo', 'valorMinimoAceptable', 'valorMaximoEsperado'] as const).forEach(c => {
            if (typeof datos[c] === 'number' && Number.isNaN(datos[c])) porCampo[c] = 'Escribí un número';
        });
        const v = kpiEsquema.safeParse(datos);
        if (!v.success) {
            v.error.issues.forEach(i => {
                const campo = String(i.path[0] ?? '');
                if (campo && !porCampo[campo]) porCampo[campo] = i.message;
            });
        }
        if (Object.keys(porCampo).length > 0) {
            setErrores(porCampo);
            return;
        }
        setGuardando(true);
        setErrorGeneral(null);
        try {
            const r = await fetch(kpi ? `/api/okr-kpi/kpi/${kpi.id}` : '/api/okr-kpi/kpi', {
                method: kpi ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(datos),
            });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                setErrorGeneral(json?.error || 'No se pudo guardar el indicador');
                return;
            }
            onGuardado(json);
        } catch {
            setErrorGeneral('No se pudo conectar con el servidor. Probá de nuevo.');
        } finally {
            setGuardando(false);
        }
    };

    const etiquetaObjetivo = d.sentido === 'rango' ? 'Valor ideal' : 'Objetivo';
    const sufijo = d.tipoValor === 'porcentaje' ? '%' : d.unidadMedida.trim();

    return (
        <Dialog
            open={abierto}
            onClose={onCerrar}
            dismissible={!guardando}
            size="xl"
            title={kpi ? `Editar ${kpi.codigoKpi}` : 'Nuevo indicador'}
            description={kpi ? kpi.nombre : 'Qué se mide, contra qué meta y quién lo carga.'}
            footer={
                <>
                    <Button variant="ghost" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="formulario-kpi" isLoading={guardando}>{kpi ? 'Guardar cambios' : 'Crear indicador'}</Button>
                </>
            }
        >
            <form id="formulario-kpi" onSubmit={guardar} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                <Seccion titulo="Indicador">
                    <div className="sm:col-span-2">
                        <Input
                            label="Nombre"
                            required
                            value={d.nombre}
                            onChange={e => poner('nombre', e.target.value)}
                            error={errores.nombre}
                            placeholder="Ej.: Reclamos de clientes por mes"
                            maxLength={200}
                            data-autofocus
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <Textarea label="Descripción" rows={2} value={d.descripcion} onChange={e => poner('descripcion', e.target.value)} error={errores.descripcion}
                            hint="Qué mide y cómo se obtiene el dato." />
                    </div>
                </Seccion>

                <Seccion titulo="Organización">
                    <Select label="Objetivo" value={d.okrId} onChange={e => poner('okrId', e.target.value)} error={errores.okrId}
                        hint="Opcional: el avance del objetivo se calcula con sus indicadores.">
                        <option value="">Sin objetivo (indicador del área)</option>
                        {okrsElegibles.map(o => <option key={o.id} value={o.id}>{o.codigoOkr} · {o.nombre}{o.estado !== 'Activo' ? ` (${o.estado.toLowerCase()})` : ''}</option>)}
                    </Select>
                    <div>
                        <Select label="Categoría" value={d.categoriaId} onChange={e => poner('categoriaId', e.target.value)} error={errores.categoriaId}>
                            <option value="">Sin categoría</option>
                            {categoriasElegibles.map(c => <option key={c.id} value={c.id}>{c.nombre}{c.activa ? '' : ' (desactivada)'}</option>)}
                        </Select>
                        {onGestionarCategorias && (
                            <button type="button" onClick={onGestionarCategorias} className="btn-icon-inline mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                                <Settings2 className="w-3.5 h-3.5" aria-hidden="true" /> Agregar o cambiar categorías
                            </button>
                        )}
                    </div>
                    <Select label="Área" value={d.areaId} onChange={e => poner('areaId', e.target.value)} error={errores.areaId}>
                        <option value="">Sin área</option>
                        {areasElegibles.map(a => <option key={a.id} value={a.id}>{a.nombre}{a.activa ? '' : ' (desactivada)'}</option>)}
                    </Select>
                    <Select label="Sector" value={d.sectorId} onChange={e => poner('sectorId', e.target.value)} error={errores.sectorId}
                        disabled={!d.areaId || sectoresElegibles.length === 0}
                        hint={d.areaId && sectoresElegibles.length === 0 ? 'El área no tiene sectores.' : !d.areaId ? 'Elegí primero el área.' : undefined}>
                        <option value="">Toda el área</option>
                        {sectoresElegibles.map(s => <option key={s.id} value={s.id}>{s.nombre}{s.activa ? '' : ' (desactivado)'}</option>)}
                    </Select>
                    <PersonaSelect
                        label="Responsable de carga"
                        personas={personas}
                        value={d.responsableCargaId}
                        onChange={(id: string) => poner('responsableCargaId', id)}
                        placeholder="Sin asignar"
                    />
                    <div className="self-end pb-1.5">
                        <Switch checked={d.esSgi} onChange={v => poner('esSgi', v)} label="Objetivo de calidad (SGI)" hint="Se lista también en Objetivos de calidad (ISO 9001, 6.2)." />
                    </div>
                </Seccion>

                <Seccion titulo="Meta">
                    <div className="sm:col-span-2">
                        <span className="field-label">Cómo se evalúa<span className="text-danger-600 ml-0.5" aria-hidden="true">*</span></span>
                        <div role="radiogroup" aria-label="Cómo se evalúa" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {SENTIDOS.map(s => (
                                <label
                                    key={s}
                                    className={cn('flex cursor-pointer flex-col rounded-lg border px-3 py-2 text-sm transition-colors', d.sentido === s ? 'border-primary bg-brand-50 dark:bg-brand-950/40' : 'border-border hover:bg-surface-sunken')}
                                >
                                    <span className="flex items-center gap-2 font-medium text-foreground">
                                        <input type="radio" name="sentido-kpi" value={s} checked={d.sentido === s} onChange={() => poner('sentido', s)} className="accent-[rgb(var(--primary))]" />
                                        {ETIQUETA_SENTIDO[s]}
                                    </span>
                                    <span className="text-xs text-muted-foreground mt-0.5">{AYUDA_SENTIDO[s]}</span>
                                </label>
                            ))}
                        </div>
                    </div>
                    <Select label="Tipo de valor" required value={d.tipoValor} onChange={e => poner('tipoValor', e.target.value as TipoValor)} error={errores.tipoValor}>
                        {TIPOS_VALOR.map(t => <option key={t} value={t}>{ETIQUETA_TIPO_VALOR[t]}</option>)}
                    </Select>
                    {d.tipoValor === 'porcentaje' ? (
                        <Input label="Unidad" value="%" disabled hint="Un porcentaje va de 0 a 100. Para valores mayores, usá Número con unidad %." />
                    ) : (
                        <Input label="Unidad" value={d.unidadMedida} onChange={e => poner('unidadMedida', e.target.value)} error={errores.unidadMedida}
                            placeholder={d.tipoValor === 'moneda' ? '$' : d.tipoValor === 'horas' ? 'h' : 'Ej.: reclamos, kg, días'} maxLength={40} />
                    )}
                    {d.sentido === 'rango' ? (
                        <>
                            <Input label={`Mínimo${sufijo ? ` (${sufijo})` : ''}`} required inputMode="decimal" value={d.valorMinimoAceptable} onChange={e => poner('valorMinimoAceptable', e.target.value)} error={errores.valorMinimoAceptable} />
                            <Input label={`Máximo${sufijo ? ` (${sufijo})` : ''}`} required inputMode="decimal" value={d.valorMaximoEsperado} onChange={e => poner('valorMaximoEsperado', e.target.value)} error={errores.valorMaximoEsperado} />
                            <Input label={`${etiquetaObjetivo}${sufijo ? ` (${sufijo})` : ''}`} inputMode="decimal" value={d.valorObjetivo} onChange={e => poner('valorObjetivo', e.target.value)} error={errores.valorObjetivo}
                                hint="Opcional. Vacío: el centro del rango." />
                        </>
                    ) : (
                        <>
                            <Input label={`${etiquetaObjetivo}${sufijo ? ` (${sufijo})` : ''}`} required inputMode="decimal" value={d.valorObjetivo} onChange={e => poner('valorObjetivo', e.target.value)} error={errores.valorObjetivo} />
                            {d.sentido === 'mayor' ? (
                                <Input label={`Umbral de riesgo${sufijo ? ` (${sufijo})` : ''}`} inputMode="decimal" value={d.valorMinimoAceptable} onChange={e => poner('valorMinimoAceptable', e.target.value)} error={errores.valorMinimoAceptable}
                                    hint="Desde acá hasta el objetivo está en riesgo; por debajo, no cumple. Vacío: 10 % menos que el objetivo." />
                            ) : (
                                <Input label={`Umbral de riesgo${sufijo ? ` (${sufijo})` : ''}`} inputMode="decimal" value={d.valorMaximoEsperado} onChange={e => poner('valorMaximoEsperado', e.target.value)} error={errores.valorMaximoEsperado}
                                    hint="Desde el objetivo hasta acá está en riesgo; por encima, no cumple. Vacío: 10 % más que el objetivo." />
                            )}
                        </>
                    )}
                    <p className="sm:col-span-2 text-sm text-muted-foreground" aria-live="polite">
                        {previa ? <>Cumple con <span className="font-medium text-foreground tabular-nums">{previa}</span>.</> : 'Completá la meta para ver cómo se evalúa.'}
                    </p>
                </Seccion>

                <Seccion titulo="Carga">
                    <Select label="Frecuencia" required value={d.frecuenciaMedicion} onChange={e => poner('frecuenciaMedicion', e.target.value as Frecuencia)} error={errores.frecuenciaMedicion}
                        hint="Cada cuánto se registra un valor (un período)." >
                        {FRECUENCIAS.map(f => <option key={f} value={f}>{f}</option>)}
                    </Select>
                    <div>
                        <span className="field-label">Cómo se carga</span>
                        <div role="radiogroup" aria-label="Cómo se carga" className="grid grid-cols-2 gap-2">
                            {([['Manual', 'A mano', <PencilLine key="m" className="h-4 w-4" aria-hidden="true" />], ['Dataset', 'Desde un dataset', <Database key="d" className="h-4 w-4" aria-hidden="true" />]] as const).map(([valor, etiqueta, icono]) => (
                                <label key={valor} className={cn('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm', d.tipoRegistro === valor ? 'border-primary bg-brand-50 dark:bg-brand-950/40' : 'border-border hover:bg-surface-sunken')}>
                                    <input type="radio" name="tipo-registro" value={valor} checked={d.tipoRegistro === valor} onChange={() => poner('tipoRegistro', valor)} className="accent-[rgb(var(--primary))]" />
                                    {icono} {etiqueta}
                                </label>
                            ))}
                        </div>
                    </div>
                    {d.tipoRegistro === 'Dataset' && (
                        <>
                            <Select label="Dataset" required value={d.datasetId} onChange={e => poner('datasetId', e.target.value)} error={errores.datasetId}
                                hint={fuentes === null ? 'Cargando datasets…' : fuentes.length === 0 ? 'No hay datasets disponibles.' : undefined}>
                                <option value="">Elegí un dataset</option>
                                {(fuentes ?? []).map(f => <option key={f.id} value={f.id}>{f.codigoDataset} · {f.nombre}{!f.habilitado ? ' (deshabilitado)' : ''}</option>)}
                            </Select>
                            <Select label="Función" value={d.funcionAgregacion} onChange={e => poner('funcionAgregacion', e.target.value)} error={errores.funcionAgregacion}
                                hint="Cómo se llevan las filas del resultado a un valor.">
                                <option value="">Primer valor</option>
                                {FUNCIONES_AGREGACION.filter(f => f !== 'LAST').map(f => <option key={f} value={f}>{ETIQUETA_AGREGACION[f]}</option>)}
                            </Select>
                            {fuente && fuente.columnas.length > 0 ? (
                                <Select label="Campo" required={d.funcionAgregacion !== 'COUNT'} value={d.campoValor} onChange={e => poner('campoValor', e.target.value)} error={errores.campoValor}
                                    hint={columna && columna.tipo !== 'number' && d.funcionAgregacion !== 'COUNT' ? 'El campo no es numérico: solo sirve con «Cantidad de filas».' : 'Columnas de la última ejecución del dataset.'}>
                                    <option value="">{d.funcionAgregacion === 'COUNT' ? 'Todas las filas' : 'Elegí un campo'}</option>
                                    {fuente.columnas.map(c => <option key={c.nombre} value={c.nombre}>{c.nombre} ({c.tipo === 'number' ? 'número' : c.tipo === 'date' ? 'fecha' : c.tipo === 'boolean' ? 'sí/no' : 'texto'})</option>)}
                                    {d.campoValor && !fuente.columnas.some(c => c.nombre === d.campoValor) && <option value={d.campoValor}>{d.campoValor} (no está en la última ejecución)</option>}
                                </Select>
                            ) : (
                                <Input label="Campo" required={d.funcionAgregacion !== 'COUNT'} value={d.campoValor} onChange={e => poner('campoValor', e.target.value)} error={errores.campoValor} maxLength={120}
                                    hint={d.datasetId ? 'El dataset todavía no se ejecutó: escribí el nombre de la columna.' : 'Elegí primero el dataset.'} disabled={!d.datasetId} />
                            )}
                            <div className="self-end pb-1.5">
                                <Switch checked={d.permiteCargaManual} onChange={v => poner('permiteCargaManual', v)} label="Permitir carga manual"
                                    hint="Para cargar un valor a mano cuando el dataset no está disponible (pide una observación)." />
                            </div>
                        </>
                    )}
                </Seccion>

                <Seccion titulo="Referencia">
                    <Input label="Fórmula" value={d.formulaCalculo} onChange={e => poner('formulaCalculo', e.target.value)} error={errores.formulaCalculo}
                        placeholder="Ej.: reclamos recibidos / entregas × 100" maxLength={2000} />
                    <Input label="Fuente del dato" value={d.fuenteDatos} onChange={e => poner('fuenteDatos', e.target.value)} error={errores.fuenteDatos}
                        placeholder="Ej.: planilla de reclamos de Atención al cliente" maxLength={500} />
                    {kpi && (
                        <Select label="Estado" value={d.estado} onChange={e => poner('estado', e.target.value as Datos['estado'])}
                            hint={d.estado === 'Inactivo' ? 'Un indicador inactivo no pide registros ni cuenta en el avance.' : undefined}>
                            <option value="Activo">Activo</option>
                            <option value="Inactivo">Inactivo</option>
                        </Select>
                    )}
                </Seccion>

                {errorGeneral && <p className="sm:col-span-2 field-error" role="alert">{errorGeneral}</p>}
            </form>
        </Dialog>
    );
}
