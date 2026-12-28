'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderKanban } from 'lucide-react';
import { Badge, Button, DataTable, EmptyState, FilterBar, useConfirmar, useFiltros, useSeleccion, type ColumnaTabla, type DefinicionFiltro } from '@/components/ui';
import { showToast } from '@/components/Toast';
import { api, fechaCorta, pesos } from '@/components/presupuestosServicio/cliente';
import AsignarFacturaDialog from '@/components/costos/facturas/AsignarFacturaDialog';
import { useAcceso } from '@/lib/store/useAccessStore';
import { coincideBusqueda, coincideFiltro, opcionesDesde } from '@/lib/tablas/filtrar';
import { ESTADOS_ASIGNACION, ESTADO_ASIGNACION_INFO } from '@/lib/costos/facturas';
import type { FacturaResumen } from '@/lib/costos/facturasServer';

const destinos = (f: FacturaResumen) => Array.from(new Set(f.lineas.map((l) => l.proyecto ?? 'Gasto general')));

/** A qué proyecto corresponde cada factura. Empieza por las que faltan asignar. */
export default function GastosProyectos() {
    const { puede } = useAcceso();
    const edita = puede('costos.cargar');
    const filtros = useFiltros('gastos-proyectos', { estado: ['sin_asignar', 'parcial'] });
    const { busqueda, valores } = filtros;
    const seleccion = useSeleccion();
    const [facturas, setFacturas] = useState<FacturaResumen[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [abierta, setAbierta] = useState<string | null>(null);
    const [marcando, setMarcando] = useState(false);
    const [confirmar, dialogo] = useConfirmar();

    const cargar = useCallback(() => {
        setError(null);
        return api<{ facturas: FacturaResumen[] }>('/api/costos/facturas').then((d) => setFacturas(d.facturas)).catch((e) => setError(e.message));
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const todas = useMemo(() => facturas ?? [], [facturas]);
    const filas = useMemo(() => todas.filter((f) =>
        coincideBusqueda(busqueda, [f.numero, f.proveedor, f.descripcion, f.codigoGasto, ...f.lineas.map((l) => l.proyecto)])
        && coincideFiltro(valores.estado, f.estado)
        && coincideFiltro(valores.codigo, f.codigoGasto ?? '')
    ), [todas, busqueda, valores]);

    const definiciones: DefinicionFiltro[] = useMemo(() => [
        { id: 'estado', etiqueta: 'Estado', opciones: ESTADOS_ASIGNACION.map((e) => ({ valor: e, etiqueta: ESTADO_ASIGNACION_INFO[e].label, cantidad: todas.filter((f) => f.estado === e).length })) },
        { id: 'codigo', etiqueta: 'Código de gasto', opciones: opcionesDesde(todas, (f) => f.codigoGasto ?? '', (v) => v || 'Sin código') },
    ], [todas]);

    const marcarGenerales = async () => {
        const elegidas = todas.filter((f) => seleccion.ids.has(f.id) && f.estado === 'sin_asignar');
        const n = elegidas.length;
        if (!n) return;
        if (!(await confirmar({ title: 'Marcar como gasto general', message: `${n === 1 ? 'La factura no es' : `Las ${n} facturas no son`} de ningún proyecto y ${n === 1 ? 'deja' : 'dejan'} de figurar como pendiente${n === 1 ? '' : 's'}. Se puede cambiar después.`, confirmLabel: 'Marcar', tone: 'primary' }))) return;
        setMarcando(true);
        const fallas: string[] = [];
        for (const f of elegidas) {
            try {
                await api(`/api/costos/facturas/${f.id}`, { method: 'PUT', json: { lineas: [{ modo: 'general', importe: f.neto }] } });
            } catch (e: any) {
                fallas.push(`${f.numero}: ${e.message}`);
            }
        }
        seleccion.limpiar();
        await cargar();
        setMarcando(false);
        if (fallas.length) showToast(`No se pudieron marcar ${fallas.length}. ${fallas[0]}`, 'error');
        else showToast(n === 1 ? 'Factura marcada como gasto general' : `${n} facturas marcadas como gasto general`, 'success');
    };

    const columnas: ColumnaTabla<FacturaResumen>[] = useMemo(() => [
        {
            id: 'proveedor', encabezado: 'Factura', ocultable: false, valor: (f) => f.proveedor,
            celda: (f) => <span className="block min-w-0 max-w-[180px] sm:max-w-[280px]"><span className="block truncate" title={f.proveedor}>{f.proveedor}</span><span className="block truncate text-xs text-muted-foreground">{f.numero}</span><span className="block text-xs tabular-nums sm:hidden">{f.notaDeCredito && '-'}{pesos(f.neto)}</span></span>,
        },
        {
            id: 'estado', encabezado: 'Asignación', valor: (f) => ESTADO_ASIGNACION_INFO[f.estado].label,
            celda: (f) => {
                const d = f.estado === 'general' ? [] : destinos(f);
                return <span className="block max-w-[260px]"><Badge tone={ESTADO_ASIGNACION_INFO[f.estado].tono}>{ESTADO_ASIGNACION_INFO[f.estado].label}</Badge>{d.length > 0 && <span className="mt-0.5 block truncate text-xs text-muted-foreground" title={d.join(', ')}>{d.join(', ')}</span>}</span>;
            },
        },
        { id: 'fecha', encabezado: 'Fecha', valor: (f) => f.fecha, celda: (f) => <span className="whitespace-nowrap">{fechaCorta(f.fecha)}</span> },
        { id: 'neto', encabezado: 'Sin IVA', alinear: 'fin', ayuda: 'Lo que cuesta: el total sin el IVA ni las percepciones. En las facturas B y C el IVA no se recupera y cuenta.', valor: (f) => (f.notaDeCredito ? -f.neto : f.neto), celda: (f) => <span className="whitespace-nowrap tabular-nums">{f.notaDeCredito && '-'}{pesos(f.neto)}</span> },
        { id: 'resto', encabezado: 'Falta asignar', alinear: 'fin', valor: (f) => Math.max(0, f.neto - f.asignado), celda: (f) => (f.neto - f.asignado > 1 ? <span className="whitespace-nowrap tabular-nums">{pesos(f.neto - f.asignado)}</span> : <span className="text-muted-foreground">—</span>) },
        { id: 'codigo', encabezado: 'Código de gasto', valor: (f) => f.codigoGasto },
        ...(edita ? [{ id: 'accion', encabezado: 'Acciones', fija: 'fin' as const, ocultable: false, celda: (f: FacturaResumen) => <Button variant="secondary" size="sm" onClick={() => setAbierta(f.id)} aria-label={`${f.lineas.length ? 'Cambiar' : 'Asignar'} ${f.numero} de ${f.proveedor}`}>{f.lineas.length ? 'Cambiar' : 'Asignar'}</Button> }] : []),
    ], [edita]);

    return (
        <div className="space-y-3 p-4">
            <FilterBar busqueda={busqueda} onBusqueda={filtros.setBusqueda} placeholder="Buscar proveedor, número o proyecto…" filtros={definiciones} valores={valores} onCambio={filtros.setValor} onLimpiar={filtros.limpiar} />
            <DataTable
                etiqueta="Facturas y su proyecto"
                datos={filas}
                columnas={columnas}
                idFila={(f) => f.id}
                nombreFila={(f) => `${f.numero} de ${f.proveedor}`}
                unidad={['factura', 'facturas']}
                genero="f"
                claveVista="gastos-proyectos"
                ordenInicial={{ id: 'fecha', desc: true }}
                cargando={!facturas && !error}
                error={error}
                onReintentar={cargar}
                onFila={edita ? (f) => setAbierta(f.id) : undefined}
                seleccion={edita ? seleccion : undefined}
                seleccionable={(f) => f.estado === 'sin_asignar'}
                motivoNoSeleccionable={() => 'Ya tiene una asignación'}
                accionesSeleccion={<Button variant="secondary" size="sm" isLoading={marcando} onClick={marcarGenerales}>Marcar como gasto general</Button>}
                vacio={todas.length > 0 && !busqueda && filas.length === 0
                    ? <EmptyState icon={<FolderKanban />} title="No hay facturas con esos filtros" description="Si filtrás por Sin asignar y no aparece ninguna, están todas asignadas." action={<Button variant="secondary" onClick={filtros.limpiar}>Ver todas</Button>} />
                    : undefined}
            />
            {abierta && <AsignarFacturaDialog facturaId={abierta} onClose={() => setAbierta(null)} onGuardado={() => { setAbierta(null); cargar(); }} />}
            {dialogo}
        </div>
    );
}
