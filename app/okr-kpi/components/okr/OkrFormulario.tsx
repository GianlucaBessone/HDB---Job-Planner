'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { Button, Dialog, Input, PersonaSelect, Select, Textarea, type PersonaOpcion } from '@/components/ui';
import { ESTADOS_OKR, ETIQUETA_TIPO_OKR, FRECUENCIAS_REVISION, TIPOS_OKR, type TipoOkr } from '@/lib/okr/objetivos';
import { okrEsquema } from '@/lib/okr/esquemas';
import type { AreaFila, OkrFila } from '@/lib/okr/tipos';

interface Datos {
    nombre: string;
    tipo: TipoOkr | '';
    areaId: string;
    sectorId: string;
    responsableId: string;
    fechaInicio: string;
    fechaFin: string;
    frecuenciaRevision: string;
    estado: string;
    metaGlobal: string;
    descripcion: string;
    observaciones: string;
}

const VACIO: Datos = {
    nombre: '', tipo: '', areaId: '', sectorId: '', responsableId: '', fechaInicio: '', fechaFin: '',
    frecuenciaRevision: '', estado: 'Activo', metaGlobal: '', descripcion: '', observaciones: '',
};

const AYUDA_TIPO: Record<TipoOkr, string> = {
    estrategico: 'Objetivo de la dirección para toda la empresa.',
    area: 'Objetivo de un área o un sector.',
    calidad: 'Objetivo del sistema de gestión de calidad (ISO 9001, 6.2).',
};

/** Alta y edición de un objetivo. Valida igual que la API antes de enviar. */
export default function OkrFormulario({
    abierto,
    okr,
    areas,
    personas,
    onCerrar,
    onGuardado,
    onGestionarAreas,
}: {
    abierto: boolean;
    okr: OkrFila | null;
    areas: AreaFila[];
    personas: PersonaOpcion[];
    onCerrar: () => void;
    onGuardado: (okr: { id: string; codigoOkr: string }) => void;
    onGestionarAreas?: () => void;
}) {
    const [d, setD] = useState<Datos>(VACIO);
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        if (!abierto) return;
        setErrores({});
        setErrorGeneral(null);
        setD(okr ? {
            nombre: okr.nombre,
            tipo: okr.tipo,
            areaId: okr.area?.id ?? '',
            sectorId: okr.sector?.id ?? '',
            responsableId: okr.responsable?.id ?? '',
            fechaInicio: okr.fechaInicio ?? '',
            fechaFin: okr.fechaFin ?? '',
            frecuenciaRevision: okr.frecuenciaRevision ?? '',
            estado: okr.estado,
            metaGlobal: okr.metaGlobal ?? '',
            descripcion: okr.descripcion ?? '',
            observaciones: okr.observaciones ?? '',
        } : VACIO);
    }, [abierto, okr]);

    const poner = <K extends keyof Datos>(campo: K, valor: Datos[K]) => {
        setD(prev => ({ ...prev, [campo]: valor, ...(campo === 'areaId' && valor !== prev.areaId ? { sectorId: '' } : {}) }));
        setErrores(prev => ({ ...prev, [campo]: '' }));
    };

    // Áreas activas, más la que el objetivo ya tiene aunque esté desactivada.
    const areasElegibles = useMemo(() => areas.filter(a => a.activa || a.id === okr?.area?.id), [areas, okr]);
    const area = areas.find(a => a.id === d.areaId);
    const sectoresElegibles = (area?.sectores ?? []).filter(s => s.activa || s.id === okr?.sector?.id);

    const guardar = async (e: React.FormEvent) => {
        e.preventDefault();
        const cuerpo = {
            nombre: d.nombre,
            tipo: d.tipo || undefined,
            areaId: d.areaId || null,
            sectorId: d.sectorId || null,
            responsableId: d.responsableId || null,
            fechaInicio: d.fechaInicio || null,
            fechaFin: d.fechaFin || null,
            frecuenciaRevision: (d.frecuenciaRevision || null) as (typeof FRECUENCIAS_REVISION)[number] | null,
            estado: d.estado as (typeof ESTADOS_OKR)[number],
            metaGlobal: d.metaGlobal,
            descripcion: d.descripcion,
            observaciones: d.observaciones,
        };
        const v = okrEsquema.safeParse(cuerpo);
        if (!v.success) {
            const porCampo: Record<string, string> = {};
            v.error.issues.forEach(i => {
                const campo = String(i.path[0] ?? '');
                if (campo && !porCampo[campo]) porCampo[campo] = i.message;
            });
            setErrores(porCampo);
            return;
        }
        setGuardando(true);
        setErrorGeneral(null);
        try {
            const r = await fetch(okr ? `/api/okr-kpi/okr/${okr.id}` : '/api/okr-kpi/okr', {
                method: okr ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cuerpo),
            });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                setErrorGeneral(json?.error || 'No se pudo guardar el objetivo');
                return;
            }
            onGuardado(json);
        } catch {
            setErrorGeneral('No se pudo conectar con el servidor. Probá de nuevo.');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog
            open={abierto}
            onClose={onCerrar}
            dismissible={!guardando}
            size="lg"
            title={okr ? `Editar ${okr.codigoOkr}` : 'Nuevo objetivo'}
            description={okr ? okr.nombre : 'El avance se calcula con los indicadores que le asignes después, desde Indicadores.'}
            footer={
                <>
                    <Button variant="ghost" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button type="submit" form="formulario-okr" isLoading={guardando}>{okr ? 'Guardar cambios' : 'Crear objetivo'}</Button>
                </>
            }
        >
            <form id="formulario-okr" onSubmit={guardar} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                <div className="sm:col-span-2">
                <Input
                    label="Nombre"
                    required
                    value={d.nombre}
                    onChange={e => poner('nombre', e.target.value)}
                    error={errores.nombre}
                    placeholder="Ej.: Reducir los reclamos de clientes"
                    maxLength={200}
                    data-autofocus
                />
                </div>
                <div className="sm:col-span-2">
                    <span className="field-label">Tipo<span className="text-danger-600 ml-0.5" aria-hidden="true">*</span></span>
                    <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {TIPOS_OKR.map(t => (
                            <label
                                key={t}
                                className={`flex cursor-pointer flex-col rounded-lg border px-3 py-2 text-sm transition-colors ${d.tipo === t ? 'border-primary bg-brand-50 dark:bg-brand-950/40' : 'border-border hover:bg-surface-sunken'}`}
                            >
                                <span className="flex items-center gap-2 font-medium text-foreground">
                                    <input type="radio" name="tipo-okr" value={t} checked={d.tipo === t} onChange={() => poner('tipo', t)} className="accent-[rgb(var(--primary))]" />
                                    {ETIQUETA_TIPO_OKR[t]}
                                </span>
                                <span className="text-xs text-muted-foreground mt-0.5">{AYUDA_TIPO[t]}</span>
                            </label>
                        ))}
                    </div>
                    {errores.tipo && <p className="field-error" role="alert">{errores.tipo}</p>}
                </div>
                <Select label="Área" value={d.areaId} onChange={e => poner('areaId', e.target.value)} error={errores.areaId}
                    hint={areas.length === 0 ? 'Todavía no hay áreas cargadas.' : undefined}>
                    <option value="">Sin área</option>
                    {areasElegibles.map(a => <option key={a.id} value={a.id}>{a.nombre}{a.activa ? '' : ' (desactivada)'}</option>)}
                </Select>
                <Select label="Sector" value={d.sectorId} onChange={e => poner('sectorId', e.target.value)} error={errores.sectorId}
                    disabled={!d.areaId || sectoresElegibles.length === 0}
                    hint={d.areaId && sectoresElegibles.length === 0 ? 'El área no tiene sectores.' : !d.areaId ? 'Elegí primero el área.' : undefined}>
                    <option value="">Toda el área</option>
                    {sectoresElegibles.map(s => <option key={s.id} value={s.id}>{s.nombre}{s.activa ? '' : ' (desactivado)'}</option>)}
                </Select>
                {onGestionarAreas && (
                    <div className="sm:col-span-2 -mt-1">
                        <button type="button" onClick={onGestionarAreas} className="btn-icon-inline inline-flex items-center gap-1 text-xs text-primary hover:underline">
                            <Settings2 className="w-3.5 h-3.5" aria-hidden="true" /> Agregar o cambiar áreas y sectores
                        </button>
                    </div>
                )}
                <PersonaSelect
                    label="Responsable"
                    personas={personas}
                    value={d.responsableId}
                    onChange={(id: string) => poner('responsableId', id)}
                    placeholder="Sin responsable"
                />
                <Select label="Revisión" value={d.frecuenciaRevision} onChange={e => poner('frecuenciaRevision', e.target.value)} hint="Cada cuánto se revisa el objetivo.">
                    <option value="">Sin definir</option>
                    {FRECUENCIAS_REVISION.map(f => <option key={f} value={f}>{f}</option>)}
                </Select>
                <Input label="Inicio" type="date" value={d.fechaInicio} onChange={e => poner('fechaInicio', e.target.value)} error={errores.fechaInicio} />
                <Input label="Fin" type="date" value={d.fechaFin} min={d.fechaInicio || undefined} onChange={e => poner('fechaFin', e.target.value)} error={errores.fechaFin} />
                <div className="sm:col-span-2">
                <Input
                    label="Meta"
                    value={d.metaGlobal}
                    onChange={e => poner('metaGlobal', e.target.value)}
                    error={errores.metaGlobal}
                    placeholder="Ej.: Menos de 5 reclamos por mes al cierre del año"
                    maxLength={2000}
                />
                </div>
                <div className="sm:col-span-2">
                    <Textarea label="Descripción" rows={2} value={d.descripcion} onChange={e => poner('descripcion', e.target.value)} error={errores.descripcion} />
                </div>
                {okr && (
                    <>
                        <Select label="Estado" value={d.estado} onChange={e => poner('estado', e.target.value)}
                            hint={d.estado !== 'Activo' ? 'Un objetivo cerrado o cancelado no pide atención ni registros.' : undefined}>
                            {ESTADOS_OKR.map(s => <option key={s} value={s}>{s}</option>)}
                        </Select>
                        <Textarea label="Observaciones" rows={2} value={d.observaciones} onChange={e => poner('observaciones', e.target.value)} error={errores.observaciones} />
                    </>
                )}
                {errorGeneral && <p className="sm:col-span-2 field-error" role="alert">{errorGeneral}</p>}
            </form>
        </Dialog>
    );
}
