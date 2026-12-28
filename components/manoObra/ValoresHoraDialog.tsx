'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, ErrorState, LoadingState, MoneyInput } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, pesos } from '@/components/presupuestosServicio/cliente';

interface Fila { id: string; nombre: string; posicion?: string | null; posicionId?: string | null; valorProyecto: number | null; valorHeredado: number }
interface Datos { presupuesto: string | null; posiciones: Fila[]; personas: Fila[] }
type Grupo = 'posiciones' | 'personas';

const aTexto = (filas: Fila[]) => Object.fromEntries(filas.map((f) => [f.id, f.valorProyecto === null ? '' : String(f.valorProyecto)]));

/** Valor hora que se le cobra al cliente en un proyecto sin presupuesto, por posición y con excepción por persona. */
export default function ValoresHoraDialog({ projectId, onClose, onGuardado }: { projectId: string; onClose: () => void; onGuardado: () => void }) {
    const [datos, setDatos] = useState<Datos | null>(null);
    const [valores, setValores] = useState<Record<Grupo, Record<string, string>>>({ posiciones: {}, personas: {} });
    const [error, setError] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        api<Datos>(`/api/projects/${projectId}/valores-hora`)
            .then((d) => { setDatos(d); setValores({ posiciones: aTexto(d.posiciones), personas: aTexto(d.personas) }); })
            .catch((e) => setError(e.message));
    }, [projectId]);

    /** Lo que se cobra si la persona no tiene excepción: el valor de su posición en el proyecto o el heredado. */
    const heredado = (g: Grupo, f: Fila) => {
        const posicion = g === 'personas' && f.posicionId ? valores.posiciones[f.posicionId] : '';
        return posicion ? Number(posicion) : f.valorHeredado;
    };

    const cambios = (g: Grupo) => (datos?.[g] || [])
        .filter((f) => (valores[g][f.id] ?? '') !== (f.valorProyecto === null ? '' : String(f.valorProyecto)))
        .map((f) => ({ id: f.id, valorHora: valores[g][f.id] === '' ? null : Number(valores[g][f.id]) }));

    const guardar = async () => {
        const json = { posiciones: cambios('posiciones'), personas: cambios('personas') };
        if (!json.posiciones.length && !json.personas.length) return onClose();
        setGuardando(true);
        try {
            const r = await api<{ message: string }>(`/api/projects/${projectId}/valores-hora`, { method: 'PUT', json });
            showToast(r.message, 'success');
            onGuardado();
        } catch (e: any) {
            showToast(e.message, 'error');
        } finally {
            setGuardando(false);
        }
    };

    const fijarActuales = () => setValores((v) => ({
        ...v,
        posiciones: Object.fromEntries((datos?.posiciones || []).map((f) => [f.id, v.posiciones[f.id] || (f.valorHeredado > 0 ? String(f.valorHeredado) : '')])),
    }));

    const tabla = (g: Grupo, titulo: string) => (
        <table className="w-full text-left text-sm">
            <thead><tr><th scope="col">{titulo}</th><th scope="col" className="text-right">Si queda vacío</th><th scope="col">Valor en el proyecto</th></tr></thead>
            <tbody>
                {datos![g].map((f) => (
                    <tr key={f.id}>
                        <td>{f.nombre}{g === 'personas' && <span className="block text-xs text-muted-foreground">{f.posicion || 'Sin posición'}</span>}</td>
                        <td className="text-right tabular-nums text-muted-foreground">{pesos(heredado(g, f))}</td>
                        <td>
                            <MoneyInput
                                className="input w-36"
                                aria-label={`Valor hora de ${f.nombre} en el proyecto`}
                                value={valores[g][f.id] ?? ''}
                                onValueChange={(t) => setValores((v) => ({ ...v, [g]: { ...v[g], [f.id]: t } }))}
                            />
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );

    return (
        <Dialog
            open
            onClose={onClose}
            size="lg"
            dismissible={!guardando}
            title="Valores hora del proyecto"
            description="Lo que se le cobra al cliente por cada hora, sin IVA. Vacío: el valor del cliente o el general."
            footer={datos && !datos.presupuesto
                ? <><Button variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</Button><Button isLoading={guardando} onClick={guardar}>Guardar valores</Button></>
                : <Button variant="secondary" onClick={onClose}>Cerrar</Button>}
        >
            {error ? <ErrorState title="No se pudieron cargar los valores" description={error} />
                : !datos ? <LoadingState label="Cargando valores…" />
                : datos.presupuesto ? <p className="text-sm">Este proyecto viene del presupuesto {datos.presupuesto}: el valor de la mano de obra es el cotizado.</p>
                : (
                    <div className="space-y-5">
                        <div className="overflow-x-auto">{tabla('posiciones', 'Posición')}</div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-muted-foreground max-w-md">Un valor vacío sigue al general: si el general cambia, cambia también en este proyecto. Fijá los actuales para que no se muevan.</p>
                            <Button variant="ghost" size="sm" onClick={fijarActuales}>Fijar valores actuales</Button>
                        </div>
                        {datos.personas.length > 0 && <div className="overflow-x-auto">{tabla('personas', 'Excepción por persona')}</div>}
                    </div>
                )}
        </Dialog>
    );
}
