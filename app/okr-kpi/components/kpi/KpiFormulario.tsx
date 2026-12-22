'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Database, PencilLine, Settings2 } from 'lucide-react';
import { Button, Dialog, Input, PersonaSelect, Select, Switch, Textarea, type PersonaOpcion } from '@/components/ui';
import { cn } from '@/lib/cn';
import { kpiEsquema } from '@/lib/okr/esquemas';
import { agregacionAGuardar, agregacionDe, periodoCalculoValido, type Agregacion, type PeriodoCalculo } from '@/lib/okr/automaticos';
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
import { hoyEn, vigenciaPredeterminada } from '@/lib/okr/calidad';
import { ZONA_HORARIA_PREDETERMINADA } from '@/lib/datos/zonaHoraria';
import type { AreaFila, CategoriaFila, KpiFila, OkrFila } from '@/lib/okr/tipos';
import SelectorFuenteDatos, { type ValorFuente } from './SelectorFuenteDatos';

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
    agregacion: Agregacion;
    periodoCalculo: PeriodoCalculo;
    permiteCargaManual: boolean;
    formulaCalculo: string;
    fuenteDatos: string;
    estado: 'Activo' | 'Inactivo';
    // Objetivo de calidad (ISO 9001 §6.2.2)
    responsableId: string;
    vigenciaDesde: string;
    vigenciaHasta: string;
    accionesPrevistas: string;
    recursos: string;
}

/** Un objetivo de calidad nuevo rige, si no se dice otra cosa, el año en curso. */
const vigenciaNueva = () => vigenciaPredeterminada(hoyEn(ZONA_HORARIA_PREDETERMINADA));

const vacio = (esSgi: boolean, okrId = ''): Datos => ({
    nombre: '', descripcion: '', okrId, areaId: '', sectorId: '', categoriaId: '', responsableCargaId: '', esSgi,
    sentido: 'mayor', tipoValor: 'numero', unidadMedida: '', valorObjetivo: '', valorMinimoAceptable: '', valorMaximoEsperado: '',
    frecuenciaMedicion: 'Mensual', tipoRegistro: 'Manual', datasetId: '', campoValor: '', agregacion: 'PRIMERO', periodoCalculo: 'anterior', permiteCargaManual: false,
    formulaCalculo: '', fuenteDatos: '', estado: 'Activo',
    responsableId: '', vigenciaDesde: esSgi ? vigenciaNueva().desde : '', vigenciaHasta: esSgi ? vigenciaNueva().hasta : '', accionesPrevistas: '', recursos: '',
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

/**
 * Alta y edición de un indicador: identificación, organización, meta según el sentido y cómo se mide. Un objetivo
 * de calidad (SGI) suma lo que pide ISO 9001 §6.2.2: responsable, vigencia, qué se va a hacer y con qué recursos.
 */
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
            agregacion: agregacionDe(kpi.funcionAgregacion) ?? 'PRIMERO',
            periodoCalculo: periodoCalculoValido(kpi.periodoCalculo),
            permiteCargaManual: kpi.permiteCargaManual,
            formulaCalculo: kpi.formulaCalculo ?? '',
            fuenteDatos: kpi.fuenteDatos ?? '',
            estado: kpi.estado === 'Inactivo' ? 'Inactivo' : 'Activo',
            responsableId: kpi.responsable?.id ?? '',
            vigenciaDesde: kpi.vigencia.desde ?? '',
            vigenciaHasta: kpi.vigencia.hasta ?? '',
            accionesPrevistas: kpi.accionesPrevistas ?? '',
            recursos: kpi.recursos ?? '',
        } : vacio(!!esSgiPorDefecto, okrInicial ?? ''));
        // Objetivos para elegir (se piden al abrir: no hacen falta para la tabla). Los datasets los pide el selector de origen.
        fetch('/api/okr-kpi/okr').then(r => (r.ok ? r.json() : [])).then(lista => Array.isArray(lista) && setOkrs(lista)).catch(() => undefined);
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
            // Al marcarlo como objetivo de calidad se propone el año en curso como vigencia.
            ...(campo === 'esSgi' && valor === true && !prev.vigenciaDesde && !prev.vigenciaHasta ? { vigenciaDesde: vigenciaNueva().desde, vigenciaHasta: vigenciaNueva().hasta } : {}),
        }));
        setErrores(prev => ({ ...prev, [campo]: '' }));
    };

    const areasElegibles = useMemo(() => areas.filter(a => a.activa || a.id === kpi?.area?.id), [areas, kpi]);
    const area = areas.find(a => a.id === d.areaId);
    const sectoresElegibles = (area?.sectores ?? []).filter(s => s.activa || s.id === kpi?.sector?.id);
    const categoriasElegibles = categorias.filter(c => c.activa || c.id === kpi?.categoria?.id);
    const okrsElegibles = okrs.filter(o => o.estado === 'Activo' || o.id === kpi?.okr?.id);
    const cambiarFuente = (cambio: Partial<ValorFuente>) => {
        setD(prev => ({ ...prev, ...cambio }));
        setErrores(prev => ({ ...prev, ...Object.fromEntries(Object.keys(cambio).map(c => [c === 'agregacion' ? 'funcionAgregacion' : c, ''])) }));
    };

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
        funcionAgregacion: d.tipoRegistro === 'Dataset' ? agregacionAGuardar(d.agregacion) : null,
        ...(d.tipoRegistro === 'Dataset' ? { periodoCalculo: d.periodoCalculo } : {}),
        permiteCargaManual: d.tipoRegistro === 'Dataset' ? d.permiteCargaManual : false,
        formulaCalculo: d.formulaCalculo,
        fuenteDatos: d.fuenteDatos,
        ...(kpi ? { estado: d.estado } : {}),
        // Solo para un objetivo de calidad. Si se desmarca, lo guardado se conserva (por si se vuelve a marcar).
        ...(d.esSgi ? {
            responsableId: d.responsableId || null,
            vigenciaDesde: d.vigenciaDesde || null,
            vigenciaHasta: d.vigenciaHasta || null,
            accionesPrevistas: d.accionesPrevistas,
            recursos: d.recursos,
        } : {}),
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
            title={kpi ? `Editar ${kpi.codigoKpi}` : d.esSgi ? 'Nuevo objetivo de calidad' : 'Nuevo indicador'}
            description={kpi ? kpi.nombre : d.esSgi ? 'Qué se quiere lograr, cómo se mide, quién responde y cómo se planifica (ISO 9001, 6.2).' : 'Qué se mide, contra qué meta y quién lo carga.'}
            footer={
                <>
                    <Button variant="ghost" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="formulario-kpi" isLoading={guardando}>{kpi ? 'Guardar cambios' : d.esSgi ? 'Crear objetivo de calidad' : 'Crear indicador'}</Button>
                </>
            }
        >
            <form id="formulario-kpi" onSubmit={guardar} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                <Seccion titulo={d.esSgi ? 'Objetivo de calidad' : 'Indicador'}>
                    <div className="sm:col-span-2">
                        <Input
                            label="Nombre"
                            required
                            value={d.nombre}
                            onChange={e => poner('nombre', e.target.value)}
                            error={errores.nombre}
                            placeholder={d.esSgi ? 'Ej.: Reducir los reclamos por entregas fuera de término' : 'Ej.: Reclamos de clientes por mes'}
                            maxLength={200}
                            data-autofocus
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <Textarea label="Descripción" rows={2} value={d.descripcion} onChange={e => poner('descripcion', e.target.value)} error={errores.descripcion}
                            hint={d.esSgi ? 'Qué se quiere lograr y por qué (coherente con la política de calidad).' : 'Qué mide y cómo se obtiene el dato.'} />
                    </div>
                    <div className="sm:col-span-2">
                        <Switch checked={d.esSgi} onChange={v => poner('esSgi', v)} label="Objetivo de calidad (SGI)"
                            hint="Se lista en Objetivos de calidad y pide lo que planifica ISO 9001 (6.2.2): responsable, vigencia, acciones y recursos." />
                    </div>
                </Seccion>

                <Seccion titulo="Organización">
                    <Select label={d.esSgi ? 'Objetivo estratégico' : 'Objetivo'} value={d.okrId} onChange={e => poner('okrId', e.target.value)} error={errores.okrId}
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
                    {d.esSgi && (
                        <PersonaSelect
                            label="Responsable del objetivo"
                            required
                            personas={personas}
                            value={d.responsableId}
                            onChange={(id: string) => poner('responsableId', id)}
                            placeholder="Elegí quién responde"
                            error={errores.responsableId}
                            hint="Quién responde por el resultado. Puede no ser quien carga los valores."
                        />
                    )}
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
                    {d.esSgi && (
                        <>
                            <Input label="Vigencia desde" type="date" required value={d.vigenciaDesde} onChange={e => poner('vigenciaDesde', e.target.value)} error={errores.vigenciaDesde} />
                            <Input label="Vigencia hasta" type="date" required value={d.vigenciaHasta} min={d.vigenciaDesde || undefined} onChange={e => poner('vigenciaHasta', e.target.value)} error={errores.vigenciaHasta}
                                hint="Cuándo se evalúa si se logró. Avisa 30 días antes." />
                        </>
                    )}
                </Seccion>

                <Seccion titulo="Medición">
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
                    <PersonaSelect
                        label="Responsable de carga"
                        personas={personas}
                        value={d.responsableCargaId}
                        onChange={(id: string) => poner('responsableCargaId', id)}
                        placeholder="Sin asignar"
                        hint={d.tipoRegistro === 'Dataset' ? 'Recibe el aviso si el valor no se puede actualizar.' : 'Registra los valores y recibe el aviso cuando falta uno.'}
                    />
                    {d.tipoRegistro === 'Dataset' && (
                        <>
                            <SelectorFuenteDatos
                                valor={{ datasetId: d.datasetId, campoValor: d.campoValor, agregacion: d.agregacion, periodoCalculo: d.periodoCalculo }}
                                onChange={cambiarFuente}
                                errores={errores}
                                frecuencia={d.frecuenciaMedicion}
                                tipoValor={d.tipoValor}
                                unidadMedida={d.tipoValor === 'porcentaje' ? '%' : d.unidadMedida}
                                junto={
                                    <div className="self-start pt-6">
                                        <Switch checked={d.permiteCargaManual} onChange={v => poner('permiteCargaManual', v)} label="Permitir carga manual"
                                            hint="Para cargar un valor a mano cuando el dataset no está disponible (pide una observación). Sin esto, no acepta valores a mano." />
                                    </div>
                                }
                            />
                        </>
                    )}
                </Seccion>

                {d.esSgi && (
                    <Seccion titulo="Planificación (ISO 9001, 6.2.2)">
                        <div className="sm:col-span-2">
                            <Textarea label="Qué se va a hacer" rows={3} value={d.accionesPrevistas} onChange={e => poner('accionesPrevistas', e.target.value)} error={errores.accionesPrevistas}
                                placeholder="Ej.: Revisar con Logística el armado de la hoja de ruta; capacitar a los choferes en el registro de entregas."
                                hint="Las acciones previstas para lograr el objetivo. Los desvíos se tratan con planes de acción." maxLength={5000} />
                        </div>
                        <div className="sm:col-span-2">
                            <Textarea label="Recursos" rows={2} value={d.recursos} onChange={e => poner('recursos', e.target.value)} error={errores.recursos}
                                placeholder="Ej.: 4 horas mensuales del supervisor de Logística; tablero de seguimiento."
                                hint="Personas, tiempo, presupuesto o herramientas." maxLength={2000} />
                        </div>
                        {kpi && (
                            <p className="sm:col-span-2 text-sm text-muted-foreground">
                                {kpi.planesAbiertos === 0 ? 'Sin planes de acción abiertos.' : `${kpi.planesAbiertos} ${kpi.planesAbiertos === 1 ? 'plan de acción abierto' : 'planes de acción abiertos'}${kpi.planesVencidos > 0 ? ` (${kpi.planesVencidos} vencido${kpi.planesVencidos === 1 ? '' : 's'})` : ''}.`}
                            </p>
                        )}
                    </Seccion>
                )}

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
