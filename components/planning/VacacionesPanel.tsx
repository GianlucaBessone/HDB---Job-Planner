'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Palmtree, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, ConfirmDialogBase, EmptyState, ErrorState, Input, LoadingState, Panel, Select } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { safeApiRequest } from '@/lib/offline';

/**
 * Pestaña Vacaciones de la Agenda del equipo: períodos por persona. Mientras duran, la persona no se puede asignar en
 * la agenda. Los supervisores reciben un aviso antes del inicio (días configurables en Configuración).
 */
interface Periodo {
    id: string;
    operatorId: string;
    nombre: string;
    activo: boolean;
    desde: string;
    hasta: string;
    observaciones: string | null;
    creadoPorNombre: string | null;
    avisado: boolean;
}

const fechaCorta = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000) + 1;

export default function VacacionesPanel({ personas }: { personas: { id: string; nombreCompleto: string }[] }) {
    const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
    const [hoy, setHoy] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [form, setForm] = useState({ operatorId: '', desde: '', hasta: '', observaciones: '' });
    const [guardando, setGuardando] = useState(false);
    const [borrando, setBorrando] = useState<Periodo | null>(null);
    const [ocupado, setOcupado] = useState(false);

    const cargar = useCallback(async () => {
        try {
            const res = await safeApiRequest('/api/planning/vacaciones');
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las vacaciones');
            setPeriodos(data.periodos);
            setHoy(data.hoy);
            setError(null);
        } catch (e: any) {
            setError(e.message || 'No se pudieron cargar las vacaciones');
        }
    }, []);

    useEffect(() => {
        cargar();
    }, [cargar]);

    const ordenadas = useMemo(() => [...personas].sort((a, b) => a.nombreCompleto.localeCompare(b.nombreCompleto, 'es')), [personas]);
    const formValido = !!form.operatorId && !!form.desde && !!form.hasta && form.desde <= form.hasta;

    const guardar = async () => {
        if (!formValido) return;
        setGuardando(true);
        try {
            const res = await safeApiRequest('/api/planning/vacaciones', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...form, observaciones: form.observaciones.trim() || null }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast(data.error || 'No se pudieron guardar las vacaciones', 'error');
                return;
            }
            showToast('Vacaciones cargadas', 'success');
            setForm({ operatorId: '', desde: '', hasta: '', observaciones: '' });
            await cargar();
        } finally {
            setGuardando(false);
        }
    };

    const borrar = async () => {
        if (!borrando) return;
        setOcupado(true);
        try {
            const res = await safeApiRequest(`/api/planning/vacaciones?id=${borrando.id}`, { method: 'DELETE' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast(data.error || 'No se pudieron borrar las vacaciones', 'error');
                return;
            }
            showToast('Vacaciones borradas', 'success');
            setBorrando(null);
            await cargar();
        } finally {
            setOcupado(false);
        }
    };

    return (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start">
            <Panel title="Cargar vacaciones" description="Esos días la persona no se puede asignar en la agenda.">
                <div className="space-y-3">
                    <Select label="Persona" value={form.operatorId} onChange={(e) => setForm({ ...form, operatorId: e.target.value })} required>
                        <option value="">Elegí a la persona…</option>
                        {ordenadas.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.nombreCompleto}
                            </option>
                        ))}
                    </Select>
                    <div className="grid grid-cols-2 gap-3">
                        <Input label="Desde" type="date" value={form.desde} onChange={(e) => setForm({ ...form, desde: e.target.value, hasta: form.hasta && form.hasta < e.target.value ? e.target.value : form.hasta })} required />
                        <Input
                            label="Hasta"
                            type="date"
                            min={form.desde || undefined}
                            value={form.hasta}
                            onChange={(e) => setForm({ ...form, hasta: e.target.value })}
                            error={form.desde && form.hasta && form.hasta < form.desde ? 'Tiene que ser igual o posterior al inicio' : undefined}
                            required
                        />
                    </div>
                    <Input label="Observaciones" value={form.observaciones} maxLength={500} placeholder="Opcional" onChange={(e) => setForm({ ...form, observaciones: e.target.value })} />
                    {form.desde && form.hasta && form.desde <= form.hasta && (
                        <p className="text-xs text-muted-foreground">
                            {diasEntre(form.desde, form.hasta)} {diasEntre(form.desde, form.hasta) === 1 ? 'día' : 'días'} corridos, inclusive.
                        </p>
                    )}
                    <div className="flex justify-end">
                        <Button icon={<Plus />} onClick={guardar} isLoading={guardando} disabled={!formValido}>
                            Agregar
                        </Button>
                    </div>
                </div>
            </Panel>

            <Panel title="Vacaciones en curso y próximas" padded={false}>
                {error ? (
                    <ErrorState title="No se pudieron cargar las vacaciones" description={error} />
                ) : !periodos ? (
                    <LoadingState label="Cargando vacaciones…" />
                ) : periodos.length === 0 ? (
                    <EmptyState icon={<Palmtree />} title="Sin vacaciones cargadas" description="Las que cargues aparecen acá hasta que terminan." />
                ) : (
                    <ul className="divide-y divide-border">
                        {periodos.map((p) => {
                            const enCurso = p.desde <= hoy && p.hasta >= hoy;
                            return (
                                <li key={p.id} className="px-4 py-3 flex items-start gap-3">
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-[13px] font-medium text-foreground">
                                            {p.nombre}
                                            {!p.activo && <span className="text-muted-foreground"> · inactivo</span>}
                                        </span>
                                        <span className="block text-xs text-muted-foreground">
                                            Del {fechaCorta(p.desde)} al {fechaCorta(p.hasta)} · {diasEntre(p.desde, p.hasta)} {diasEntre(p.desde, p.hasta) === 1 ? 'día' : 'días'}
                                            {p.creadoPorNombre ? ` · cargó ${p.creadoPorNombre}` : ''}
                                        </span>
                                        {p.observaciones && <span className="block text-xs text-muted-foreground mt-0.5 whitespace-pre-line">{p.observaciones}</span>}
                                    </span>
                                    <span className="flex items-center gap-1.5 shrink-0">
                                        {enCurso ? <Badge tone="warning">En curso</Badge> : <Badge tone="info">Próximas</Badge>}
                                        {!enCurso && p.avisado && <Badge tone="neutral">Avisado</Badge>}
                                        <Button variant="danger-ghost" size="icon-sm" icon={<Trash2 />} aria-label={`Borrar vacaciones de ${p.nombre}`} onClick={() => setBorrando(p)} />
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Panel>

            <ConfirmDialogBase
                open={!!borrando}
                onCancel={() => setBorrando(null)}
                onConfirm={borrar}
                loading={ocupado}
                title={`¿Borrar las vacaciones de ${borrando?.nombre}?`}
                message={borrando ? `Del ${fechaCorta(borrando.desde)} al ${fechaCorta(borrando.hasta)}. Vuelve a estar disponible en la agenda esos días.` : undefined}
                confirmLabel="Borrar"
                cancelLabel="Volver"
            />
        </div>
    );
}
