import React from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import { geometriaSparkline } from '@/lib/graficos/sparkline';
import {
    CUMPLIMIENTO,
    normalizarCumplimiento,
    tonoAvance,
    tonoVariacion,
    type Cumplimiento,
    type SentidoVariacion,
    type TonoEstado,
    porcentajeEntero,
} from '@/lib/indicadores/estados';
import { Badge } from './Badge';

export type { Cumplimiento, SentidoVariacion, TonoEstado };

// Clases literales por tono (Tailwind solo emite clases escritas tal cual).
const TEXTO: Record<TonoEstado, string> = {
    success: 'text-success-700 dark:text-success-300',
    warning: 'text-warning-700 dark:text-warning-300',
    danger: 'text-danger-700 dark:text-danger-300',
    info: 'text-info-700 dark:text-info-300',
    neutral: 'text-slate-500 dark:text-slate-400',
};
const PUNTO: Record<TonoEstado, string> = {
    success: 'bg-success-500',
    warning: 'bg-warning-500',
    danger: 'bg-danger-500',
    info: 'bg-info-500',
    neutral: 'bg-slate-400',
};
const TRAZO: Record<TonoEstado, string> = {
    success: 'text-success-600 dark:text-success-400',
    warning: 'text-warning-600 dark:text-warning-400',
    danger: 'text-danger-600 dark:text-danger-400',
    info: 'text-info-600 dark:text-info-400',
    neutral: 'text-slate-500 dark:text-slate-400',
};

/**
 * Estado de cumplimiento de un indicador u objetivo. Acepta los valores que ya guarda la base
 * ("En Riesgo", "Verde"…). `variante="punto"` es la forma compacta para celdas de tabla.
 */
export function EstadoCumplimiento({
    estado,
    variante = 'insignia',
    className,
}: {
    estado: Cumplimiento | string | null | undefined;
    variante?: 'insignia' | 'punto';
    className?: string;
}) {
    const e = CUMPLIMIENTO[normalizarCumplimiento(estado)];
    if (variante === 'punto') {
        return (
            <span className={cn('inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap', TEXTO[e.tono], className)}>
                <span className={cn('w-2 h-2 rounded-full shrink-0', PUNTO[e.tono])} aria-hidden="true" />
                {e.texto}
            </span>
        );
    }
    return (
        <Badge tone={e.tono} dot className={className}>
            {e.texto}
        </Badge>
    );
}

/** Tendencia de pocos valores (6–12) en 64×20 px, con línea de objetivo punteada. SVG puro. */
export function Sparkline({
    valores,
    objetivo,
    tono = 'info',
    ancho = 64,
    alto = 20,
    etiqueta,
    className,
}: {
    valores: Array<number | null | undefined>;
    objetivo?: number | null;
    tono?: TonoEstado;
    ancho?: number;
    alto?: number;
    /** Descripción para lectores de pantalla; por defecto, primer y último valor. */
    etiqueta?: string;
    className?: string;
}) {
    const g = geometriaSparkline(valores, ancho, alto, { objetivo });
    const numeros = valores.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const descripcion =
        etiqueta ??
        (numeros.length === 0
            ? 'Sin datos de tendencia'
            : `Tendencia de ${numeros.length} valores, de ${numeros[0].toLocaleString('es-AR')} a ${numeros[numeros.length - 1].toLocaleString('es-AR')}`);
    return (
        <svg width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={descripcion} className={cn('shrink-0 overflow-visible', TRAZO[tono], className)}>
            {g.objetivoY !== null && (
                <line x1={0} x2={ancho} y1={g.objetivoY} y2={g.objetivoY} className="stroke-slate-300 dark:stroke-slate-600" strokeWidth={1} strokeDasharray="2 2" />
            )}
            {g.ruta && <path d={g.ruta} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />}
            {g.ultimo && <circle cx={g.ultimo.x} cy={g.ultimo.y} r={2} fill="currentColor" />}
        </svg>
    );
}

/** Barra de avance de 4 px con el porcentaje. El tono sale del estado o, si no hay, del porcentaje. */
export function BarraAvance({
    porcentaje,
    estado,
    tono,
    mostrarPorcentaje = true,
    etiqueta = 'Avance',
    className,
}: {
    porcentaje: number | null | undefined;
    estado?: Cumplimiento | string | null;
    tono?: TonoEstado;
    mostrarPorcentaje?: boolean;
    etiqueta?: string;
    className?: string;
}) {
    const valido = typeof porcentaje === 'number' && Number.isFinite(porcentaje);
    const ancho = valido ? Math.max(0, Math.min(100, porcentaje as number)) : 0;
    const t: TonoEstado = tono ?? (estado ? CUMPLIMIENTO[normalizarCumplimiento(estado)].tono : tonoAvance(porcentaje));
    const texto = valido ? `${porcentajeEntero(porcentaje as number)} %` : 'Sin datos';
    return (
        <div className={cn('flex items-center gap-2 min-w-[96px]', className)}>
            <div
                className="relative h-1 flex-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
                role="progressbar"
                aria-label={etiqueta}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={valido ? porcentajeEntero(porcentaje as number) : undefined}
                aria-valuetext={texto}
            >
                <div className={cn('absolute inset-y-0 left-0 rounded-full', PUNTO[t])} style={{ width: `${ancho}%` }} />
            </div>
            {mostrarPorcentaje && (
                <span className="w-10 text-right text-xs tabular-nums text-foreground">{valido ? texto : '—'}</span>
            )}
        </div>
    );
}

/**
 * Indicador de cabecera de tablero (64 px): rótulo, valor, variación contra el período anterior
 * (verde o rojo según el sentido del dato) y, opcionalmente, la tendencia.
 */
export function IndicadorCabecera({
    rotulo,
    valor,
    unidad,
    variacion,
    sentido = 'mayor',
    textoVariacion,
    detalle,
    tendencia,
    objetivo,
    estado,
    onClick,
    className,
}: {
    rotulo: React.ReactNode;
    valor: React.ReactNode;
    unidad?: React.ReactNode;
    /** Diferencia contra el período anterior (en la unidad que corresponda). */
    variacion?: number | null;
    sentido?: SentidoVariacion;
    /** Texto de la variación ("+3 vs. oct."); por defecto, el número con signo. */
    textoVariacion?: React.ReactNode;
    /** Texto secundario bajo el valor ("de 42 indicadores"). */
    detalle?: React.ReactNode;
    tendencia?: Array<number | null | undefined>;
    objetivo?: number | null;
    /** Color del valor por estado; sin estado, el valor va en el color de texto. */
    estado?: Cumplimiento | string | null;
    /** Si está, el indicador es un botón (p. ej. filtra la tabla de abajo). */
    onClick?: () => void;
    className?: string;
}) {
    const tonoVar = tonoVariacion(variacion, sentido);
    const tonoValor = estado ? CUMPLIMIENTO[normalizarCumplimiento(estado)].tono : null;
    const Flecha = !variacion ? ArrowRight : variacion > 0 ? ArrowUpRight : ArrowDownRight;
    const contenido = (
        <>
            <div className="min-w-0 flex-1">
                <div className="text-caption font-medium text-slate-500 dark:text-slate-400 truncate">{rotulo}</div>
                <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className={cn('shrink-0 text-xl leading-7 font-semibold tabular-nums tracking-tight', tonoValor ? TEXTO[tonoValor] : 'text-foreground')}>{valor}</span>
                    {unidad && <span className="text-xs text-muted-foreground truncate min-w-0">{unidad}</span>}
                    {variacion !== undefined && variacion !== null && (
                        <span className={cn('shrink-0 inline-flex items-center gap-0.5 text-xs tabular-nums whitespace-nowrap', TEXTO[tonoVar])}>
                            <Flecha className="w-3 h-3" aria-hidden="true" />
                            {textoVariacion ?? `${variacion > 0 ? '+' : ''}${variacion.toLocaleString('es-AR', { maximumFractionDigits: 1 })}`}
                        </span>
                    )}
                    {detalle && <span className="text-xs text-muted-foreground truncate min-w-0">{detalle}</span>}
                </div>
            </div>
            {tendencia && tendencia.length > 1 && <Sparkline valores={tendencia} objetivo={objetivo} tono={tonoValor ?? 'info'} className="max-sm:hidden" />}
        </>
    );
    const base = 'surface flex items-center gap-3 h-16 px-3.5 text-left w-full';
    if (onClick) {
        return (
            <button type="button" onClick={onClick} className={cn(base, 'transition-colors hover:border-slate-300 dark:hover:border-slate-600', className)}>
                {contenido}
            </button>
        );
    }
    return <div className={cn(base, className)}>{contenido}</div>;
}
