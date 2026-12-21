'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Code2, Pencil, Play } from 'lucide-react';
import { Button, Drawer, Tabs } from '@/components/ui';
import { claveProgramacion, textoUsos, haceCuanto } from '@/lib/datos/listadoDatasets';
import { ListaEjecuciones } from './ListaEjecuciones';
import { DetalleEjecucion } from './DetalleEjecucion';
import { SuscriptoresDataset } from './SuscriptoresDataset';
import { EstadoDatasetCelda } from './Distintivos';
import type { DatasetFila, Operador } from './tipos';

type Pestana = 'ejecuciones' | 'avisos';

/** Panel lateral de un dataset: historial de ejecuciones (con el detalle de cada una) y avisos de falla. */
export function PanelDataset({
    dataset,
    ejecucionInicial,
    usuarioId,
    puedeGestionar,
    operadores,
    ejecutando,
    version,
    onCerrar,
    onEjecutar,
    onEditar,
    onCambio,
}: {
    dataset: DatasetFila | null;
    ejecucionInicial?: string | null;
    usuarioId: string;
    puedeGestionar: boolean;
    operadores: Operador[];
    ejecutando: boolean;
    version: number;
    onCerrar: () => void;
    onEjecutar: (ds: DatasetFila) => void;
    onEditar: (ds: DatasetFila) => void;
    onCambio: () => void;
}) {
    const [pestana, setPestana] = useState<Pestana>('ejecuciones');
    const [ejecucion, setEjecucion] = useState<string | null>(ejecucionInicial ?? null);

    // Al cambiar de dataset se vuelve al historial (o a la ejecución pedida por la URL).
    useEffect(() => {
        setEjecucion(ejecucionInicial ?? null);
        setPestana('ejecuciones');
    }, [dataset?.id, ejecucionInicial]);

    const usos = dataset ? textoUsos(dataset._count) : '';

    return (
        <Drawer
            isOpen={!!dataset}
            onClose={onCerrar}
            size="lg"
            title={dataset ? `${dataset.codigoDataset} · ${dataset.nombre}` : ''}
            subtitle={dataset ? [dataset.categoria?.nombre ?? 'Sin categoría', dataset.programacion, dataset.responsable?.nombreCompleto].filter(Boolean).join(' · ') : ''}
            actions={dataset && (
                <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="sm" icon={puedeGestionar ? <Pencil /> : <Code2 />} onClick={() => onEditar(dataset)}>
                        {puedeGestionar ? 'Editar' : 'Ver consulta'}
                    </Button>
                    <Button variant="primary" size="sm" icon={<Play />} isLoading={ejecutando} disabled={ejecutando || !dataset.habilitado} onClick={() => onEjecutar(dataset)}>
                        Ejecutar
                    </Button>
                </div>
            )}
        >
            {dataset && (
                <div className="flex flex-col gap-4 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
                        <EstadoDatasetCelda dataset={dataset} />
                        {dataset.ultima && <span>Última ejecución {haceCuanto(dataset.ultima.fechaEjecucion)}</span>}
                        <span title={dataset.programacionTexto}>
                            {claveProgramacion(dataset) === 'programada' && dataset.proximaEjecucion
                                ? `${dataset.programacionTexto} · próxima ${haceCuanto(dataset.proximaEjecucion)}`
                                : claveProgramacion(dataset) === 'pausada'
                                    ? `${dataset.programacionTexto} · pausada`
                                    : 'Sin programación'}
                        </span>
                        <span>{usos ? `Lo usan ${usos}` : 'Ningún KPI ni gráfico lo usa'}</span>
                    </div>
                    {dataset.descripcion && <p className="text-[13px] text-foreground">{dataset.descripcion}</p>}

                    {ejecucion ? (
                        <div className="flex flex-col gap-3">
                            <button type="button" onClick={() => setEjecucion(null)} className="btn btn-ghost btn-sm self-start -ml-2">
                                <ArrowLeft aria-hidden="true" /> Ejecuciones
                            </button>
                            <DetalleEjecucion datasetId={dataset.id} ejecucionId={ejecucion} />
                        </div>
                    ) : (
                        <>
                            <Tabs
                                label="Secciones del dataset"
                                value={pestana}
                                onChange={id => setPestana(id as Pestana)}
                                tabs={[
                                    { id: 'ejecuciones', label: 'Ejecuciones', count: dataset._count.historico },
                                    { id: 'avisos', label: 'Avisos de falla' },
                                ]}
                            />
                            {pestana === 'ejecuciones' ? (
                                <ListaEjecuciones datasetId={dataset.id} onAbrir={e => setEjecucion(e.id)} version={version} />
                            ) : (
                                <SuscriptoresDataset
                                    dataset={dataset}
                                    usuarioId={usuarioId}
                                    puedeGestionar={puedeGestionar}
                                    operadores={operadores}
                                    onCambio={onCambio}
                                />
                            )}
                        </>
                    )}
                </div>
            )}
        </Drawer>
    );
}

export default PanelDataset;
