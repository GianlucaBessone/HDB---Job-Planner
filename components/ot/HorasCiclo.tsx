'use client';

import { useState } from 'react';
import { AlertTriangle, Clock, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Dialog, Input, PersonaSelect, Textarea, useConfirmar } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, horasTxt, pesos } from '@/components/presupuestosServicio/cliente';
import { r2 } from '@/lib/manoObra/costo';
import HorasDelRegistroDialog from '@/components/ot/HorasDelRegistroDialog';

interface FilaOperador {
    id: string;
    operadorId: string;
    operador?: { nombreCompleto: string } | null;
    horas: number;
    horasRegistradas: number;
    horasExtra?: number;
    motivoAjuste: string | null;
    valorHoraSnapshot: number | null;
    costoManoObra: number | null;
}

const diaAr = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const nombreDe = (f: FilaOperador) => f.operador?.nombreCompleto ?? 'Técnico';

/** Horas de un ciclo: vienen del registro de tiempos y el responsable decide cuántas se cobran. */
export default function HorasCiclo({ ot, ciclo, editable, verMontos, personas, onCambio }: {
    ot: { id: string; numeroOT: string; createdAt: string; horasSinElegir?: number };
    ciclo: { operadores?: FilaOperador[] };
    /** El ciclo está abierto y quien mira puede cambiar sus horas. */
    editable: boolean;
    verMontos: boolean;
    personas: { id: string; nombreCompleto: string }[];
    onCambio: () => void;
}) {
    const [registro, setRegistro] = useState(false);
    const [ajustar, setAjustar] = useState<FilaOperador | null>(null);
    const [agregar, setAgregar] = useState(false);
    const [confirmar, dialogo] = useConfirmar();
    const filas = ciclo.operadores ?? [];
    const sinElegir = ot.horasSinElegir ?? 0;

    const eliminar = async (f: FilaOperador) => {
        if (!(await confirmar({ title: `¿Quitar las horas de ${nombreDe(f)}?`, message: 'Son horas que no están en el registro de tiempos. Los totales del ciclo se recalculan.', confirmLabel: 'Quitar', tone: 'danger' }))) return;
        try {
            await api(`/api/ordenes-trabajo/${ot.id}/operadores?itemId=${f.id}`, { method: 'DELETE' });
            showToast('Horas quitadas', 'success');
            onCambio();
        } catch (e: any) {
            showToast(e.message, 'error');
        }
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Clock className="h-4 w-4 text-primary" aria-hidden="true" />Técnicos y mano de obra</h4>
                {editable && (
                    <div className="flex flex-wrap gap-2">
                        <Button variant="ghost" size="sm" icon={<Plus />} onClick={() => setAgregar(true)}>Cobrar horas sin registro</Button>
                        <Button variant="secondary" size="sm" icon={<Clock />} onClick={() => setRegistro(true)}>Horas del registro</Button>
                    </div>
                )}
            </div>

            {editable && sinElegir > 0 && (
                <div role="status" className="flex gap-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2.5 text-sm text-warning-800 dark:border-warning-900 dark:bg-warning-950 dark:text-warning-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p>{horasTxt(sinElegir)} registradas en el proyecto no tienen orden de trabajo elegida. Revisá en «Horas del registro» si alguna es de esta orden, para no dejarla sin cobrar.</p>
                </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm">
                    <thead>
                        <tr>
                            <th scope="col">Técnico</th>
                            <th scope="col" className="text-right">Registradas</th>
                            <th scope="col" className="text-right">Se cobran</th>
                            {verMontos && <th scope="col" className="text-right">Valor hora</th>}
                            {verMontos && <th scope="col" className="text-right">Mano de obra</th>}
                            {editable && <th scope="col"><span className="sr-only">Acciones</span></th>}
                        </tr>
                    </thead>
                    <tbody>
                        {filas.length === 0 && (
                            <tr><td colSpan={6} className="py-4 text-center text-muted-foreground">Todavía no hay horas. Entran solas cuando alguien elige esta orden en su registro de tiempos.</td></tr>
                        )}
                        {filas.map((f) => {
                            const ajuste = r2(f.horas - f.horasRegistradas);
                            const esperado = r2(f.horas * (f.valorHoraSnapshot ?? 0));
                            const noCoincide = editable && verMontos && Math.abs(esperado - (f.costoManoObra ?? 0)) > 0.01;
                            return (
                                <tr key={f.id}>
                                    <td className="font-medium">{nombreDe(f)}</td>
                                    <td className="text-right tabular-nums">
                                        {f.horasRegistradas > 0 ? horasTxt(f.horasRegistradas) : '—'}
                                        {(f.horasExtra ?? 0) > 0 && <span className="block text-xs text-muted-foreground">{horasTxt(f.horasExtra)} extra</span>}
                                    </td>
                                    <td className="text-right tabular-nums">
                                        {horasTxt(f.horas)}
                                        {ajuste !== 0 && (
                                            <span className="block text-xs text-muted-foreground">
                                                {f.motivoAjuste ? `${ajuste > 0 ? '+' : '−'}${horasTxt(Math.abs(ajuste))}: ${f.motivoAjuste}` : f.horasRegistradas > 0 ? `${horasTxt(ajuste)} a mano` : 'Cargadas a mano'}
                                            </span>
                                        )}
                                    </td>
                                    {verMontos && <td className="whitespace-nowrap text-right tabular-nums">{pesos(f.valorHoraSnapshot)}</td>}
                                    {verMontos && (
                                        <td className="whitespace-nowrap text-right tabular-nums">
                                            {pesos(f.costoManoObra)}
                                            {noCoincide && <span className="block"><Badge tone="danger">Debería ser {pesos(esperado)}</Badge></span>}
                                        </td>
                                    )}
                                    {editable && (
                                        <td className="whitespace-nowrap text-right">
                                            <Button variant="ghost" size="icon-sm" aria-label={`Ajustar lo que se cobra por ${nombreDe(f)}`} title="Ajustar lo que se cobra" onClick={() => setAjustar(f)}><Pencil /></Button>
                                            {f.horasRegistradas === 0 && <Button variant="danger-ghost" size="icon-sm" aria-label={`Quitar las horas de ${nombreDe(f)}`} title="Quitar" onClick={() => eliminar(f)}><Trash2 /></Button>}
                                        </td>
                                    )}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {registro && (
                <HorasDelRegistroDialog
                    ordenId={ot.id}
                    numero={ot.numeroOT}
                    desdeInicial={`${diaAr(new Date(ot.createdAt)).slice(0, 8)}01`}
                    hastaInicial={diaAr(new Date())}
                    onClose={() => setRegistro(false)}
                    onCambio={onCambio}
                />
            )}
            {ajustar && <AjustarDialog otId={ot.id} fila={ajustar} onClose={() => setAjustar(null)} onGuardado={() => { setAjustar(null); onCambio(); }} />}
            {agregar && <SinRegistroDialog otId={ot.id} personas={personas} filas={filas} onClose={() => setAgregar(false)} onGuardado={() => { setAgregar(false); onCambio(); }} />}
            {dialogo}
        </div>
    );
}

function AjustarDialog({ otId, fila, onClose, onGuardado }: { otId: string; fila: FilaOperador; onClose: () => void; onGuardado: () => void }) {
    const [horas, setHoras] = useState(String(fila.horas));
    const [motivo, setMotivo] = useState(fila.motivoAjuste ?? '');
    const [error, setError] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);
    const n = Number(horas);
    const distinto = horas.trim() !== '' && r2(n) !== fila.horasRegistradas;

    const guardar = async () => {
        if (horas.trim() === '' || !Number.isFinite(n) || n < 0) return setError('Escribí las horas que se cobran');
        if (n === 0 && fila.horasRegistradas === 0) return setError('Para quitarlas, usá el botón Quitar');
        if (distinto && !motivo.trim()) return setError('Contá por qué se cobra una cantidad distinta de la registrada');
        setGuardando(true);
        try {
            await api(`/api/ordenes-trabajo/${otId}/operadores`, { method: 'PATCH', json: { itemId: fila.id, modo: 'fijar', horas: n, motivo: distinto ? motivo.trim() : null } });
            showToast('Horas a cobrar actualizadas', 'success');
            onGuardado();
        } catch (e: any) {
            setError(e.message);
            setGuardando(false);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!guardando}
            title={`Horas a cobrar de ${nombreDe(fila)}`}
            description="El registro de tiempos no cambia: el costo sigue saliendo de las horas trabajadas."
            footer={<><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button onClick={guardar} isLoading={guardando}>Guardar</Button></>}
        >
            <div className="space-y-4">
                <Input
                    label="Se cobran (horas)"
                    type="number"
                    step="0.25"
                    min="0"
                    autoFocus
                    value={horas}
                    onChange={(e) => { setHoras(e.target.value); setError(null); }}
                    hint={fila.horasRegistradas > 0 ? `Registradas: ${horasTxt(fila.horasRegistradas)}. Si después se registran más, se suman y el ajuste se mantiene.` : 'No hay horas registradas de esta persona en la orden.'}
                />
                {distinto && <Textarea label="Motivo" required rows={2} maxLength={500} placeholder="Ej.: 4 h de retrabajo que no se cobran" value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(null); }} hint="Queda guardado en la orden. El cliente no lo ve." />}
                {error && <p role="alert" className="text-sm text-danger-700 dark:text-danger-300">{error}</p>}
            </div>
        </Dialog>
    );
}

function SinRegistroDialog({ otId, personas, filas, onClose, onGuardado }: { otId: string; personas: { id: string; nombreCompleto: string }[]; filas: FilaOperador[]; onClose: () => void; onGuardado: () => void }) {
    const [operadorId, setOperadorId] = useState('');
    const [horas, setHoras] = useState('');
    const [motivo, setMotivo] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);
    const actual = filas.find((f) => f.operadorId === operadorId);

    const guardar = async () => {
        if (!operadorId) return setError('Elegí a la persona');
        if (!(Number(horas) > 0)) return setError('Escribí las horas');
        if (!motivo.trim()) return setError('Contá por qué se cobran horas que no están en el registro');
        setGuardando(true);
        try {
            await api(`/api/ordenes-trabajo/${otId}/operadores`, { method: 'POST', json: { operadorId, horas: Number(horas), motivo: motivo.trim() } });
            showToast('Horas agregadas', 'success');
            onGuardado();
        } catch (e: any) {
            setError(e.message);
            setGuardando(false);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            dismissible={!guardando}
            title="Cobrar horas sin registro"
            description="Usalo solo si esas horas no van a estar en el registro de tiempos: no suman costo al proyecto."
            footer={<><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button onClick={guardar} isLoading={guardando}>Agregar</Button></>}
        >
            <div className="space-y-4">
                <PersonaSelect label="Persona" required personas={personas} value={operadorId} onChange={(v) => { setOperadorId(v); setError(null); }} />
                <Input label="Horas" required type="number" step="0.25" min="0" value={horas} onChange={(e) => { setHoras(e.target.value); setError(null); }} hint={actual ? `Ya se le cobran ${horasTxt(actual.horas)}: estas se suman.` : undefined} />
                <Textarea label="Motivo" required rows={2} maxLength={500} placeholder="Ej.: ayudante contratado por el día" value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(null); }} hint="Queda guardado en la orden. El cliente no lo ve." />
                {error && <p role="alert" className="text-sm text-danger-700 dark:text-danger-300">{error}</p>}
            </div>
        </Dialog>
    );
}
