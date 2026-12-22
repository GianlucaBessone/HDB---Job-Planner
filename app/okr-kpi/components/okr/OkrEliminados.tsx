'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArchiveRestore } from 'lucide-react';
import { showToast } from '@/components/Toast';
import { Button, DataTable, EmptyState, useConfirmar, type ColumnaTabla } from '@/components/ui';
import type { OkrFila } from '@/lib/okr/tipos';
import type { KpiEliminado } from '@/lib/okr/servidor';
import { fechaHora } from './formato';

/** Objetivos e indicadores dados de baja, con quién, cuándo y por qué; se pueden restaurar. */
export default function OkrEliminados({ version, onRestaurado }: { version: number; onRestaurado: () => void }) {
    const [okrs, setOkrs] = useState<OkrFila[]>([]);
    const [kpis, setKpis] = useState<KpiEliminado[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [restaurando, setRestaurando] = useState<string | null>(null);
    const [confirmar, dialogo] = useConfirmar();

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(null);
        try {
            const [rO, rK] = await Promise.all([fetch('/api/okr-kpi/okr?eliminados=1'), fetch('/api/okr-kpi/kpi/eliminados')]);
            const [jO, jK] = await Promise.all([rO.json().catch(() => null), rK.json().catch(() => null)]);
            if (!rO.ok) throw new Error(jO?.error || 'No se pudieron leer los objetivos dados de baja');
            if (!rK.ok) throw new Error(jK?.error || 'No se pudieron leer los indicadores dados de baja');
            setOkrs(jO);
            setKpis(jK);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudieron leer los dados de baja');
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        cargar();
    }, [cargar, version]);

    const restaurar = async (tipo: 'okr' | 'kpi', id: string, codigo: string, detalle: string) => {
        const ok = await confirmar({ title: `¿Restaurar ${codigo}?`, message: detalle, confirmLabel: 'Restaurar', tone: 'primary' });
        if (!ok) return;
        setRestaurando(id);
        try {
            const r = await fetch(`/api/okr-kpi/${tipo}/${id}/restaurar`, { method: 'POST' });
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                showToast(json?.error || 'No se pudo restaurar', 'error');
                return;
            }
            showToast(`${codigo} restaurado${json?.kpisRestaurados ? ` con ${json.kpisRestaurados} ${json.kpisRestaurados === 1 ? 'indicador' : 'indicadores'}` : ''}`);
            onRestaurado();
            cargar();
        } catch {
            showToast('No se pudo conectar con el servidor', 'error');
        } finally {
            setRestaurando(null);
        }
    };

    const baja = <F extends { eliminadoEn: string | null; eliminadoPor: string | null; motivoEliminacion: string | null }>(): ColumnaTabla<F>[] => [
        { id: 'fecha', encabezado: 'Eliminado', valor: f => f.eliminadoEn, celda: f => <span className="whitespace-nowrap tabular-nums">{fechaHora(f.eliminadoEn)}</span> },
        { id: 'por', encabezado: 'Por', valor: f => f.eliminadoPor },
        { id: 'motivo', encabezado: 'Motivo', valor: f => f.motivoEliminacion, celda: f => <span className="block max-w-[22rem] truncate" title={f.motivoEliminacion ?? ''}>{f.motivoEliminacion}</span> },
    ];

    const columnasOkr: ColumnaTabla<OkrFila>[] = [
        { id: 'codigo', encabezado: 'Código', ancho: 96, valor: o => o.codigoOkr, celda: o => <span className="font-mono text-xs text-muted-foreground">{o.codigoOkr}</span> },
        { id: 'objetivo', encabezado: 'Objetivo', valor: o => o.nombre, celda: o => <span className="font-medium">{o.nombre}</span> },
        { id: 'area', encabezado: 'Área', valor: o => o.area?.nombre ?? null },
        { id: 'kpis', encabezado: 'Indicadores', alinear: 'fin', valor: o => o.kpis.length, ayuda: 'Los que se eliminaron junto con el objetivo: vuelven con él.' },
        ...baja<OkrFila>(),
        {
            id: 'acciones', encabezado: 'Acciones', ordenable: false, exportable: false, ocultable: false, alinear: 'fin', fija: 'fin',
            celda: o => (
                <Button size="sm" variant="secondary" icon={<ArchiveRestore />} isLoading={restaurando === o.id}
                    onClick={() => restaurar('okr', o.id, o.codigoOkr, o.kpis.length > 0 ? `Vuelve con sus ${o.kpis.length === 1 ? 'indicador' : `${o.kpis.length} indicadores`}: ${o.kpis.map(k => k.codigoKpi).join(', ')}.` : 'Vuelve a verse en listas y tableros.')}>
                    Restaurar
                </Button>
            ),
        },
    ];

    const columnasKpi: ColumnaTabla<KpiEliminado>[] = [
        { id: 'codigo', encabezado: 'Código', ancho: 96, valor: k => k.codigoKpi, celda: k => <span className="font-mono text-xs text-muted-foreground">{k.codigoKpi}</span> },
        { id: 'indicador', encabezado: 'Indicador', valor: k => k.nombre, celda: k => <span className="font-medium">{k.nombre}</span> },
        { id: 'okr', encabezado: 'Objetivo', valor: k => (k.okr ? `${k.okr.codigoOkr} ${k.okr.nombre}` : 'Sin objetivo') },
        { id: 'registros', encabezado: 'Registros', alinear: 'fin', valor: k => k.registros },
        ...baja<KpiEliminado>(),
        {
            id: 'acciones', encabezado: 'Acciones', ordenable: false, exportable: false, ocultable: false, alinear: 'fin', fija: 'fin',
            celda: k => (
                <Button size="sm" variant="secondary" icon={<ArchiveRestore />} isLoading={restaurando === k.id}
                    onClick={() => restaurar('kpi', k.id, k.codigoKpi, `Vuelve${k.okr ? ` al objetivo ${k.okr.codigoOkr}` : ' a Indicadores'} ${k.registros === 0 ? '' : k.registros === 1 ? ' con su registro' : ` con sus ${k.registros} registros`}.`)}>
                    Restaurar
                </Button>
            ),
        },
    ];

    return (
        <div className="space-y-5">
            <section className="space-y-2" aria-labelledby="okr-eliminados">
                <h2 id="okr-eliminados" className="text-sm font-semibold text-foreground">Objetivos</h2>
                <DataTable
                    etiqueta="Objetivos dados de baja"
                    datos={okrs}
                    columnas={columnasOkr}
                    idFila={o => o.id}
                    unidad={['objetivo', 'objetivos']}
                    ordenInicial={{ id: 'fecha', desc: true }}
                    cargando={cargando}
                    error={error}
                    onReintentar={cargar}
                    vacio={<EmptyState compact title="No hay objetivos dados de baja" />}
                />
            </section>
            <section className="space-y-2" aria-labelledby="kpi-eliminados">
                <h2 id="kpi-eliminados" className="text-sm font-semibold text-foreground">Indicadores eliminados por separado</h2>
                <DataTable
                    etiqueta="Indicadores dados de baja"
                    datos={kpis}
                    columnas={columnasKpi}
                    idFila={k => k.id}
                    unidad={['indicador', 'indicadores']}
                    ordenInicial={{ id: 'fecha', desc: true }}
                    cargando={cargando}
                    error={error}
                    onReintentar={cargar}
                    vacio={<EmptyState compact title="No hay indicadores dados de baja por separado" />}
                />
            </section>
            {dialogo}
        </div>
    );
}
