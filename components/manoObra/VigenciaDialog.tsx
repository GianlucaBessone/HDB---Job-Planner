'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Badge, Button, Dialog, Field, MoneyInput, Select, useConfirmar } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';

export interface PosicionCosto { id: string; nombre: string; activo: boolean; costoHora: number | null }
export interface FilaVigencia { id: string; vigenteDesde: string; creadoPorNombre?: string | null; categoriaId?: string | null; costoHora?: number | null; porcentaje?: number; factor?: number; costo?: number }

/** Fecha con la que se guarda lo que regía antes del primer cambio (lib/manoObra/costoServer.ts). */
const DESDE_SIEMPRE = '2000-01-01';

/** Qué se edita: costo de una posición, posición y costo de una persona, un recargo o el factor de horas extra. */
export type DestinoVigencia =
    | { tipo: 'posicion'; id: string; nombre: string }
    | { tipo: 'persona'; id: string; nombre: string; posicionId: string | null; costoPropio: number | null }
    | { tipo: 'recargo_cliente' | 'recargo_proyecto'; id: string; nombre: string }
    | { tipo: 'factor_extra'; id?: undefined; nombre: string }
    /** Vehículo o equipo (lib/costos/recursos.ts); `unidad`: "km", "día"… */
    | { tipo: 'recurso'; id: string; nombre: string; unidad: string };

const TITULO: Record<DestinoVigencia['tipo'], string> = {
    posicion: 'Costo hora de la posición',
    persona: 'Posición y costo de la persona',
    recargo_cliente: 'Recargo por cliente',
    recargo_proyecto: 'Recargo del proyecto',
    factor_extra: 'Costo de la hora extra',
    recurso: 'Costo del vehículo o equipo',
};

/** Carga un valor con fecha de vigencia y muestra el historial. Lo trabajado antes de esa fecha no cambia. */
export default function VigenciaDialog({ destino, actual, historial, hoy, posiciones = [], onClose, onGuardado }: {
    destino: DestinoVigencia;
    actual: number | null;
    historial: FilaVigencia[];
    hoy: string;
    posiciones?: PosicionCosto[];
    onClose: () => void;
    onGuardado: () => void;
}) {
    const [valor, setValor] = useState(actual === null ? '' : String(actual));
    const [posicionId, setPosicionId] = useState(destino.tipo === 'persona' ? destino.posicionId || '' : '');
    const [desde, setDesde] = useState(hoy);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [confirmar, dialogo] = useConfirmar();
    const esImporte = destino.tipo === 'posicion' || destino.tipo === 'persona' || destino.tipo === 'recurso';
    const url = destino.tipo === 'recurso' ? `/api/costos/recursos/${destino.id}/vigencias` : '/api/mano-obra/costos';
    const esRecargo = destino.tipo === 'recargo_cliente' || destino.tipo === 'recargo_proyecto';
    const posicion = posiciones.find((p) => p.id === posicionId);

    const guardar = async () => {
        const n = valor.trim() === '' ? null : Number(valor.replace(',', '.'));
        if (n === null && destino.tipo !== 'persona') return setError('Escribí un valor');
        if (n !== null && !isFinite(n)) return setError('El valor no es un número');
        if (!desde) return setError('Elegí desde cuándo rige');
        setError(null);
        setGuardando(true);
        const cuerpo =
            destino.tipo === 'posicion' ? { categoriaId: destino.id, costoHora: n }
            : destino.tipo === 'persona' ? { operatorId: destino.id, categoriaId: posicionId || null, costoHora: n }
            : destino.tipo === 'recargo_cliente' ? { clientId: destino.id, porcentaje: n }
            : destino.tipo === 'recargo_proyecto' ? { projectId: destino.id, porcentaje: n }
            : destino.tipo === 'recurso' ? { costo: n }
            : { factor: n };
        try {
            const r = await api<{ message: string }>(url, { method: 'POST', json: { tipo: destino.tipo, ...cuerpo, vigenteDesde: desde } });
            showToast(r.message, 'success');
            onGuardado();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setGuardando(false);
        }
    };

    const borrar = async (f: FilaVigencia) => {
        const ok = await confirmar({ title: 'Eliminar este valor', message: `Rige desde el ${fechaCorta(f.vigenteDesde)}. ${destino.tipo === 'recurso' ? 'Vuelve a proponerse el costo anterior. Lo ya cargado en proyectos no cambia.' : 'Las horas de esa fecha en adelante vuelven a costearse con el valor anterior.'}`, confirmLabel: 'Eliminar' });
        if (!ok) return;
        try {
            await api(`${url}?tipo=${esRecargo ? 'recargo' : destino.tipo}&id=${f.id}`, { method: 'DELETE' });
            showToast('Valor eliminado', 'success');
            onGuardado();
        } catch (e: any) {
            showToast(e.message, 'error');
        }
    };

    const vigente = historial.filter((f) => f.vigenteDesde <= hoy).sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde))[0];
    const texto = (f: FilaVigencia) => {
        if (esRecargo) return `${f.porcentaje! > 0 ? '+' : ''}${f.porcentaje!.toLocaleString('es-AR')} %`;
        if (destino.tipo === 'factor_extra') return `× ${f.factor!.toLocaleString('es-AR')}`;
        if (destino.tipo === 'recurso') return pesos(f.costo);
        const importe = f.costoHora === null || f.costoHora === undefined ? 'Costo de la posición' : pesos(f.costoHora);
        if (destino.tipo !== 'persona') return importe;
        return `${posiciones.find((p) => p.id === f.categoriaId)?.nombre || 'Sin posición'} · ${importe}`;
    };

    return (
        <>
        <Dialog
            open
            onClose={onClose}
            dismissible={!guardando}
            title={TITULO[destino.tipo]}
            description={destino.nombre}
            footer={<><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button isLoading={guardando} onClick={guardar}>Guardar</Button></>}
        >
            <div className="space-y-4">
                {destino.tipo === 'persona' && (
                    <Select label="Posición" value={posicionId} onChange={(e) => setPosicionId(e.target.value)}>
                        <option value="">Sin posición</option>
                        {posiciones.filter((p) => p.activo || p.id === posicionId).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                    </Select>
                )}
                <div className="grid grid-cols-2 gap-3">
                    <Field
                        label={destino.tipo === 'recurso' ? `Costo por ${destino.unidad} ($)` : esImporte ? (destino.tipo === 'persona' ? 'Costo hora propio ($)' : 'Costo hora ($)') : esRecargo ? 'Recargo (%)' : 'Factor'}
                        htmlFor="vig-valor"
                        hint={destino.tipo === 'persona'
                            ? `Vacío: el de la posición${posicion ? ` (${posicion.costoHora === null ? 'sin costo cargado' : pesos(posicion.costoHora)})` : ''}`
                            : destino.tipo === 'recurso' ? 'Sin IVA' : destino.tipo === 'posicion' ? 'Con cargas sociales, sin IVA' : esRecargo ? '20 = la hora cuesta un 20 % más' : '2 = cuesta el doble que una normal'}
                    >
                        {esImporte
                            ? <MoneyInput id="vig-valor" className="input" value={valor} onValueChange={setValor} />
                            : <input id="vig-valor" className="input tabular-nums" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />}
                    </Field>
                    <Field label="Rige desde" htmlFor="vig-desde" hint={destino.tipo === 'recurso' ? 'Lo ya cargado en proyectos no cambia' : 'Lo trabajado antes no cambia'}>
                        <input id="vig-desde" type="date" className="input" value={desde} onChange={(e) => setDesde(e.target.value)} />
                    </Field>
                </div>
                {error && <p role="alert" className="text-sm text-danger-700 dark:text-danger-300">{error}</p>}
                {historial.length > 0 && (
                    <div>
                        <h3 className="eyebrow mb-1">Historial</h3>
                        <ul className="divide-y divide-border">
                            {historial.map((f) => (
                                <li key={f.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                                    <span className="min-w-0">
                                        <span className="tabular-nums">{texto(f)}</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {f.vigenteDesde === DESDE_SIEMPRE ? 'Antes del primer cambio' : `Desde el ${fechaCorta(f.vigenteDesde)}`}{f.creadoPorNombre ? ` · ${f.creadoPorNombre}` : ''}
                                        </span>
                                    </span>
                                    <span className="flex items-center gap-2 shrink-0">
                                        {f.id === vigente?.id && <Badge tone="success">Vigente</Badge>}
                                        {f.vigenteDesde > hoy && <Badge tone="info">Programado</Badge>}
                                        <button type="button" className="btn btn-ghost btn-sm" aria-label={`Eliminar el valor ${texto(f)}`} onClick={() => borrar(f)}><Trash2 aria-hidden="true" /></button>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>
        </Dialog>
        {dialogo}
        </>
    );
}
