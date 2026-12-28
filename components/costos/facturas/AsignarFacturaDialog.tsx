'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Dialog, ErrorState, Field, LoadingState, MoneyInput, Select } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { showToast } from '@/components/Toast';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';
import { RUBROS_FACTURA, RUBRO_FACTURA_LABEL } from '@/lib/costos/facturas';
import type { DestinosFactura, DetalleFactura, FacturaResumen } from '@/lib/costos/facturasServer';

const GENERAL = 'general';

/** `que`: "suma:rubro", "carga:id", "viaje:id" o "materiales". Es una sola elección para que nada sume y respalde a la vez. */
interface Parte { clave: number; destino: string; que: string; importe: string }

let siguiente = 1;
const nueva = (destino: string, importe: number, que = ''): Parte => ({ clave: siguiente++, destino, que, importe: importe > 0 ? String(importe) : '' });
const queEs = (l: FacturaResumen['lineas'][number]) => (l.modo === 'suma' ? `suma:${l.rubro}` : l.proyectoCostoId ? `carga:${l.proyectoCostoId}` : l.viajeId ? `viaje:${l.viajeId}` : 'materiales');
const queSugerido = (d: DestinosFactura) => (!d.sugerido ? '' : d.sugerido.tipo === 'materiales' ? 'materiales' : `${d.sugerido.tipo}:${d.sugerido.id}`);
const redondo = (n: number) => Math.round(n * 100) / 100;

/** Reparte una factura de proveedor: qué parte es de cada proyecto y si suma al costo o ya estaba cargada. */
export default function AsignarFacturaDialog({ facturaId, projectId, onClose, onGuardado }: {
    facturaId: string;
    /** Proyecto propuesto si la factura todavía no tiene reparto o le falta una parte. */
    projectId?: string;
    onClose: () => void;
    onGuardado: () => void;
}) {
    const [datos, setDatos] = useState<DetalleFactura | null>(null);
    const [falla, setFalla] = useState<string | null>(null);
    const [partes, setPartes] = useState<Parte[]>([]);
    const [destinos, setDestinos] = useState<Record<string, DestinosFactura>>({});
    const [error, setError] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    const cargarDestinos = useCallback(async (id: string) => {
        try {
            const d = await api<DestinosFactura>(`/api/costos/facturas/${facturaId}/destinos?projectId=${encodeURIComponent(id)}`);
            setDestinos((prev) => ({ ...prev, [id]: d }));
            // Se propone la coincidencia, pero no se pisa lo que ya se eligió
            setPartes((prev) => prev.map((p) => (p.destino === id && !p.que ? { ...p, que: queSugerido(d) } : p)));
        } catch (e: any) {
            setError(e.message);
        }
    }, [facturaId]);

    const cargar = useCallback(async () => {
        setFalla(null);
        try {
            const d = await api<DetalleFactura>(`/api/costos/facturas/${facturaId}`);
            const { factura: f } = d;
            const iniciales = f.lineas.map((l) => nueva(l.projectId ?? GENERAL, l.importe, l.modo === 'general' ? '' : queEs(l)));
            const resto = redondo(f.neto - f.asignado);
            if (!iniciales.length || (projectId && resto > 1 && !f.lineas.some((l) => l.projectId === projectId))) iniciales.push(nueva(projectId ?? '', resto));
            setPartes(iniciales);
            setDatos(d);
            Array.from(new Set(iniciales.map((p) => p.destino))).filter((x) => x && x !== GENERAL).forEach(cargarDestinos);
        } catch (e: any) {
            setFalla(e.message);
        }
    }, [facturaId, projectId, cargarDestinos]);
    useEffect(() => { cargar(); }, [cargar]);

    const f = datos?.factura;
    const repartido = redondo(partes.reduce((a, p) => a + (Number(p.importe) || 0), 0));
    const resto = f ? redondo(f.neto - repartido) : 0;

    const cambiar = (clave: number, d: Partial<Parte>) => { setError(null); setPartes((prev) => prev.map((p) => (p.clave === clave ? { ...p, ...d } : p))); };
    const elegirDestino = (p: Parte, destino: string) => {
        const d = destinos[destino];
        cambiar(p.clave, { destino, que: d ? queSugerido(d) : '' });
        if (destino && destino !== GENERAL && !d) cargarDestinos(destino);
    };

    const guardar = async () => {
        if (partes.some((p) => !p.destino)) return setError('Elegí a qué proyecto corresponde cada parte, o quitala');
        if (partes.some((p) => p.destino !== GENERAL && !p.que)) return setError('Elegí si es un costo nuevo o algo que ya está cargado');
        if (partes.some((p) => !(Number(p.importe) > 0))) return setError('Escribí el importe de cada parte');
        if (resto < 0) return setError(`Repartiste ${pesos(-resto)} de más`);
        setError(null);
        setGuardando(true);
        const lineas = partes.map((p) => {
            const importe = Number(p.importe);
            if (p.destino === GENERAL) return { modo: 'general', importe };
            const [tipo, id] = p.que.split(':');
            return tipo === 'suma'
                ? { modo: 'suma', projectId: p.destino, rubro: id, importe }
                : { modo: 'respalda', projectId: p.destino, importe, respalda: tipo === 'materiales' ? { tipo } : { tipo, id } };
        });
        try {
            await api(`/api/costos/facturas/${facturaId}`, { method: 'PUT', json: { lineas } });
            showToast(lineas.length ? 'Asignación guardada' : 'La factura quedó sin asignar', 'success');
            onGuardado();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setGuardando(false);
        }
    };

    const opciones = [{ id: GENERAL, nombre: 'Gasto general', extra: 'No es de un proyecto' }, ...(datos?.proyectos ?? [])];
    // Un proyecto archivado no está en la lista, pero su asignación se tiene que poder ver
    f?.lineas.forEach((l) => { if (l.projectId && !opciones.some((o) => o.id === l.projectId)) opciones.push({ id: l.projectId, nombre: l.proyecto || 'Proyecto', extra: 'Archivado' }); });

    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!guardando}
            size="lg"
            // Alto para que el menú de proyectos entre sin cortarse
            bodyClassName="min-h-[440px]"
            title="Asignar factura"
            description={f ? `${f.numero} · ${f.proveedor} · ${fechaCorta(f.fecha)}` : undefined}
            footer={<><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button isLoading={guardando} disabled={!f} onClick={guardar}>Guardar</Button></>}
        >
            {falla ? <ErrorState title="No se pudo cargar la factura" description={falla} onRetry={cargar} /> : !f ? <LoadingState label="Cargando la factura…" /> : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-lg bg-surface-sunken px-3 py-2 text-sm">
                        <span>A repartir: <strong className="tabular-nums">{pesos(f.neto)}</strong></span>
                        <span className="text-xs text-muted-foreground">{Math.abs(f.total - f.neto) < 0.01 ? 'Es el total: no tiene IVA para descontar' : `Total ${pesos(f.total)}, menos IVA y percepciones`}{f.codigoGasto ? `. ${f.codigoGasto}` : ''}</span>
                    </div>
                    {f.notaDeCredito && <p className="text-sm text-muted-foreground">Es una nota de crédito: lo que asignes se resta del costo.</p>}

                    {partes.length === 0 && <p className="text-sm text-muted-foreground">Sin partes, la factura queda sin asignar.</p>}
                    {partes.map((p, i) => (
                        <div key={p.clave} role="group" aria-label={`Parte ${i + 1}`} className="space-y-3 rounded-lg border border-border p-3">
                            <div className="flex items-end gap-3">
                                <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-[1fr_170px]">
                                    <Field label="Corresponde a" htmlFor={`parte-destino-${p.clave}`}>
                                        <SearchableSelect id={`parte-destino-${p.clave}`} aria-label="Corresponde a" options={opciones} value={p.destino} onChange={(v) => elegirDestino(p, v)} placeholder="Elegí un proyecto" searchPlaceholder="Buscar proyecto o cliente…" allowClear={false} size="lg" />
                                    </Field>
                                    <Field label="Importe sin IVA ($)" htmlFor={`parte-importe-${p.clave}`}>
                                        <MoneyInput id={`parte-importe-${p.clave}`} className="input" value={p.importe} onValueChange={(importe) => cambiar(p.clave, { importe })} />
                                    </Field>
                                </div>
                                <button type="button" className="btn btn-ghost btn-icon mb-0.5" aria-label={`Quitar la parte ${i + 1}`} title="Quitar" onClick={() => { setError(null); setPartes((prev) => prev.filter((x) => x.clave !== p.clave)); }}><Trash2 aria-hidden="true" /></button>
                            </div>
                            {p.destino && p.destino !== GENERAL && <QueEs parte={p} factura={f} destinos={destinos[p.destino]} onCambio={(que) => cambiar(p.clave, { que })} />}
                        </div>
                    ))}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button type="button" variant="secondary" size="sm" icon={<Plus />} disabled={partes.length > 0 && resto <= 0} onClick={() => setPartes((prev) => [...prev, nueva('', Math.max(resto, 0))])}>{partes.length ? 'Repartir con otro proyecto' : 'Agregar una parte'}</Button>
                        <p className={`text-sm tabular-nums ${resto < 0 ? 'text-danger-700 dark:text-danger-300' : 'text-muted-foreground'}`}>{resto === 0 ? 'Repartida completa' : resto > 0 ? `Falta repartir ${pesos(resto)}` : `Repartiste ${pesos(-resto)} de más`}</p>
                    </div>
                    {error && <p role="alert" className="text-sm text-danger-700 dark:text-danger-300">{error}</p>}
                </div>
            )}
        </Dialog>
    );
}

/** Si ya estaba cargado o es un costo nuevo, con lo que cambia en el proyecto. */
function QueEs({ parte, factura: f, destinos: d, onCambio }: { parte: Parte; factura: FacturaResumen; destinos: DestinosFactura | undefined; onCambio: (que: string) => void }) {
    if (!d) return <p className="text-sm text-muted-foreground">Buscando lo que ya está cargado en el proyecto…</p>;
    const [tipo, id] = parte.que.split(':');
    const elegido = tipo === 'carga' ? d.cargas.find((c) => c.id === id) : tipo === 'viaje' ? d.viajes.find((v) => v.id === id) : tipo === 'materiales' ? d.materiales : null;
    const sugerido = queSugerido(d);
    const parecido = sugerido.startsWith('carga:') ? d.cargas.find((c) => `carga:${c.id}` === sugerido)?.descripcion : sugerido.startsWith('viaje:') ? d.viajes.find((v) => `viaje:${v.id}` === sugerido)?.codigo : null;

    let aviso: { texto: string; alerta?: boolean } | null = null;
    if (elegido) {
        const facturado = redondo(elegido.facturado + (f.notaDeCredito ? -1 : 1) * (Number(parte.importe) || 0));
        const dif = redondo(facturado - elegido.total);
        const importa = Math.abs(dif) > Math.max(1, elegido.total * 0.01);
        aviso = {
            texto: `No suma al costo: ya está contado. Cargado ${pesos(elegido.total)}, facturado ${pesos(facturado)}${!importa ? ': coincide.' : dif > 0 ? `: ${pesos(dif)} más que lo cargado.${tipo === 'carga' ? ' Después lo corregís desde los costos del proyecto.' : ''}` : '.'}`,
            alerta: importa && dif > 0,
        };
    } else if (tipo === 'suma') {
        aviso = parecido ? { texto: `Se parece a «${parecido}», que ya está cargado. Si es lo mismo, elegilo en «Ya está cargado» para no contarlo dos veces.`, alerta: true }
            : id === 'materiales' ? { texto: f.ordenesCompra.length ? `Viene de la orden ${f.ordenesCompra.join(', ')}: esos materiales entraron al stock y se cuentan cuando se usan en un proyecto. Sumarlos acá los contaría dos veces.` : 'Los materiales usados en el proyecto ya se cuentan a costo de proveedor. Elegí esto solo si no están en la lista de materiales.', alerta: f.ordenesCompra.length > 0 }
                : { texto: `${f.notaDeCredito ? 'Resta del' : 'Suma al'} costo del proyecto.` };
    }

    return (
        <div className="space-y-1.5">
            <Select label="Qué es en el proyecto" value={parte.que} onChange={(e) => onCambio(e.target.value)}>
                    <option value="" disabled>Elegí una opción</option>
                    <optgroup label="Costo nuevo: suma al proyecto">
                        {RUBROS_FACTURA.map((r) => <option key={r} value={`suma:${r}`}>{RUBRO_FACTURA_LABEL[r]}</option>)}
                    </optgroup>
                    <optgroup label="Ya está cargado: no suma, se compara">
                        {d.cargas.map((c) => <option key={c.id} value={`carga:${c.id}`}>{c.descripcion} ({fechaCorta(c.fecha)}), {pesos(c.total)}{c.enCurso ? ' hasta hoy' : ''}</option>)}
                        {d.viajes.map((v) => <option key={v.id} value={`viaje:${v.id}`}>Viaje {v.codigo}, {pesos(v.total)}</option>)}
                        <option value="materiales">Materiales usados en el proyecto, {pesos(d.materiales.total)}</option>
                    </optgroup>
                </Select>
            {aviso && <p className={`text-sm ${aviso.alerta ? 'text-warning-700 dark:text-warning-300' : 'text-muted-foreground'}`}>{aviso.texto}</p>}
        </div>
    );
}
