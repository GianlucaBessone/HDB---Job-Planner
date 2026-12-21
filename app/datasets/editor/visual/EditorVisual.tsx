'use client';

/**
 * Constructor visual por pasos (definición versión 2): 1 Datos y uniones · 2 Columnas · 3 Filtros · 4 Resumir ·
 * 5 Ordenar y límite. Cada elemento es una ficha compacta: un clic la elige y sus propiedades se editan en el panel
 * derecho (`PropiedadesElemento`); la × la quita. Las uniones se sugieren con las claves foráneas del diccionario.
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, CornerDownRight, GripVertical, Layers, Plus, Sigma, Table2, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
    ETIQUETA_MEDIDA,
    ETIQUETA_UNION,
    agregarUnionSugerida,
    describirDimension,
    describirMedida,
    describirRegla,
    nombresDeSalida,
    resume,
    unionesSugeridas,
    type DefinicionVisualV2,
    type FuncionMedida,
    type GrupoFiltro,
    type ReglaFiltro,
    type UnionVisual,
} from '@/lib/datos/compilador';
import {
    agregarColumnas,
    agregarDimension,
    agregarGrupo,
    agregarMedida,
    agregarOrden,
    agregarRegla,
    agregarUnion,
    alternarConector,
    actualizarOrden,
    conTablaPrincipal,
    dependenciasDeUnion,
    moverColumna,
    quitarElemento,
    quitarFiltro,
    quitarUnion,
} from '@/lib/datos/edicionVisual';
import MenuBuscable, { type GrupoMenu } from './MenuBuscable';
import SelectorCampo from './SelectorCampo';
import { claseFicha, gruposDeCampos, refDe, type Seleccion, type TablaVisual } from './tipos';

type Confirmar = (opciones: { title: string; message: string; confirmLabel?: string; tone?: 'danger' | 'warning' | 'primary' }) => Promise<boolean>;

interface Props {
    def: DefinicionVisualV2;
    onChange: (def: DefinicionVisualV2) => void;
    tablas: TablaVisual[];
    seleccion: Seleccion;
    onSeleccion: (s: Seleccion) => void;
    soloLectura: boolean;
    confirmar: Confirmar;
}

const BOTON_AGREGAR = 'inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 text-[12.5px] text-muted-foreground hover:border-brand-400 hover:text-brand-700 dark:border-slate-600 dark:hover:border-brand-400 dark:hover:text-brand-300 disabled:pointer-events-none disabled:opacity-50 [&>svg]:h-3.5 [&>svg]:w-3.5';

/** Pide confirmación para quitar una unión si arrastra otras uniones o elementos (si no, no pregunta). */
export async function confirmarQuitarUnion(def: DefinicionVisualV2, u: UnionVisual, confirmar: Confirmar): Promise<boolean> {
    const dep = dependenciasDeUnion(def, u.id);
    if (dep.uniones.length === 0 && dep.elementos === 0) return true;
    const partes = [
        dep.uniones.length > 0 && `${dep.uniones.length === 1 ? 'la unión' : 'las uniones'} con ${dep.uniones.join(', ')}`,
        dep.elementos > 0 && `${dep.elementos} ${dep.elementos === 1 ? 'elemento que usa' : 'elementos que usan'} sus columnas`,
    ].filter(Boolean).join(' y ');
    const plural = dep.uniones.length > 0 || dep.elementos > 1;
    return confirmar({ title: `Quitar ${u.tabla} (${u.alias})`, message: `También se ${plural ? 'quitan' : 'quita'} ${partes}.`, confirmLabel: 'Quitar', tone: 'danger' });
}

const minuscula = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** ¿Le falta algo a la regla para compilar? */
export function reglaIncompleta(r: ReglaFiltro): boolean {
    if (!r.ref) return true;
    switch (r.operador) {
        case 'vacio': case 'no_vacio': case 'verdadero': case 'falso': return false;
        case 'entre': return !r.valor?.trim() || !r.valor2?.trim();
        case 'en': case 'no_en': return !(r.valores ?? []).some(v => v.trim());
        default: return !r.valor?.trim();
    }
}

/** Opciones de "Unir tabla": primero las relacionadas por clave foránea, después todas. */
export function menuTablas(def: DefinicionVisualV2, tablas: TablaVisual[], conRelacionadas: boolean): GrupoMenu[] {
    const relacionadas = conRelacionadas ? unionesSugeridas(def, tablas) : [];
    const vistas = new Set<string>();
    const grupoRel: GrupoMenu = {
        id: 'relacionadas',
        titulo: 'Relacionadas',
        opciones: relacionadas.filter(s => !vistas.has(s.tabla) && vistas.add(s.tabla)).map(s => ({
            id: s.tabla,
            texto: s.tabla,
            detalle: s.sentido === 'muchos_a_uno' ? `por ${s.desde.alias}.${s.desde.campo}` : `por ${s.campoHasta}`,
            icono: <Table2 className="text-muted-foreground" aria-hidden="true" />,
        })),
    };
    const todas: GrupoMenu = {
        id: 'todas',
        titulo: conRelacionadas ? 'Todas las tablas' : undefined,
        opciones: tablas.map(t => ({
            id: `${conRelacionadas ? 'todas:' : ''}${t.nombreTabla}`,
            texto: t.nombreTabla,
            detalle: t.cantidadRegistros != null ? t.cantidadRegistros.toLocaleString('es-AR') : undefined,
            titulo: t.descripcion ?? undefined,
            buscar: t.descripcion ?? '',
            icono: <Table2 className="text-muted-foreground" aria-hidden="true" />,
        })),
    };
    return grupoRel.opciones.length > 0 ? [grupoRel, todas] : [todas];
}

export default function EditorVisual({ def, onChange, tablas, seleccion, onSeleccion, soloLectura, confirmar }: Props) {
    const grupos = useMemo(() => gruposDeCampos(def, tablas), [def, tablas]);
    const sugeridas = useMemo(() => unionesSugeridas(def, tablas), [def, tablas]);
    const salidas = useMemo(() => nombresDeSalida(def), [def]);
    const resumiendo = resume(def);
    const [arrastrada, setArrastrada] = useState<number | null>(null);
    const [destino, setDestino] = useState<number | null>(null);

    const elegida = (tipo: string, id?: string) => !!seleccion && seleccion.tipo === tipo && (!id || ('id' in seleccion && seleccion.id === id));
    const tablaDe = (alias: string) => (def.tabla?.alias === alias ? def.tabla.tabla : def.uniones.find(u => u.alias === alias)?.tabla) ?? alias;

    // ── Acciones ───────────────────────────────────────────────────────────
    const elegirTablaPrincipal = async (tabla: string) => {
        if (def.tabla?.tabla === tabla) return;
        const hayAlgo = def.uniones.length + def.columnas.length + def.resumen.medidas.length + def.resumen.dimensiones.length > 0 || def.filtros.reglas.length > 0;
        if (def.tabla && hayAlgo) {
            const ok = await confirmar({
                title: `Empezar desde ${tabla}`,
                message: 'Las uniones, columnas, filtros y el resumen dependen de la tabla de datos: se descartan.',
                confirmLabel: 'Cambiar la tabla',
                tone: 'warning',
            });
            if (!ok) return;
        }
        onChange(conTablaPrincipal(def, tabla));
        onSeleccion({ tipo: 'tabla' });
    };

    const unirTabla = (id: string) => {
        const tabla = id.startsWith('todas:') ? id.slice(6) : id;
        const { def: nueva, union } = agregarUnion(def, tabla, tablas);
        onChange(nueva);
        onSeleccion({ tipo: 'union', id: union.id });
    };

    const pedirQuitarUnion = async (u: UnionVisual) => {
        if (!(await confirmarQuitarUnion(def, u, confirmar))) return;
        onChange(quitarUnion(def, u.id));
        onSeleccion(null);
    };

    const quitar = (accion: () => DefinicionVisualV2, id: string) => {
        onChange(accion());
        if (seleccion && 'id' in seleccion && seleccion.id === id) onSeleccion(null);
    };

    const ctxGrupo: ContextoGrupo = { def, grupos, soloLectura, elegida, onSeleccion, onChange, quitar };

    const sinTabla = !def.tabla;
    // Con más de una tabla, la sugerencia dice desde cuál se une (p.listaPrecioId no es hc.listaPrecioId).
    const varias = def.uniones.length > 0;

    return (
        <ol className="divide-y divide-border" aria-label="Pasos de la consulta">
            {/* 1. Datos y uniones */}
            <Paso numero={1} titulo="Datos" ayuda="La tabla de la que salen las filas y las que se le unen.">
                {sinTabla ? (
                    <>
                        <MenuBuscable
                            grupos={menuTablas(def, tablas, false)}
                            onElegir={elegirTablaPrincipal}
                            etiqueta="Elegir la tabla de datos"
                            placeholder="Buscar tabla…"
                            vacio={tablas.length === 0 ? 'El diccionario está vacío.' : 'Ninguna tabla coincide.'}
                            className={cn(BOTON_AGREGAR, 'border-brand-400 text-brand-700 dark:text-brand-300')}
                            disabled={soloLectura}
                        >
                            <Table2 aria-hidden="true" /> Elegir tabla…
                        </MenuBuscable>
                        <span className="text-[12px] text-muted-foreground">o hacé clic en una tabla del panel de datos</span>
                    </>
                ) : (
                    <div className="flex w-full flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <Ficha soloLectura={soloLectura} activa={elegida('tabla')} elegir={() => onSeleccion({ tipo: 'tabla' })} titulo="Tabla de datos: clic para ver sus propiedades">
                                <Table2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span className="font-medium">{def.tabla!.tabla}</span>
                                <span className="text-muted-foreground">{def.tabla!.alias}</span>
                            </Ficha>
                        </div>
                        {def.uniones.map(u => {
                            const desde = u.condiciones[0]?.desde.alias ?? def.tabla!.alias;
                            return (
                                <div key={u.id} className="flex flex-wrap items-center gap-1.5 pl-3">
                                    <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    <Ficha soloLectura={soloLectura}
                                        activa={elegida('union', u.id)}
                                        alerta={u.condiciones.length === 0}
                                        elegir={() => onSeleccion({ tipo: 'union', id: u.id })}
                                        quitarFicha={() => pedirQuitarUnion(u)}
                                        etiquetaQuitar={`Quitar la unión con ${u.tabla}`}
                                        titulo={u.condiciones.length === 0 ? 'Falta la condición de la unión' : 'Unión: clic para ver sus propiedades'}
                                    >
                                        <span className="font-medium">{u.tabla}</span>
                                        <span className="text-muted-foreground">{u.alias}</span>
                                        <span className="text-muted-foreground">·</span>
                                        <span className="truncate text-muted-foreground">
                                            {u.condiciones.length === 0
                                                ? 'falta la condición'
                                                : `${minuscula(ETIQUETA_UNION[u.tipo](tablaDe(desde), u.tabla))} · ${u.condiciones.map(c => `${c.desde.alias}.${c.desde.campo} = ${c.hasta.alias}.${c.hasta.campo}`).join(' y ')}`}
                                        </span>
                                    </Ficha>
                                </div>
                            );
                        })}
                        {!soloLectura && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <MenuBuscable grupos={menuTablas(def, tablas, true)} onElegir={unirTabla} etiqueta="Unir una tabla" placeholder="Buscar tabla…" className={BOTON_AGREGAR}>
                                    <Plus aria-hidden="true" /> Unir tabla
                                </MenuBuscable>
                                {sugeridas.slice(0, 4).map(s => (
                                    <button
                                        key={`${s.desde.alias}.${s.desde.campo}>${s.tabla}.${s.campoHasta}`}
                                        type="button"
                                        className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12px] text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950/40"
                                        title={`Unir ${s.tabla} por ${s.desde.alias}.${s.desde.campo} = ${s.tabla}.${s.campoHasta}`}
                                        aria-label={`Unir ${s.tabla} por ${s.desde.alias}.${s.desde.campo} = ${s.tabla}.${s.campoHasta}`}
                                        onClick={() => { const r = agregarUnionSugerida(def, s, tablas); onChange(r.def); onSeleccion({ tipo: 'union', id: r.union.id }); }}
                                    >
                                        <Plus className="h-3 w-3" aria-hidden="true" /> {s.tabla}
                                        <span className="text-muted-foreground">({varias ? `${s.desde.alias}.` : ''}{s.sentido === 'muchos_a_uno' ? s.desde.campo : `${s.desde.campo} = ${s.campoHasta}`})</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </Paso>

            {/* 2. Columnas */}
            <Paso numero={2} titulo="Columnas" ayuda="Qué columnas tiene el resultado. Arrastralas para cambiar el orden." deshabilitado={sinTabla}>
                {resumiendo && <span className="w-full text-[12px] text-muted-foreground">Al resumir, el resultado son las agrupaciones y medidas: estas columnas no se usan.</span>}
                {def.columnas.map((c, i) => {
                    const nombre = salidas.find(s => s.id === c.id)?.nombre;
                    return (
                        <span
                            key={c.id}
                            draggable={!soloLectura && !resumiendo}
                            onDragStart={e => { setArrastrada(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.id); }}
                            onDragOver={e => { if (arrastrada !== null) { e.preventDefault(); setDestino(i); } }}
                            onDrop={e => { e.preventDefault(); if (arrastrada !== null) onChange(moverColumna(def, arrastrada, i)); setArrastrada(null); setDestino(null); }}
                            onDragEnd={() => { setArrastrada(null); setDestino(null); }}
                            className={cn('relative inline-flex max-w-full rounded-md', destino === i && arrastrada !== null && arrastrada !== i && 'before:absolute before:inset-y-0 before:w-0.5 before:rounded-full before:bg-brand-500', destino === i && arrastrada !== null && arrastrada !== i && (arrastrada > i ? 'before:-left-1' : 'before:-right-1'), arrastrada === i && 'opacity-50')}
                        >
                            <Ficha soloLectura={soloLectura}
                                activa={elegida('columna', c.id)}
                                apagada={resumiendo}
                                elegir={() => onSeleccion({ tipo: 'columna', id: c.id })}
                                quitarFicha={() => quitar(() => quitarElemento(def, 'columna', c.id), c.id)}
                                etiquetaQuitar={`Quitar la columna ${c.ref.alias}.${c.ref.campo}`}
                                extra={!soloLectura && !resumiendo ? <GripVertical className="ml-0.5 h-3.5 w-3.5 shrink-0 cursor-grab text-slate-400" aria-hidden="true" /> : undefined}
                            >
                                <span className="truncate">{c.ref.alias}.{c.ref.campo}</span>
                                {c.nombre?.trim() && nombre && <span className="truncate text-muted-foreground">→ {nombre}</span>}
                            </Ficha>
                        </span>
                    );
                })}
                {!soloLectura && !sinTabla && (
                    <>
                        <SelectorCampo grupos={grupos} etiqueta="Agregar una columna" className={BOTON_AGREGAR} onElegir={ref => onChange(agregarColumnas(def, [ref]).def)}>
                            <Plus aria-hidden="true" /> Columna
                        </SelectorCampo>
                        <MenuBuscable
                            grupos={[{ id: 'tablas', opciones: grupos.map(g => ({ id: g.alias, texto: `Todas las de ${g.tabla}`, detalle: `${g.campos.length} columnas`, icono: <Layers className="text-muted-foreground" aria-hidden="true" /> })) }]}
                            onElegir={alias => {
                                const g = grupos.find(x => x.alias === alias);
                                if (g) onChange(agregarColumnas(def, g.campos.map(c => refDe(alias, c))).def);
                            }}
                            etiqueta="Agregar todas las columnas de una tabla"
                            sinBusqueda
                            ancho={260}
                            className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12px] text-muted-foreground hover:bg-slate-50 hover:text-foreground dark:hover:bg-slate-800/40"
                        >
                            <Layers className="h-3.5 w-3.5" aria-hidden="true" /> Todas…
                        </MenuBuscable>
                    </>
                )}
                {def.columnas.length === 0 && !resumiendo && !sinTabla && <span className="text-[12px] text-muted-foreground">Elegí al menos una columna (o resumí los datos en el paso 4).</span>}
            </Paso>

            {/* 3. Filtros */}
            <Paso numero={3} titulo="Filtros" ayuda="Qué filas entran. Y: se cumplen todos; O: alcanza con uno." deshabilitado={sinTabla}>
                <VistaGrupo grupo={def.filtros} raiz ctx={ctxGrupo} />
                {def.filtros.reglas.length > 1 && <span className="sr-only">Conector principal: {def.filtros.union}</span>}
                {!soloLectura && !sinTabla && (
                    <>
                        <SelectorCampo grupos={grupos} etiqueta="Agregar un filtro" className={BOTON_AGREGAR}
                            onElegir={ref => { const r = agregarRegla(def, def.filtros.id, ref); onChange(r.def); onSeleccion({ tipo: 'regla', id: r.id }); }}>
                            <Plus aria-hidden="true" /> Filtro
                        </SelectorCampo>
                        {def.filtros.reglas.length > 0 && (
                            <button type="button" className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12px] text-muted-foreground hover:bg-slate-50 hover:text-foreground dark:hover:bg-slate-800/40"
                                title={`Un grupo entre paréntesis, con el conector ${def.filtros.union === 'Y' ? 'O' : 'Y'} adentro`}
                                onClick={() => { const r = agregarGrupo(def, def.filtros.id); onChange(r.def); onSeleccion({ tipo: 'grupo', id: r.id }); }}>
                                <Plus className="h-3 w-3" aria-hidden="true" /> Grupo ({def.filtros.union === 'Y' ? 'O' : 'Y'})
                            </button>
                        )}
                    </>
                )}
                {def.filtros.reglas.length === 0 && !sinTabla && <span className="text-[12px] text-muted-foreground">Sin filtros: entran todas las filas.</span>}
            </Paso>

            {/* 4. Resumir */}
            <Paso numero={4} titulo="Resumir" ayuda="Totales (suma, cantidad, promedio…) por las columnas que elijas." deshabilitado={sinTabla}>
                {def.resumen.medidas.map(m => (
                    <Ficha soloLectura={soloLectura}
                        key={m.id}
                        activa={elegida('medida', m.id)}
                        alerta={m.funcion !== 'contar' && !m.ref}
                        elegir={() => onSeleccion({ tipo: 'medida', id: m.id })}
                        quitarFicha={() => quitar(() => quitarElemento(def, 'medida', m.id), m.id)}
                        etiquetaQuitar={`Quitar la medida ${describirMedida(m)}`}
                        titulo={m.funcion !== 'contar' && !m.ref ? 'Falta elegir la columna' : undefined}
                    >
                        <Sigma className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="truncate">{m.funcion !== 'contar' && !m.ref ? `${ETIQUETA_MEDIDA[m.funcion]} de …` : describirMedida(m)}</span>
                    </Ficha>
                ))}
                {!soloLectura && !sinTabla && (
                    <MenuBuscable
                        grupos={[{ id: 'funciones', opciones: (Object.keys(ETIQUETA_MEDIDA) as FuncionMedida[]).map(f => ({ id: f, texto: ETIQUETA_MEDIDA[f], detalle: f === 'contar' ? undefined : 'de una columna' })) }]}
                        onElegir={f => { const r = agregarMedida(def, f as FuncionMedida); onChange(r.def); onSeleccion({ tipo: 'medida', id: r.id }); }}
                        etiqueta="Agregar una medida"
                        sinBusqueda
                        ancho={240}
                        className={BOTON_AGREGAR}
                    >
                        <Plus aria-hidden="true" /> Medida
                    </MenuBuscable>
                )}
                {(resumiendo || !soloLectura) && !sinTabla && <span className="px-0.5 text-[12px] text-muted-foreground">por</span>}
                {def.resumen.dimensiones.map(d => (
                    <Ficha soloLectura={soloLectura}
                        key={d.id}
                        activa={elegida('dimension', d.id)}
                        elegir={() => onSeleccion({ tipo: 'dimension', id: d.id })}
                        quitarFicha={() => quitar(() => quitarElemento(def, 'dimension', d.id), d.id)}
                        etiquetaQuitar={`Quitar la agrupación ${describirDimension(d)}`}
                    >
                        <span className="truncate">{describirDimension(d)}</span>
                    </Ficha>
                ))}
                {!soloLectura && !sinTabla && (
                    <SelectorCampo grupos={grupos} etiqueta="Agrupar por una columna" className={BOTON_AGREGAR}
                        onElegir={ref => { const r = agregarDimension(def, ref); onChange(r.def); }}>
                        <Plus aria-hidden="true" /> Agrupar por
                    </SelectorCampo>
                )}
                {!resumiendo && !sinTabla && <span className="text-[12px] text-muted-foreground">Sin resumir: una fila por registro.</span>}
                {resumiendo && def.resumen.medidas.length === 0 && <span className="text-[12px] text-muted-foreground">Sin medidas: una fila por cada combinación distinta.</span>}
            </Paso>

            {/* 5. Ordenar y límite */}
            <Paso numero={5} titulo="Ordenar" ayuda="El orden de las filas y cuántas como máximo." deshabilitado={sinTabla}>
                {def.orden.map(o => {
                    const salida = o.salida ? salidas.find(s => s.id === o.salida) : null;
                    const valida = o.salida ? !!salida : !!o.ref && !resumiendo;
                    const texto = salida?.nombre ?? (o.ref ? `${o.ref.alias}.${o.ref.campo}` : 'columna quitada');
                    return (
                        <Ficha soloLectura={soloLectura}
                            key={o.id}
                            activa={elegida('orden', o.id)}
                            apagada={!valida}
                            elegir={() => onSeleccion({ tipo: 'orden', id: o.id })}
                            quitarFicha={() => quitar(() => quitarElemento(def, 'orden', o.id), o.id)}
                            etiquetaQuitar={`Quitar el orden por ${texto}`}
                            titulo={valida ? undefined : 'Esa columna no está en el resultado: este orden no se usa'}
                            extra={
                                <button
                                    type="button"
                                    disabled={soloLectura}
                                    onClick={() => onChange(actualizarOrden(def, o.id, { direccion: o.direccion === 'asc' ? 'desc' : 'asc' }))}
                                    aria-label={o.direccion === 'asc' ? `${texto}: de menor a mayor. Cambiar` : `${texto}: de mayor a menor. Cambiar`}
                                    title={o.direccion === 'asc' ? 'De menor a mayor (clic para invertir)' : 'De mayor a menor (clic para invertir)'}
                                    className="ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-slate-200 hover:text-foreground disabled:cursor-default dark:hover:bg-slate-600"
                                >
                                    {o.direccion === 'asc' ? <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />}
                                </button>
                            }
                        >
                            <span className={cn('truncate', !valida && 'line-through')}>{texto}</span>
                        </Ficha>
                    );
                })}
                {!soloLectura && !sinTabla && (
                    <MenuBuscable
                        grupos={[{ id: 'salidas', opciones: salidas.filter(s => !def.orden.some(o => o.salida === s.id)).map(s => ({ id: s.id, texto: s.nombre, detalle: s.tipo === 'medida' ? 'medida' : s.tipo === 'dimension' ? 'agrupación' : 'columna' })) }]}
                        onElegir={id => onChange(agregarOrden(def, id, salidas.find(s => s.id === id)?.tipo === 'medida' ? 'desc' : 'asc').def)}
                        etiqueta="Ordenar por una columna del resultado"
                        placeholder="Buscar columna…"
                        vacio={salidas.length === 0 ? 'Primero elegí columnas o resumí.' : 'Ya se ordena por todas.'}
                        className={BOTON_AGREGAR}
                    >
                        <Plus aria-hidden="true" /> Orden
                    </MenuBuscable>
                )}
                {!sinTabla && (
                    <label className="ml-auto inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                        Límite
                        <input
                            type="number"
                            min={1}
                            max={50000}
                            value={def.limite ?? ''}
                            disabled={soloLectura}
                            placeholder="Sin límite"
                            onChange={e => {
                                const n = Math.floor(Number(e.target.value));
                                onChange({ ...def, limite: e.target.value === '' || !Number.isFinite(n) || n < 1 ? null : Math.min(n, 50000) });
                            }}
                            className="input h-7 w-24 text-[12.5px] tabular-nums"
                        />
                        <span className="sr-only">filas</span>
                    </label>
                )}
            </Paso>
        </ol>
    );
}

// ── Fichas y filtros (fuera del componente: así no se vuelven a montar en cada cambio y no pierden el foco) ──

interface PropsFicha {
    elegir: () => void;
    activa: boolean;
    soloLectura: boolean;
    apagada?: boolean;
    alerta?: boolean;
    quitarFicha?: () => void;
    etiquetaQuitar?: string;
    children: ReactNode;
    titulo?: string;
    extra?: ReactNode;
}

function Ficha({ elegir, activa, soloLectura, apagada, alerta, quitarFicha, etiquetaQuitar, children, titulo, extra }: PropsFicha) {
    return (
        <span className={cn(claseFicha(activa, apagada), 'pl-0 pr-0.5', alerta && !activa && 'border-warning-400 bg-warning-50 dark:border-warning-600 dark:bg-warning-950/30')}>
            {extra}
            <button type="button" onClick={elegir} title={titulo} className={cn('flex h-full min-w-0 items-center gap-1 truncate', extra ? 'pl-0.5' : 'pl-2', !(quitarFicha && !soloLectura) && 'pr-1.5')}>
                {children}
            </button>
            {quitarFicha && !soloLectura && (
                <button type="button" onClick={quitarFicha} aria-label={etiquetaQuitar} title={etiquetaQuitar} className="btn-icon-inline ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-slate-200 hover:text-foreground dark:hover:bg-slate-600">
                    <X className="h-3 w-3" aria-hidden="true" />
                </button>
            )}
        </span>
    );
}

interface ContextoGrupo {
    def: DefinicionVisualV2;
    grupos: ReturnType<typeof gruposDeCampos>;
    soloLectura: boolean;
    elegida: (tipo: string, id?: string) => boolean;
    onSeleccion: (s: Seleccion) => void;
    onChange: (def: DefinicionVisualV2) => void;
    quitar: (accion: () => DefinicionVisualV2, id: string) => void;
}

function Conector({ grupo, ctx }: { grupo: GrupoFiltro; ctx: ContextoGrupo }) {
    return (
        <button
            type="button"
            disabled={ctx.soloLectura}
            onClick={() => ctx.onChange(alternarConector(ctx.def, grupo.id))}
            title={grupo.union === 'Y' ? 'Se cumplen todas. Clic: alcanza con una (O)' : 'Alcanza con una. Clic: se cumplen todas (Y)'}
            aria-label={grupo.union === 'Y' ? 'Conector Y: cambiar a O' : 'Conector O: cambiar a Y'}
            className={cn(
                'h-5 rounded px-1.5 text-[11px] font-semibold tracking-wide disabled:cursor-default',
                grupo.union === 'Y' ? 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300' : 'bg-info-50 text-info-700 hover:bg-info-100 dark:bg-info-950/40 dark:text-info-300'
            )}
        >
            {grupo.union}
        </button>
    );
}

function VistaGrupo({ grupo, raiz, ctx }: { grupo: GrupoFiltro; raiz?: boolean; ctx: ContextoGrupo }) {
    const { def, grupos, soloLectura, elegida, onSeleccion, onChange, quitar } = ctx;
    const contenido = grupo.reglas.map((r, i) => (
        <Fragment key={r.id}>
            {i > 0 && <Conector grupo={grupo} ctx={ctx} />}
            {r.tipo === 'grupo' ? <VistaGrupo grupo={r} ctx={ctx} /> : (
                <Ficha
                    soloLectura={soloLectura}
                    activa={elegida('regla', r.id)}
                    alerta={reglaIncompleta(r)}
                    elegir={() => onSeleccion({ tipo: 'regla', id: r.id })}
                    quitarFicha={() => quitar(() => quitarFiltro(def, r.id), r.id)}
                    etiquetaQuitar={`Quitar el filtro ${describirRegla(r)}`}
                    titulo={reglaIncompleta(r) ? 'Falta completar el filtro' : undefined}
                >
                    <span className="truncate">{describirRegla(r)}</span>
                </Ficha>
            )}
        </Fragment>
    ));
    if (raiz) return <>{contenido}</>;
    return (
        <span className={cn('inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-dashed px-1.5 py-1', elegida('grupo', grupo.id) ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-950/20' : 'border-slate-300 dark:border-slate-600')}>
            <button type="button" onClick={() => onSeleccion({ tipo: 'grupo', id: grupo.id })} className="text-[12px] font-semibold text-muted-foreground hover:text-foreground" aria-label={`Grupo de filtros (${grupo.union === 'Y' ? 'se cumplen todos' : 'alcanza con uno'})`} title="Grupo de filtros: clic para ver sus propiedades">(</button>
            {contenido}
            {grupo.reglas.length === 0 && <span className="text-[12px] text-muted-foreground">grupo vacío</span>}
            {!soloLectura && (
                <SelectorCampo grupos={grupos} etiqueta="Agregar un filtro a este grupo" className="btn-icon-inline inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-slate-200 hover:text-foreground dark:hover:bg-slate-600"
                    onElegir={ref => { const r = agregarRegla(def, grupo.id, ref); onChange(r.def); onSeleccion({ tipo: 'regla', id: r.id }); }}>
                    <Plus className="h-3 w-3" aria-hidden="true" />
                </SelectorCampo>
            )}
            <span className="text-[12px] font-semibold text-muted-foreground" aria-hidden="true">)</span>
            {!soloLectura && (
                <button type="button" onClick={() => quitar(() => quitarFiltro(def, grupo.id), grupo.id)} aria-label="Quitar el grupo con sus filtros" title="Quitar el grupo con sus filtros" className="btn-icon-inline inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-slate-200 hover:text-foreground dark:hover:bg-slate-600">
                    <X className="h-3 w-3" aria-hidden="true" />
                </button>
            )}
        </span>
    );
}

function Paso({ numero, titulo, ayuda, deshabilitado, children }: { numero: number; titulo: string; ayuda: string; deshabilitado?: boolean; children: ReactNode }) {
    return (
        <li className={cn('grid grid-cols-1 gap-1.5 px-3 py-2.5 sm:grid-cols-[104px_minmax(0,1fr)] sm:gap-3', deshabilitado && 'opacity-60')} aria-label={`Paso ${numero}: ${titulo}`}>
            <div className="flex items-start gap-2 pt-1" title={ayuda}>
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300" aria-hidden="true">{numero}</span>
                <span className="text-[13px] font-semibold text-foreground">{titulo}</span>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>
        </li>
    );
}
