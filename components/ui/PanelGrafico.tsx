'use client';

import React, { useEffect, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { BarChart3, CircleHelp, ImageDown, Maximize2, MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useTemaGraficos } from '@/lib/graficos/useTemaGraficos';
import { EmptyState, ErrorState, Skeleton } from './States';
import { Tooltip } from './Tooltip';

const ALTOS = { S: 180, M: 240, L: 320 } as const;

export type AltoGrafico = keyof typeof ALTOS;

function nombreImagen(titulo: string) {
    const base = titulo
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    return `${base || 'grafico'}.png`;
}

/**
 * Panel de un gráfico (tablero): título de 13 px, ayuda, menú (descargar imagen, ver detalle)
 * y alto fijo S 180 / M 240 / L 320 px. Con `opcion` dibuja un gráfico de ECharts con el tema
 * del sistema; con `children`, muestra ese contenido (una tabla chica, un valor).
 */
export function PanelGrafico({
    titulo,
    subtitulo,
    ayuda,
    alto = 'M',
    opcion,
    children,
    cargando = false,
    error,
    onReintentar,
    vacio = false,
    mensajeVacio = 'No hay datos para el período elegido.',
    onDetalle,
    acciones,
    onEvents,
    className,
}: {
    titulo: string;
    subtitulo?: React.ReactNode;
    ayuda?: string;
    alto?: AltoGrafico;
    /** Opción de ECharts. No hace falta tema, colores ni animación: los pone el tema. */
    opcion?: Record<string, any>;
    children?: React.ReactNode;
    cargando?: boolean;
    error?: string | null;
    onReintentar?: () => void;
    vacio?: boolean;
    mensajeVacio?: React.ReactNode;
    /** "Ver detalle" en el menú (p. ej. abrir la lista filtrada). */
    onDetalle?: () => void;
    /** Controles a la derecha del título (un selector de período, por ejemplo). */
    acciones?: React.ReactNode;
    onEvents?: Record<string, (params: any) => void>;
    className?: string;
}) {
    const tema = useTemaGraficos();
    const grafico = useRef<ReactECharts>(null);
    const [menu, setMenu] = useState(false);
    const raizMenu = useRef<HTMLDivElement>(null);
    const alturaPx = ALTOS[alto];

    useEffect(() => {
        if (!menu) return;
        const fuera = (e: MouseEvent) => {
            if (raizMenu.current && !raizMenu.current.contains(e.target as Node)) setMenu(false);
        };
        const tecla = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setMenu(false);
        };
        document.addEventListener('mousedown', fuera);
        document.addEventListener('keydown', tecla);
        return () => {
            document.removeEventListener('mousedown', fuera);
            document.removeEventListener('keydown', tecla);
        };
    }, [menu]);

    const conGrafico = !!opcion && !cargando && !error && !vacio;

    const descargarImagen = () => {
        setMenu(false);
        const instancia = grafico.current?.getEchartsInstance();
        if (!instancia) return;
        const fondo = getComputedStyle(document.documentElement).getPropertyValue('--card').trim();
        const url = instancia.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: fondo ? `rgb(${fondo.split(/\s+/).join(',')})` : '#fff' });
        const a = document.createElement('a');
        a.href = url;
        a.download = nombreImagen(titulo);
        a.click();
    };

    const hayMenu = conGrafico || !!onDetalle;

    let cuerpo: React.ReactNode;
    if (error) {
        cuerpo = <ErrorState className="h-full py-0" description={error} onRetry={onReintentar} />;
    } else if (cargando) {
        cuerpo = <Skeleton className="w-full h-full rounded-lg" />;
    } else if (vacio) {
        cuerpo = <EmptyState compact className="h-full py-0" icon={<BarChart3 />} title="Sin datos" description={mensajeVacio} />;
    } else if (opcion) {
        cuerpo = (
            <ReactECharts
                ref={grafico}
                option={opcion}
                theme={tema}
                notMerge
                lazyUpdate
                onEvents={onEvents}
                style={{ height: alturaPx, width: '100%' }}
                opts={{ renderer: 'canvas' }}
            />
        );
    } else {
        cuerpo = children;
    }

    return (
        <section className={cn('surface flex flex-col min-w-0', className)} aria-label={titulo}>
            <header className="flex items-start gap-2 px-3.5 pt-3 pb-1 min-h-[40px]">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                        <h3 className="text-[13px] font-semibold text-foreground truncate">{titulo}</h3>
                        {ayuda && (
                            <Tooltip content={ayuda}>
                                <button type="button" className="btn-icon-inline text-muted-foreground hover:text-foreground" aria-label={`Qué muestra: ${ayuda}`}>
                                    <CircleHelp className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        )}
                    </div>
                    {subtitulo && <p className="text-xs text-muted-foreground truncate">{subtitulo}</p>}
                </div>
                {acciones}
                {hayMenu && (
                    <div className="relative" ref={raizMenu}>
                        <button
                            type="button"
                            onClick={() => setMenu(m => !m)}
                            aria-expanded={menu}
                            aria-haspopup="menu"
                            className="btn btn-ghost btn-icon btn-sm btn-icon-inline -mr-1.5 -mt-0.5"
                            aria-label={`Opciones de ${titulo}`}
                        >
                            <MoreHorizontal aria-hidden="true" />
                        </button>
                        {menu && (
                            <div role="menu" className="absolute right-0 z-50 mt-1 w-48 rounded-xl border border-border bg-popover p-1 shadow-xl animate-in fade-in duration-150">
                                {onDetalle && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => { setMenu(false); onDetalle(); }}
                                        className="flex w-full items-center gap-2 h-8 px-2 rounded-lg text-[13px] text-foreground hover:bg-slate-100 dark:hover:bg-slate-700/60"
                                    >
                                        <Maximize2 className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                                        Ver detalle
                                    </button>
                                )}
                                {conGrafico && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={descargarImagen}
                                        className="flex w-full items-center gap-2 h-8 px-2 rounded-lg text-[13px] text-foreground hover:bg-slate-100 dark:hover:bg-slate-700/60"
                                    >
                                        <ImageDown className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                                        Descargar imagen
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </header>
            <div className="px-2 pb-2 flex-1" style={{ minHeight: alturaPx }}>
                <div className="h-full" style={{ height: opcion || cargando || error || vacio ? alturaPx : undefined }}>
                    {cuerpo}
                </div>
            </div>
        </section>
    );
}

export default PanelGrafico;
