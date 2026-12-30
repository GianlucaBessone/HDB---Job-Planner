'use client';

/**
 * Programación de un dataset: manual o programada (una vez, cada N horas, diaria, semanal, mensual), con horas,
 * vigencia, zona horaria y la opción de pausarla. Muestra la programación en palabras y las próximas ejecuciones,
 * calculadas con el mismo motor que usa el cron (`lib/datos/programacion.ts`).
 */
import { useMemo, useRef } from 'react';
import { useFeriados } from '@/lib/store/useFeriadosStore';
import { CalendarClock, Plus, X } from 'lucide-react';
import { Select, SegmentedControl, Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import {
    DIAS_HABILES,
    DIAS_SEMANA,
    ETIQUETA_DIA,
    NOMBRE_ORDINAL,
    ZONAS_HORARIAS,
    describirProgramacionLarga,
    errorProgramacion,
    nombreZona,
    programacionInicial,
    proximasEjecuciones,
    type Dia,
    type Ordinal,
    type Programacion,
    type ReglaMensual,
    type TipoProgramacion,
} from '@/lib/datos/programacion';
import { ZONA_HORARIA_PREDETERMINADA, formatoISO, partesLocales, zonaValida } from '@/lib/datos/zonaHoraria';
import { formatInTimeZone } from 'date-fns-tz';
import { es } from 'date-fns/locale';

export interface ValorProgramacion {
    programacion: Programacion | null;
    activa: boolean;
    zonaHoraria: string;
}

interface Props {
    valor: ValorProgramacion;
    onChange: (valor: ValorProgramacion) => void;
    soloLectura?: boolean;
}

const TIPOS: { value: TipoProgramacion; label: string }[] = [
    { value: 'una_vez', label: 'Una vez' },
    { value: 'cada_horas', label: 'Cada N horas' },
    { value: 'diaria', label: 'Diaria' },
    { value: 'semanal', label: 'Semanal' },
    { value: 'mensual', label: 'Mensual' },
];

const NOMBRE_DIA_LARGO: Record<Dia, string> = {
    lun: 'lunes', mar: 'martes', mie: 'miércoles', jue: 'jueves', vie: 'viernes', sab: 'sábado', dom: 'domingo',
};

function hoyEn(zona: string): string {
    const p = partesLocales(new Date(), zona);
    return formatoISO(p);
}

/** Cambia de tipo conservando lo que se pueda (horas, días, vigencia). */
function convertir(p: Programacion, tipo: TipoProgramacion, zona: string, diasRecordados: Dia[] | null): Programacion {
    const horas = 'horas' in p ? p.horas : p.tipo === 'una_vez' ? [p.hora] : p.tipo === 'cada_horas' ? [p.desde] : ['06:00'];
    const dias = 'dias' in p ? p.dias : diasRecordados ?? [...DIAS_HABILES];
    const vigencia = { inicio: p.inicio ?? null, fin: p.fin ?? null };
    switch (tipo) {
        case 'una_vez': return { tipo, fecha: hoyEn(zona), hora: horas[0] ?? '06:00' };
        case 'cada_horas': return { tipo, cadaHoras: 2, desde: horas[0] ?? '07:00', hasta: null, dias, ...vigencia };
        case 'diaria': return { tipo, horas, soloHabiles: false, ...vigencia };
        case 'semanal': return { tipo, dias, horas, ...vigencia };
        case 'mensual': return { tipo, regla: { modo: 'dia', dia: 1 }, horas, ...vigencia };
    }
}

function ChipsDias({ dias, onChange, soloLectura }: { dias: Dia[]; onChange: (d: Dia[]) => void; soloLectura?: boolean }) {
    const alternar = (d: Dia) => onChange(dias.includes(d) ? dias.filter(x => x !== d) : DIAS_SEMANA.filter(x => x === d || dias.includes(x)));
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <div role="group" aria-label="Días de la semana" className="flex flex-wrap gap-1">
                {DIAS_SEMANA.map(d => {
                    const activo = dias.includes(d);
                    return (
                        <button
                            key={d}
                            type="button"
                            aria-pressed={activo}
                            aria-label={NOMBRE_DIA_LARGO[d]}
                            disabled={soloLectura}
                            onClick={() => alternar(d)}
                            className={cn(
                                'h-8 w-11 rounded-md border text-[13px] font-medium transition-colors disabled:cursor-not-allowed',
                                activo
                                    ? 'border-brand-600 bg-brand-600 text-white dark:border-brand-500 dark:bg-brand-600'
                                    : 'border-border bg-card text-foreground hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            )}
                        >
                            {ETIQUETA_DIA[d]}
                        </button>
                    );
                })}
            </div>
            {!soloLectura && (
                <span className="flex gap-1 text-[12px]">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...DIAS_HABILES])}>Lun a vie</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...DIAS_SEMANA])}>Todos</button>
                </span>
            )}
        </div>
    );
}

function ListaHoras({ horas, onChange, soloLectura }: { horas: string[]; onChange: (h: string[]) => void; soloLectura?: boolean }) {
    const cambiar = (i: number, h: string) => onChange(horas.map((x, j) => (j === i ? h : x)));
    const siguiente = () => {
        const ultima = horas[horas.length - 1] ?? '06:00';
        const [hh, mm] = ultima.split(':').map(Number);
        return `${String(Math.min(23, hh + 1)).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    };
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {horas.map((h, i) => (
                <span key={i} className="inline-flex items-center rounded-md border border-border bg-card">
                    <input
                        type="time"
                        value={h}
                        required
                        disabled={soloLectura}
                        aria-label={`Hora ${i + 1}`}
                        onChange={e => cambiar(i, e.target.value)}
                        className="h-8 w-[104px] rounded-md bg-transparent px-2 text-[13px] tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    {horas.length > 1 && !soloLectura && (
                        <button type="button" aria-label={`Quitar ${h}`} className="btn btn-ghost btn-icon btn-sm btn-icon-inline mr-0.5" onClick={() => onChange(horas.filter((_, j) => j !== i))}>
                            <X aria-hidden="true" />
                        </button>
                    )}
                </span>
            ))}
            {!soloLectura && horas.length < 24 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...horas, siguiente()])}>
                    <Plus aria-hidden="true" /> Otra hora
                </button>
            )}
        </div>
    );
}

function Fila({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
    return (
        <div className="grid gap-1.5 sm:grid-cols-[120px_1fr] sm:items-start">
            <span className="pt-1.5 text-[13px] font-medium text-muted-foreground">{etiqueta}</span>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

export default function EditorProgramacion({ valor, onChange, soloLectura }: Props) {
    const { programacion: p, activa } = valor;
    const zona = zonaValida(valor.zonaHoraria);
    const cambiar = (nueva: Programacion) => onChange({ ...valor, programacion: nueva });
    const error = p ? errorProgramacion(p) : null;

    const feriados = useFeriados();
    const proximas = useMemo(() => {
        if (!p || error) return [];
        try { return proximasEjecuciones(p, zona, new Date(), 5); } catch { return []; }
    }, [p, zona, error, feriados]); // eslint-disable-line react-hooks/exhaustive-deps

    const zonas = ZONAS_HORARIAS.includes(zona) ? ZONAS_HORARIAS : [zona, ...ZONAS_HORARIAS];
    // Los días elegidos se recuerdan al pasar por un tipo que no los usa (p. ej. semanal → mensual → semanal).
    const diasRecordados = useRef<Dia[] | null>(null);
    if (p && 'dias' in p && p.dias.length > 0) diasRecordados.current = p.dias;

    return (
        <div className="flex max-w-3xl flex-col gap-5">
            <Fila etiqueta="Ejecución">
                <SegmentedControl
                    label="Tipo de ejecución"
                    value={p ? 'programada' : 'manual'}
                    onChange={v => !soloLectura && onChange({ ...valor, programacion: v === 'manual' ? null : programacionInicial(), activa: true })}
                    options={[{ value: 'manual', label: 'Manual' }, { value: 'programada', label: 'Programada' }]}
                />
                {!p && <p className="mt-1.5 text-[13px] text-muted-foreground">Se ejecuta solo cuando alguien lo pide, o cuando se actualiza un indicador que lo usa.</p>}
            </Fila>

            {p && (
                <>
                    <Fila etiqueta="Repetir">
                        <SegmentedControl
                            label="Cómo se repite"
                            value={p.tipo}
                            onChange={v => !soloLectura && cambiar(convertir(p, v, zona, diasRecordados.current))}
                            options={TIPOS}
                            className="flex-wrap"
                        />
                    </Fila>

                    {p.tipo === 'una_vez' && (
                        <Fila etiqueta="Fecha y hora">
                            <div className="flex flex-wrap gap-2">
                                <input type="date" aria-label="Fecha" className="input w-auto" disabled={soloLectura} value={p.fecha} onChange={e => cambiar({ ...p, fecha: e.target.value })} />
                                <input type="time" aria-label="Hora" className="input w-[104px] tabular-nums" disabled={soloLectura} value={p.hora} onChange={e => cambiar({ ...p, hora: e.target.value })} />
                            </div>
                        </Fila>
                    )}

                    {p.tipo === 'cada_horas' && (
                        <>
                            <Fila etiqueta="Frecuencia">
                                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                                    <span>Cada</span>
                                    <input
                                        type="number" min={1} max={23} aria-label="Cada cuántas horas" className="input w-16 tabular-nums" disabled={soloLectura}
                                        value={p.cadaHoras}
                                        onChange={e => cambiar({ ...p, cadaHoras: Math.max(1, Math.min(23, Number(e.target.value) || 1)) })}
                                    />
                                    <span>{p.cadaHoras === 1 ? 'hora,' : 'horas,'} desde las</span>
                                    <input type="time" aria-label="Desde" className="input w-[104px] tabular-nums" disabled={soloLectura} value={p.desde} onChange={e => cambiar({ ...p, desde: e.target.value })} />
                                    <span>hasta las</span>
                                    <input type="time" aria-label="Hasta (opcional)" className="input w-[104px] tabular-nums" disabled={soloLectura} value={p.hasta ?? ''} onChange={e => cambiar({ ...p, hasta: e.target.value || null })} />
                                    {!p.hasta && <span className="text-muted-foreground">(hasta el final del día)</span>}
                                </div>
                            </Fila>
                            <Fila etiqueta="Días">
                                <ChipsDias dias={p.dias} onChange={d => cambiar({ ...p, dias: d })} soloLectura={soloLectura} />
                            </Fila>
                        </>
                    )}

                    {p.tipo === 'diaria' && (
                        <>
                            <Fila etiqueta="Días">
                                <SegmentedControl
                                    label="Qué días"
                                    value={p.soloHabiles ? 'habiles' : 'todos'}
                                    onChange={v => !soloLectura && cambiar({ ...p, soloHabiles: v === 'habiles' })}
                                    options={[{ value: 'todos', label: 'Todos los días' }, { value: 'habiles', label: 'De lunes a viernes' }]}
                                />
                            </Fila>
                            <Fila etiqueta="Horario"><ListaHoras horas={p.horas} onChange={h => cambiar({ ...p, horas: h })} soloLectura={soloLectura} /></Fila>
                        </>
                    )}

                    {p.tipo === 'semanal' && (
                        <>
                            <Fila etiqueta="Días"><ChipsDias dias={p.dias} onChange={d => cambiar({ ...p, dias: d })} soloLectura={soloLectura} /></Fila>
                            <Fila etiqueta="Horario"><ListaHoras horas={p.horas} onChange={h => cambiar({ ...p, horas: h })} soloLectura={soloLectura} /></Fila>
                        </>
                    )}

                    {p.tipo === 'mensual' && (
                        <>
                            <Fila etiqueta="Día del mes">
                                <ReglaMensualCampo regla={p.regla} onChange={r => cambiar({ ...p, regla: r })} soloLectura={soloLectura} />
                            </Fila>
                            <Fila etiqueta="Horario"><ListaHoras horas={p.horas} onChange={h => cambiar({ ...p, horas: h })} soloLectura={soloLectura} /></Fila>
                        </>
                    )}

                    {p.tipo !== 'una_vez' && (
                        <Fila etiqueta="Vigencia">
                            <div className="flex flex-wrap items-center gap-2 text-[13px]">
                                <span>Desde</span>
                                <input type="date" aria-label="Fecha de inicio (opcional)" className="input w-auto" disabled={soloLectura} value={p.inicio ?? ''} onChange={e => cambiar({ ...p, inicio: e.target.value || null })} />
                                <span>hasta</span>
                                <input type="date" aria-label="Fecha de fin (opcional)" className="input w-auto" disabled={soloLectura} value={p.fin ?? ''} min={p.inicio ?? undefined} onChange={e => cambiar({ ...p, fin: e.target.value || null })} />
                                <span className="text-muted-foreground">Las dos son opcionales.</span>
                            </div>
                        </Fila>
                    )}

                    <Fila etiqueta="Zona horaria">
                        <Select aria-label="Zona horaria" className="w-full max-w-xs" disabled={soloLectura} value={zona} onChange={e => onChange({ ...valor, zonaHoraria: e.target.value })}>
                            {zonas.map(z => (
                                <option key={z} value={z}>{nombreZona(z)}{z === ZONA_HORARIA_PREDETERMINADA ? '' : ` (${z})`}</option>
                            ))}
                        </Select>
                    </Fila>

                    <Fila etiqueta="Estado">
                        <Switch
                            checked={activa}
                            disabled={soloLectura}
                            onChange={v => onChange({ ...valor, activa: v })}
                            label={activa ? 'Programación activa' : 'Programación pausada'}
                            hint={activa ? 'Pausala para dejar de ejecutarlo sin perder la configuración.' : 'No se ejecuta solo hasta que la actives. Se puede ejecutar a mano.'}
                        />
                    </Fila>

                    <section aria-label="Resumen de la programación" className="rounded-md border border-border bg-surface-sunken px-3.5 py-3 text-[13px]">
                        {error ? (
                            <p className="text-danger-700 dark:text-danger-400" role="alert">{error}</p>
                        ) : (
                            <>
                                <p className="flex items-start gap-2 font-medium text-foreground">
                                    <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    {describirProgramacionLarga(p, zona)}
                                </p>
                                {!activa ? (
                                    <p className="mt-1.5 text-muted-foreground">Pausada: no hay próximas ejecuciones.</p>
                                ) : proximas.length > 0 ? (
                                    <p className="mt-1.5 text-muted-foreground">
                                        Próximas: {proximas.map(f => formatInTimeZone(f, zona, "EEE dd/MM HH:mm", { locale: es })).join(' · ')}
                                    </p>
                                ) : (
                                    <p className="mt-1.5 text-warning-700 dark:text-warning-300">
                                        No tiene ejecuciones futuras: {p.tipo === 'una_vez' ? 'la fecha ya pasó.' : 'revisá la vigencia.'}
                                    </p>
                                )}
                                <p className="mt-1.5 text-[12px] text-muted-foreground">
                                    El servidor revisa las programaciones una vez por hora, apenas pasada la hora en punto: puede empezar hasta una hora después de la indicada.
                                </p>
                            </>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}

function ReglaMensualCampo({ regla, onChange, soloLectura }: { regla: ReglaMensual; onChange: (r: ReglaMensual) => void; soloLectura?: boolean }) {
    return (
        <div className="flex flex-col gap-2 text-[13px]">
            <label className="flex flex-wrap items-center gap-2">
                <input type="radio" name="regla-mensual" disabled={soloLectura} checked={regla.modo === 'dia'} onChange={() => onChange({ modo: 'dia', dia: 1 })} />
                <span>El día</span>
                <select
                    aria-label="Día del mes"
                    className="input w-auto"
                    disabled={soloLectura || regla.modo !== 'dia'}
                    value={regla.modo === 'dia' ? String(regla.dia) : '1'}
                    onChange={e => onChange({ modo: 'dia', dia: e.target.value === 'ultimo' ? 'ultimo' : Number(e.target.value) })}
                >
                    {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                    <option value="ultimo">último</option>
                </select>
                <span>de cada mes</span>
                {regla.modo === 'dia' && typeof regla.dia === 'number' && regla.dia > 28 && (
                    <span className="text-muted-foreground">(en los meses más cortos, el último día)</span>
                )}
            </label>
            <label className="flex flex-wrap items-center gap-2">
                <input type="radio" name="regla-mensual" disabled={soloLectura} checked={regla.modo === 'ordinal'} onChange={() => onChange({ modo: 'ordinal', ordinal: 1, dia: 'lun' })} />
                <span>El</span>
                <select
                    aria-label="Cuál"
                    className="input w-auto"
                    disabled={soloLectura || regla.modo !== 'ordinal'}
                    value={regla.modo === 'ordinal' ? String(regla.ordinal) : '1'}
                    onChange={e => regla.modo === 'ordinal' && onChange({ ...regla, ordinal: (e.target.value === 'ultimo' ? 'ultimo' : Number(e.target.value)) as Ordinal })}
                >
                    {(['1', '2', '3', '4', 'ultimo'] as const).map(o => <option key={o} value={o}>{NOMBRE_ORDINAL[o]}</option>)}
                </select>
                <select
                    aria-label="Día"
                    className="input w-auto"
                    disabled={soloLectura || regla.modo !== 'ordinal'}
                    value={regla.modo === 'ordinal' ? regla.dia : 'lun'}
                    onChange={e => regla.modo === 'ordinal' && onChange({ ...regla, dia: e.target.value as Dia | 'habil' })}
                >
                    <option value="habil">día hábil</option>
                    {DIAS_SEMANA.map(d => <option key={d} value={d}>{NOMBRE_DIA_LARGO[d]}</option>)}
                </select>
                <span>del mes</span>
            </label>
        </div>
    );
}
