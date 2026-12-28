'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, MoneyInput, Select, Switch } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';
import { vigenteEn } from '@/lib/manoObra/costo';
import { RUBROS_COSTO, RUBRO_LABEL, UNIDADES_COSTO, UNIDAD_LABEL, admiteEnCurso, periodos, valorizarCarga, type RubroCosto, type UnidadCosto } from '@/lib/costos/calculo';
import type { CargaProyecto, ViajeProyecto } from '@/components/costos/tipos';
import type { DatosRecursos, Recurso } from '@/components/costos/RecursosCosto';

const numero = (s: string) => Number(s.replace(',', '.'));
const RUBRO_OPCION: Record<RubroCosto, string> = { vehiculo: 'Vehículo', equipo: 'Equipo o alquiler', subcontrato: 'Subcontrato', viatico: 'Viático', otro: 'Otro costo' };

/** Carga o edita un costo del proyecto. El costo unitario se propone según la fecha y queda fijo al guardar. */
export default function CargaDialog({ projectId, carga, viajes, hoy, onClose, onGuardado }: {
    projectId: string;
    carga: CargaProyecto | null;
    viajes: ViajeProyecto[];
    hoy: string;
    onClose: () => void;
    onGuardado: () => void;
}) {
    const [recursos, setRecursos] = useState<Recurso[]>([]);
    const [f, setF] = useState({
        rubro: (carga?.rubro ?? 'vehiculo') as RubroCosto,
        recursoId: carga?.recursoId ?? '',
        descripcion: carga?.descripcion ?? '',
        fecha: carga?.fecha ?? hoy,
        fechaHasta: carga?.fechaHasta ?? '',
        enCurso: carga?.enCurso ?? false,
        cantidad: carga ? String(carga.cantidad) : '',
        unidad: (carga?.unidad ?? 'km') as UnidadCosto,
        costoUnitario: carga ? String(carga.costoUnitario) : '',
        comprobante: carga?.comprobante ?? '',
        observaciones: carga?.observaciones ?? '',
    });
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const cambiar = (c: Partial<typeof f>) => setF((v) => ({ ...v, ...c }));

    useEffect(() => {
        api<DatosRecursos>('/api/costos/recursos').then((d) => setRecursos(d.recursos)).catch(() => setRecursos([]));
    }, []);

    const usaRecurso = f.rubro === 'vehiculo' || f.rubro === 'equipo';
    const opciones = recursos.filter((r) => r.clase === f.rubro && (r.activo || r.id === f.recursoId));
    const recurso = recursos.find((r) => r.id === f.recursoId);
    const calendario = admiteEnCurso(f.unidad);
    const costoEn = (r: Recurso | undefined, fecha: string) => {
        const costo = r && vigenteEn(r.historial, fecha)?.costo;
        return costo ? String(costo) : '';
    };
    const cantidadPorFechas = (unidad: string, desde: string, hasta: string) => (admiteEnCurso(unidad) && desde && hasta && hasta >= desde ? String(periodos(unidad, desde, hasta)) : null);

    const elegirRubro = (rubro: RubroCosto) => cambiar({ rubro, recursoId: '', descripcion: '', costoUnitario: '', cantidad: '', enCurso: false, unidad: rubro === 'vehiculo' ? 'km' : rubro === 'equipo' ? 'dia' : 'total' });
    const elegirRecurso = (id: string) => {
        const r = recursos.find((x) => x.id === id);
        if (!r) return cambiar({ recursoId: '' });
        cambiar({ recursoId: id, descripcion: r.nombre, unidad: r.unidad, costoUnitario: costoEn(r, f.fecha), enCurso: f.enCurso && admiteEnCurso(r.unidad), cantidad: cantidadPorFechas(r.unidad, f.fecha, f.fechaHasta) ?? '' });
    };
    const cambiarFechas = (fecha: string, fechaHasta: string) => {
        const nuevo = recurso && fecha !== f.fecha ? costoEn(recurso, fecha) : '';
        cambiar({ fecha, fechaHasta, ...(nuevo ? { costoUnitario: nuevo } : {}), cantidad: cantidadPorFechas(f.unidad, fecha, fechaHasta) ?? f.cantidad });
    };

    const cantidad = f.unidad === 'total' ? 1 : f.enCurso ? 0 : numero(f.cantidad || '0');
    const v = valorizarCarga({ fecha: f.fecha, enCurso: f.enCurso, unidad: f.unidad, cantidad, costoUnitario: Number(f.costoUnitario) || 0 }, hoy);

    const guardar = async () => {
        if (f.descripcion.trim().length < 2) return setError('Escribí una descripción');
        if (!f.enCurso && !(cantidad > 0)) return setError('Escribí la cantidad');
        if (!(Number(f.costoUnitario) > 0)) return setError('Escribí el costo');
        setError(null);
        setGuardando(true);
        const json = { ...f, recursoId: f.recursoId || null, fechaHasta: f.enCurso ? null : f.fechaHasta || null, cantidad, costoUnitario: Number(f.costoUnitario) };
        try {
            await api(`/api/projects/${projectId}/costos${carga ? `/${carga.id}` : ''}`, { method: carga ? 'PUT' : 'POST', json });
            showToast(carga ? 'Costo actualizado' : 'Costo agregado', 'success');
            onGuardado();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setGuardando(false);
        }
    };

    const conKm = f.unidad === 'km' ? viajes.filter((x) => x.km) : [];

    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!guardando}
            title={carga ? 'Editar costo' : 'Agregar costo'}
            description="Lo que le cuesta a la empresa, sin IVA. Los gastos de los viajes se suman solos."
            footer={<><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button isLoading={guardando} onClick={guardar}>Guardar</Button></>}
        >
            <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Select label="Rubro" value={f.rubro} onChange={(e) => elegirRubro(e.target.value as RubroCosto)}>
                        {RUBROS_COSTO.map((r) => <option key={r} value={r}>{RUBRO_OPCION[r]}</option>)}
                    </Select>
                    {usaRecurso && (
                        <Select label={f.rubro === 'vehiculo' ? 'Vehículo' : 'Equipo'} value={f.recursoId} onChange={(e) => elegirRecurso(e.target.value)}>
                            <option value="">Otro, sin registrar</option>
                            {opciones.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.identificacion ? ` · ${r.identificacion}` : ''}</option>)}
                        </Select>
                    )}
                </div>
                <Input label="Descripción" value={f.descripcion} onChange={(e) => cambiar({ descripcion: e.target.value })} placeholder={f.rubro === 'equipo' ? 'Ej.: Elevador tijera para montaje' : undefined} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label={calendario ? 'Desde' : 'Fecha'} htmlFor="carga-fecha"><input id="carga-fecha" type="date" className="input" value={f.fecha} onChange={(e) => cambiarFechas(e.target.value, f.fechaHasta)} /></Field>
                    {calendario && !f.enCurso && <Field label="Hasta" htmlFor="carga-hasta" hint="Calcula la cantidad. La podés corregir"><input id="carga-hasta" type="date" className="input" min={f.fecha} value={f.fechaHasta} onChange={(e) => cambiarFechas(f.fecha, e.target.value)} /></Field>}
                </div>
                {calendario && (
                    <Switch
                        checked={f.enCurso}
                        onChange={(enCurso) => cambiar({ enCurso, ...(enCurso ? {} : { fechaHasta: hoy, cantidad: cantidadPorFechas(f.unidad, f.fecha, hoy) ?? '' }) })}
                        label="Sigue en uso"
                        hint="Suma hasta hoy, todos los días, hasta que cargues la fecha de fin"
                    />
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {(!recurso || f.unidad === 'total') && (
                        <Select label="Se mide por" value={f.unidad} onChange={(e) => { const unidad = e.target.value as UnidadCosto; cambiar({ unidad, enCurso: f.enCurso && admiteEnCurso(unidad), cantidad: cantidadPorFechas(unidad, f.fecha, f.fechaHasta) ?? f.cantidad }); }}>
                            {UNIDADES_COSTO.map((u) => <option key={u} value={u}>{UNIDAD_LABEL[u]}</option>)}
                        </Select>
                    )}
                    {f.unidad !== 'total' && !f.enCurso && (
                        <Field label={f.unidad === 'km' ? 'Km' : 'Cantidad'} htmlFor="carga-cantidad"><input id="carga-cantidad" className="input tabular-nums" inputMode="decimal" value={f.cantidad} onChange={(e) => cambiar({ cantidad: e.target.value })} /></Field>
                    )}
                    <Field label={f.unidad === 'total' ? 'Importe ($)' : `Costo por ${UNIDAD_LABEL[f.unidad]} ($)`} htmlFor="carga-costo" hint={recurso && !costoEn(recurso, f.fecha) ? 'Sin costo cargado para esa fecha' : undefined}>
                        <MoneyInput id="carga-costo" className="input" value={f.costoUnitario} onValueChange={(costoUnitario) => cambiar({ costoUnitario })} />
                    </Field>
                </div>
                {conKm.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-muted-foreground">Usar los km de un viaje:</span>
                        {conKm.map((x) => <Button key={x.id} type="button" variant="secondary" size="sm" onClick={() => cambiar({ cantidad: String(x.km), fecha: x.fechaInicio })}>{x.codigo} ({x.km!.toLocaleString('es-AR')} km)</Button>)}
                    </div>
                )}
                <Input label="Comprobante (opcional)" value={f.comprobante} onChange={(e) => cambiar({ comprobante: e.target.value })} placeholder="N° de factura o remito" />
                {v.total > 0 && (
                    <p className="rounded-lg bg-surface-sunken px-3 py-2 text-sm">
                        Total{f.enCurso ? ` al ${fechaCorta(hoy)}` : ''}: <strong className="tabular-nums">{pesos(v.total)}</strong>
                    </p>
                )}
                {error && <p role="alert" className="text-sm text-danger-700 dark:text-danger-300">{error}</p>}
            </div>
        </Dialog>
    );
}
