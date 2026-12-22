'use client';

/**
 * Panel derecho del constructor visual: propiedades del elemento elegido (tabla, unión, campo calculado, columna,
 * filtro, grupo, medida, agrupación, condición del resumen u orden), con ayuda en palabras de lo que hace cada opción.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowLeftRight, ChevronLeft, ChevronRight, Layers, Plus, Repeat, SquareFunction, Trash2, X } from 'lucide-react';
import { Button, Field, SegmentedControl } from '@/components/ui';
import { cn } from '@/lib/cn';
import {
    ETIQUETA_FECHA,
    ETIQUETA_MEDIDA,
    ETIQUETA_OPERADOR,
    ETIQUETA_UNION,
    OPERADORES_RESUMEN,
    describirMedida,
    esFecha,
    nombresDeSalida,
    operadoresPara,
    textoRef,
    type AgrupacionFecha,
    type DefinicionVisualV2,
    type FuncionMedida,
    type OperadorFiltro,
    type OperadorResumen,
    type RefCampo,
    type TipoCampo,
    type TipoUnion,
} from '@/lib/datos/compilador';
import {
    actualizarColumna,
    actualizarCondicionResumen,
    actualizarDimension,
    actualizarMedida,
    actualizarOrden,
    actualizarRegla,
    actualizarUnion,
    agregarColumnas,
    agregarGrupo,
    agregarRegla,
    alternarConector,
    buscarRegla,
    conTablaPrincipal,
    moverColumna,
    operadorInicial,
    quitarElemento,
    quitarCalculado,
    quitarFiltro,
    quitarUnion,
    renombrarAlias,
} from '@/lib/datos/edicionVisual';
import { zonaValida } from '@/lib/datos/zonaHoraria';
import { confirmarQuitarCalculado, confirmarQuitarUnion, medidasParaCondicion, menuTablas } from './EditorVisual';
import PropiedadesCalculado from './PropiedadesCalculado';
import MenuBuscable from './MenuBuscable';
import SelectorCampo from './SelectorCampo';
import { CampoValor, ListaValores } from './ValorFiltro';
import { calculadosVisuales, campoDeRef, gruposDeCampos, refDe, TIPO_CORTO, type Seleccion, type TablaVisual } from './tipos';

type Confirmar = (opciones: { title: string; message: string; confirmLabel?: string; tone?: 'danger' | 'warning' | 'primary' }) => Promise<boolean>;

interface Props {
    def: DefinicionVisualV2;
    onChange: (def: DefinicionVisualV2) => void;
    tablas: TablaVisual[];
    seleccion: Exclude<Seleccion, null>;
    onSeleccion: (s: Seleccion) => void;
    soloLectura: boolean;
    confirmar: Confirmar;
    zonaHoraria?: string | null;
}

const ETIQUETA_RESUMEN: Record<OperadorResumen, string> = {
    mayor: 'mayor que', mayor_igual: 'mayor o igual que', menor: 'menor que', menor_igual: 'menor o igual que', igual: 'igual a', distinto: 'distinto de', entre: 'entre',
};
const VALOR_RESUMEN = /^(-?\d+([.,]\d+)?|\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\})$/;

const AYUDA_UNION: Record<TipoUnion, string> = {
    interna: 'Solo las filas que tienen pareja en las dos tablas.',
    izquierda: 'Todas las filas de la consulta; las columnas de la tabla unida quedan vacías si no hay pareja.',
    derecha: 'Todas las filas de la tabla unida, aunque no tengan pareja en la consulta.',
    completa: 'Todas las filas de los dos lados, tengan pareja o no.',
};

const AYUDA_MEDIDA: Record<FuncionMedida, string> = {
    contar: 'Cuántas filas hay en cada grupo.',
    contar_valores: 'Cuántas filas tienen un valor en la columna (sin contar las vacías).',
    contar_distintos: 'Cuántos valores distintos tiene la columna.',
    suma: 'La suma de la columna (numérica).',
    promedio: 'El promedio de la columna (numérica).',
    minimo: 'El valor más chico.',
    maximo: 'El valor más grande.',
};

const BOTON_CAMPO = 'input flex h-8 w-full items-center justify-between gap-2 text-left text-[13px]';

export default function PropiedadesElemento({ def, onChange, tablas, seleccion, onSeleccion, soloLectura, confirmar, zonaHoraria }: Props) {
    const zona = zonaValida(zonaHoraria);
    const grupos = useMemo(() => gruposDeCampos(def, tablas), [def, tablas]);
    const calculados = useMemo(() => calculadosVisuales(def, tablas, zona), [def, tablas, zona]);
    const salidas = useMemo(() => nombresDeSalida(def), [def]);

    const titulo = (texto: string, quitar?: () => void, etiquetaQuitar?: string) => (
        <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
            <button type="button" className="btn btn-ghost btn-icon btn-sm -ml-1.5" aria-label="Volver a las propiedades del dataset" title="Propiedades del dataset" onClick={() => onSeleccion(null)}>
                <ArrowLeft aria-hidden="true" />
            </button>
            <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{texto}</h2>
            {quitar && !soloLectura && (
                <button type="button" className="btn btn-ghost btn-icon btn-sm text-danger-600 dark:text-danger-400" aria-label={etiquetaQuitar} title={etiquetaQuitar} onClick={quitar}>
                    <Trash2 aria-hidden="true" />
                </button>
            )}
        </div>
    );

    const selectorCampo = (valor: RefCampo | null | undefined, onElegir: (ref: RefCampo) => void, etiqueta: string, opciones?: { filtro?: (c: { tipo: TipoCampo }) => boolean; ayuda?: string; grupos?: typeof grupos }) => (
        <SelectorCampo
            grupos={opciones?.grupos ?? grupos}
            // Las uniones solo comparan columnas de las tablas: sin campos calculados.
            calculados={opciones?.grupos ? undefined : calculados}
            valor={valor}
            onElegir={onElegir}
            etiqueta={etiqueta}
            filtro={opciones?.filtro}
            ayuda={opciones?.ayuda}
            disabled={soloLectura}
            className={BOTON_CAMPO}
        >
            {valor?.calculado ? (
                <span className="flex min-w-0 items-center gap-1 truncate">
                    <SquareFunction className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" aria-label="Campo calculado" />
                    {valor.campo}
                    {valor.tipo && <span className="ml-0.5 text-[11.5px] text-muted-foreground">{TIPO_CORTO[valor.tipo]}</span>}
                </span>
            ) : valor ? (
                <span className="min-w-0 truncate">
                    <span className="text-muted-foreground">{valor.alias}.</span>{valor.campo}
                    {campoDeRef(def, tablas, valor) && <span className="ml-1.5 text-[11.5px] text-muted-foreground">{campoDeRef(def, tablas, valor)!.tipoTexto}</span>}
                </span>
            ) : <span className="text-muted-foreground">Elegir columna…</span>}
            {!soloLectura && <ChevronRight className="h-3.5 w-3.5 shrink-0 rotate-90 text-muted-foreground" aria-hidden="true" />}
        </SelectorCampo>
    );

    // ── Tabla de datos ─────────────────────────────────────────────────────
    if (seleccion.tipo === 'tabla') {
        if (!def.tabla) return null;
        const t = tablas.find(x => x.nombreTabla === def.tabla!.tabla);
        return (
            <div className="flex flex-col">
                {titulo(`Tabla de datos: ${def.tabla.tabla}`)}
                <div className="flex flex-col gap-3.5 p-4">
                    {t?.descripcion && <p className="text-[13px] text-muted-foreground">{t.descripcion}</p>}
                    {t?.cantidadRegistros != null && <p className="text-[12.5px] text-muted-foreground">{t.cantidadRegistros.toLocaleString('es-AR')} filas (según la última sincronización del diccionario)</p>}
                    <CampoAlias alias={def.tabla.alias} def={def} onChange={onChange} soloLectura={soloLectura} />
                    {!soloLectura && (
                        <Button variant="secondary" size="sm" icon={<Layers />} onClick={() => onChange(agregarColumnas(def, (t?.campos ?? []).map(c => refDe(def.tabla!.alias, c))).def)}>
                            Agregar todas sus columnas
                        </Button>
                    )}
                    {!soloLectura && (
                        <MenuBuscable
                            grupos={menuTablas(def, tablas, false)}
                            onElegir={async tabla => {
                                if (tabla === def.tabla!.tabla) return;
                                const ok = await confirmar({
                                    title: `Empezar desde ${tabla}`,
                                    message: 'Las uniones, columnas, filtros y el resumen dependen de la tabla de datos: se descartan.',
                                    confirmLabel: 'Cambiar la tabla',
                                    tone: 'warning',
                                });
                                if (ok) { onChange(conTablaPrincipal(def, tabla)); onSeleccion({ tipo: 'tabla' }); }
                            }}
                            etiqueta="Cambiar la tabla de datos"
                            placeholder="Buscar tabla…"
                            valorId={def.tabla.tabla}
                            className="btn btn-ghost btn-sm self-start"
                        >
                            <Repeat aria-hidden="true" /> Cambiar la tabla de datos
                        </MenuBuscable>
                    )}
                    <p className="text-[12px] text-muted-foreground">Un clic en otra tabla del panel de datos la une a esta.</p>
                </div>
            </div>
        );
    }

    // ── Unión ──────────────────────────────────────────────────────────────
    if (seleccion.tipo === 'union') {
        const u = def.uniones.find(x => x.id === seleccion.id);
        if (!u) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        const indice = def.uniones.indexOf(u);
        const anteriores = grupos.slice(0, indice + 1);
        const propia = grupos.filter(g => g.alias === u.alias);
        const tablaDesde = u.condiciones[0] ? grupos.find(g => g.alias === u.condiciones[0].desde.alias)?.tabla ?? def.tabla?.tabla ?? '' : def.tabla?.tabla ?? '';
        const quitar = async () => {
            if (!(await confirmarQuitarUnion(def, u, confirmar))) return;
            onChange(quitarUnion(def, u.id));
            onSeleccion(null);
        };
        const cambiarCondicion = (i: number, lado: 'desde' | 'hasta', ref: RefCampo) => {
            const condiciones = u.condiciones.map((c, j) => (j === i ? { ...c, [lado]: ref } : c));
            onChange(actualizarUnion(def, u.id, { condiciones }));
        };
        return (
            <div className="flex flex-col">
                {titulo(`Unión con ${u.tabla}`, quitar, `Quitar la unión con ${u.tabla}`)}
                <div className="flex flex-col gap-4 p-4">
                    <CampoAlias alias={u.alias} def={def} onChange={onChange} soloLectura={soloLectura} />
                    <fieldset className="flex flex-col gap-1.5">
                        <legend className="mb-1 text-[13px] font-medium text-foreground">Qué filas quedan</legend>
                        {(['izquierda', 'interna', 'derecha', 'completa'] as TipoUnion[]).map(tipo => (
                            <label key={tipo} className={cn('flex cursor-pointer gap-2 rounded-lg border px-2.5 py-2', u.tipo === tipo ? 'border-brand-500 bg-brand-50/60 dark:bg-brand-950/30' : 'border-border hover:bg-slate-50 dark:hover:bg-slate-800/40')}>
                                <input type="radio" name={`union-${u.id}`} className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={u.tipo === tipo} disabled={soloLectura} onChange={() => onChange(actualizarUnion(def, u.id, { tipo }))} />
                                <span>
                                    <span className="block text-[13px] font-medium text-foreground">{ETIQUETA_UNION[tipo](tablaDesde, u.tabla)}</span>
                                    <span className="block text-[12px] text-muted-foreground">{AYUDA_UNION[tipo]}</span>
                                </span>
                            </label>
                        ))}
                    </fieldset>
                    <div className="flex flex-col gap-2">
                        <p className="text-[13px] font-medium text-foreground">Condición</p>
                        {u.condiciones.length === 0 && <p className="text-[12.5px] text-warning-700 dark:text-warning-300">No hay una clave foránea entre estas tablas: elegí las columnas que coinciden.</p>}
                        {u.condiciones.map((c, i) => (
                            <div key={i} className="flex flex-col gap-1 rounded-lg border border-border p-2">
                                {selectorCampo(c.desde, ref => cambiarCondicion(i, 'desde', ref), 'Columna de la consulta', { grupos: anteriores.filter(g => g.alias !== u.alias) })}
                                <span className="text-center text-[12px] text-muted-foreground">es igual a</span>
                                {selectorCampo(c.hasta, ref => cambiarCondicion(i, 'hasta', ref), `Columna de ${u.tabla}`, { grupos: propia })}
                                {!soloLectura && (
                                    <button type="button" className="self-end text-[12px] text-muted-foreground hover:text-danger-600" onClick={() => onChange(actualizarUnion(def, u.id, { condiciones: u.condiciones.filter((_, j) => j !== i) }))}>
                                        Quitar condición
                                    </button>
                                )}
                            </div>
                        ))}
                        {!soloLectura && (
                            <NuevaCondicion
                                grupos={anteriores.filter(g => g.alias !== u.alias)}
                                propia={propia}
                                onAgregar={(desde, hasta) => onChange(actualizarUnion(def, u.id, { condiciones: [...u.condiciones, { desde, hasta }] }))}
                                primera={u.condiciones.length === 0}
                            />
                        )}
                    </div>
                </div>
            </div>
        );
    }

    // ── Campo calculado ────────────────────────────────────────────────────
    if (seleccion.tipo === 'calculado') {
        const c = def.calculados.find(x => x.id === seleccion.id);
        if (!c) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        const quitar = async () => {
            if (!(await confirmarQuitarCalculado(def, c.id, confirmar))) return;
            onChange(quitarCalculado(def, c.id));
            onSeleccion(null);
        };
        return (
            <div className="flex flex-col">
                {titulo(`Campo calculado: ${c.nombre}`, quitar, 'Quitar el campo calculado')}
                <PropiedadesCalculado def={def} onChange={onChange} tablas={tablas} id={c.id} zona={zona} soloLectura={soloLectura} />
            </div>
        );
    }

    // ── Condición del resumen ──────────────────────────────────────────────
    if (seleccion.tipo === 'condicion') {
        const h = def.resumen.condiciones.find(x => x.id === seleccion.id);
        if (!h) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        const medidas = medidasParaCondicion(def);
        const elegida = def.resumen.medidas.find(m => m.id === h.medida);
        const entre = h.operador === 'entre';
        const errorValor = (v: string | undefined) => (v?.trim() && !VALOR_RESUMEN.test(v.trim()) ? 'Escribí un número (o una variable numérica, como {{ANIO_ACTUAL}}).' : undefined);
        return (
            <div className="flex flex-col">
                {titulo('Condición del resumen', () => { onChange(quitarElemento(def, 'condicion', h.id)); onSeleccion(null); }, 'Quitar la condición')}
                <div className="flex flex-col gap-3.5 p-4">
                    <p className="text-[12.5px] text-muted-foreground">Del resultado resumido quedan solo los grupos que la cumplen. Para elegir filas antes de resumir, usá el paso Filtros.</p>
                    <Field label="Medida">
                        <select aria-label="Medida" className="input h-8 text-[13px]" value={h.medida} disabled={soloLectura}
                            onChange={e => onChange(actualizarCondicionResumen(def, h.id, { medida: e.target.value }))}>
                            {!elegida && <option value={h.medida}>(medida quitada)</option>}
                            {elegida && !medidas.includes(elegida) && <option value={h.medida}>{describirMedida(elegida)}</option>}
                            {medidas.map(m => <option key={m.id} value={m.id}>{describirMedida(m)}</option>)}
                        </select>
                    </Field>
                    <Field label="Condición">
                        <select aria-label="Condición" className="input h-8 text-[13px]" value={h.operador} disabled={soloLectura}
                            onChange={e => onChange(actualizarCondicionResumen(def, h.id, { operador: e.target.value as OperadorResumen }))}>
                            {OPERADORES_RESUMEN.map(o => <option key={o} value={o}>{ETIQUETA_RESUMEN[o]}</option>)}
                        </select>
                    </Field>
                    <Field label={entre ? 'Desde' : 'Valor'} hint={errorValor(h.valor) ?? (entre ? 'Incluye los dos extremos.' : 'Un número o una variable numérica.')} error={errorValor(h.valor)}>
                        <input aria-label={entre ? 'Desde' : 'Valor'} className="input h-8 text-[13px] tabular-nums" value={h.valor ?? ''} disabled={soloLectura} inputMode="decimal"
                            placeholder="0" onChange={e => onChange(actualizarCondicionResumen(def, h.id, { valor: e.target.value }))} />
                    </Field>
                    {entre && (
                        <Field label="Hasta" hint={errorValor(h.valor2)} error={errorValor(h.valor2)}>
                            <input aria-label="Hasta" className="input h-8 text-[13px] tabular-nums" value={h.valor2 ?? ''} disabled={soloLectura} inputMode="decimal"
                                placeholder="0" onChange={e => onChange(actualizarCondicionResumen(def, h.id, { valor2: e.target.value }))} />
                        </Field>
                    )}
                </div>
            </div>
        );
    }

    // ── Columna ────────────────────────────────────────────────────────────
    if (seleccion.tipo === 'columna') {
        const i = def.columnas.findIndex(x => x.id === seleccion.id);
        const c = def.columnas[i];
        if (!c) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        const nombre = salidas.find(s => s.id === c.id)?.nombre ?? c.ref.campo;
        const campo = campoDeRef(def, tablas, c.ref);
        return (
            <div className="flex flex-col">
                {titulo(`Columna ${textoRef(c.ref)}`, () => { onChange(quitarElemento(def, 'columna', c.id)); onSeleccion(null); }, 'Quitar la columna')}
                <div className="flex flex-col gap-3.5 p-4">
                    <Field label="Columna">{selectorCampo(c.ref, ref => onChange(actualizarColumna(def, c.id, { ref })), 'Cambiar la columna')}</Field>
                    {c.ref.calculado && (
                        <Button variant="ghost" size="sm" icon={<SquareFunction />} className="-mt-2 self-start" onClick={() => onSeleccion({ tipo: 'calculado', id: c.ref.calculado! })}>
                            {soloLectura ? 'Ver la fórmula' : 'Editar la fórmula'}
                        </Button>
                    )}
                    {campo?.descripcion && <p className="-mt-2 text-[12px] text-muted-foreground">{campo.descripcion}</p>}
                    <CampoNombre valor={c.nombre ?? ''} porDefecto={nombre} onChange={v => onChange(actualizarColumna(def, c.id, { nombre: v || undefined }))} soloLectura={soloLectura} />
                    {!soloLectura && def.columnas.length > 1 && (
                        <div className="flex items-center gap-2">
                            <span className="text-[13px] text-muted-foreground">Posición {i + 1} de {def.columnas.length}</span>
                            <div className="ml-auto flex gap-1">
                                <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label="Mover antes" title="Mover antes" disabled={i === 0} onClick={() => onChange(moverColumna(def, i, i - 1))}><ChevronLeft aria-hidden="true" /></button>
                                <button type="button" className="btn btn-secondary btn-icon btn-sm" aria-label="Mover después" title="Mover después" disabled={i === def.columnas.length - 1} onClick={() => onChange(moverColumna(def, i, i + 1))}><ChevronRight aria-hidden="true" /></button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // ── Filtro ─────────────────────────────────────────────────────────────
    if (seleccion.tipo === 'regla') {
        const r = buscarRegla(def, seleccion.id);
        if (!r) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        const campo = campoDeRef(def, tablas, r.ref);
        const tabla = r.ref ? grupos.find(g => g.alias === r.ref!.alias)?.tabla ?? null : null;
        // Las definiciones del constructor anterior no guardaban el tipo: se toma del diccionario y queda guardado
        // en cuanto se edita el filtro.
        const tipo = r.ref?.tipo ?? campo?.tipo;
        const refConTipo = r.ref && !r.ref.tipo && tipo ? { ref: { ...r.ref, tipo } } : {};
        const operadores = operadoresPara(tipo);
        const cambiar = (cambios: Parameters<typeof actualizarRegla>[2]) => onChange(actualizarRegla(def, r.id, { ...refConTipo, ...cambios }));
        const sinValor = ['vacio', 'no_vacio', 'verdadero', 'falso'].includes(r.operador);
        const varios = r.operador === 'en' || r.operador === 'no_en';
        return (
            <div className="flex flex-col">
                {titulo('Filtro', () => { onChange(quitarFiltro(def, r.id)); onSeleccion(null); }, 'Quitar el filtro')}
                <div className="flex flex-col gap-3.5 p-4">
                    <Field label="Columna">
                        {selectorCampo(r.ref, ref => {
                            // Si cambia el tipo, el operador y los valores ya no sirven.
                            const mismoTipo = ref.tipo === r.ref?.tipo;
                            cambiar(mismoTipo ? { ref } : { ref, operador: operadorInicial(ref.tipo), valor: undefined, valor2: undefined, valores: undefined });
                        }, 'Columna del filtro')}
                    </Field>
                    <Field label="Condición">
                        <select
                            aria-label="Condición"
                            className="input h-8 text-[13px]"
                            value={r.operador}
                            disabled={soloLectura}
                            onChange={e => {
                                const operador = e.target.value as OperadorFiltro;
                                const aVarios = operador === 'en' || operador === 'no_en';
                                cambiar({ operador, ...(aVarios && !varios && r.valor ? { valores: [r.valor] } : {}), ...(!aVarios && varios && r.valores?.length ? { valor: r.valores[0] } : {}) });
                            }}
                        >
                            {operadores.map(o => <option key={o} value={o}>{ETIQUETA_OPERADOR[o]}</option>)}
                        </select>
                    </Field>
                    {!sinValor && !varios && (
                        <Field label={r.operador === 'entre' ? 'Desde' : 'Valor'} hint={esFecha(tipo) ? 'Se compara por día, en la zona horaria del dataset.' : r.operador.includes('contiene') || r.operador === 'empieza' || r.operador === 'termina' ? 'No distingue mayúsculas de minúsculas.' : undefined}>
                            <CampoValor valor={r.valor ?? ''} onChange={v => cambiar({ valor: v })} tipo={tipo} tabla={tabla} campo={r.ref?.campo ?? null} etiqueta={r.operador === 'entre' ? 'Desde' : 'Valor del filtro'} soloLectura={soloLectura} />
                        </Field>
                    )}
                    {r.operador === 'entre' && (
                        <Field label="Hasta" hint="Incluye los dos extremos.">
                            <CampoValor valor={r.valor2 ?? ''} onChange={v => cambiar({ valor2: v })} tipo={tipo} tabla={tabla} campo={r.ref?.campo ?? null} etiqueta="Hasta" soloLectura={soloLectura} />
                        </Field>
                    )}
                    {varios && (
                        <Field label="Valores">
                            <ListaValores valores={r.valores ?? []} onChange={valores => cambiar({ valores })} tipo={tipo} tabla={tabla} campo={r.ref?.campo ?? null} soloLectura={soloLectura} />
                        </Field>
                    )}
                    {campo?.descripcion && <p className="text-[12px] text-muted-foreground">{campo.descripcion}</p>}
                </div>
            </div>
        );
    }

    // ── Grupo de filtros ───────────────────────────────────────────────────
    if (seleccion.tipo === 'grupo') {
        const buscar = (g: DefinicionVisualV2['filtros']): DefinicionVisualV2['filtros'] | null => {
            if (g.id === seleccion.id) return g;
            for (const r of g.reglas) if (r.tipo === 'grupo') { const x = buscar(r); if (x) return x; }
            return null;
        };
        const g = buscar(def.filtros);
        if (!g) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        return (
            <div className="flex flex-col">
                {titulo('Grupo de filtros', () => { onChange(quitarFiltro(def, g.id)); onSeleccion(null); }, 'Quitar el grupo con sus filtros')}
                <div className="flex flex-col gap-3.5 p-4">
                    <Field label="Conector" hint={g.union === 'Y' ? 'Una fila entra si cumple todos los filtros del grupo.' : 'Una fila entra si cumple al menos uno de los filtros del grupo.'}>
                        <SegmentedControl
                            label="Conector del grupo"
                            value={g.union}
                            onChange={v => { if (v !== g.union && !soloLectura) onChange(alternarConector(def, g.id)); }}
                            options={[{ value: 'Y', label: 'Y: todos' }, { value: 'O', label: 'O: alguno' }]}
                        />
                    </Field>
                    <p className="text-[13px] text-muted-foreground">{g.reglas.length === 0 ? 'El grupo está vacío.' : `${g.reglas.length} ${g.reglas.length === 1 ? 'elemento' : 'elementos'}.`}</p>
                    {!soloLectura && (
                        <div className="flex flex-wrap gap-2">
                            <SelectorCampo grupos={grupos} calculados={calculados} etiqueta="Agregar un filtro al grupo" className="btn btn-secondary btn-sm"
                                onElegir={ref => { const r = agregarRegla(def, g.id, ref); onChange(r.def); onSeleccion({ tipo: 'regla', id: r.id }); }}>
                                <Plus aria-hidden="true" /> Filtro
                            </SelectorCampo>
                            <Button variant="ghost" size="sm" icon={<Plus />} onClick={() => { const r = agregarGrupo(def, g.id); onChange(r.def); onSeleccion({ tipo: 'grupo', id: r.id }); }}>
                                Grupo adentro
                            </Button>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // ── Medida ─────────────────────────────────────────────────────────────
    if (seleccion.tipo === 'medida') {
        const m = def.resumen.medidas.find(x => x.id === seleccion.id);
        if (!m) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        const numerica = m.funcion === 'suma' || m.funcion === 'promedio';
        const nombre = salidas.find(s => s.id === m.id)?.nombre;
        return (
            <div className="flex flex-col">
                {titulo('Medida', () => { onChange(quitarElemento(def, 'medida', m.id)); onSeleccion(null); }, 'Quitar la medida')}
                <div className="flex flex-col gap-3.5 p-4">
                    <Field label="Cálculo" hint={AYUDA_MEDIDA[m.funcion]}>
                        <select aria-label="Cálculo" className="input h-8 text-[13px]" value={m.funcion} disabled={soloLectura}
                            onChange={e => {
                                const funcion = e.target.value as FuncionMedida;
                                // Una columna de texto no sirve para sumar ni promediar.
                                const ref = (funcion === 'suma' || funcion === 'promedio') && m.ref?.tipo && m.ref.tipo !== 'numero' ? undefined : m.ref;
                                onChange(actualizarMedida(def, m.id, { funcion, ref }));
                            }}>
                            {(Object.keys(ETIQUETA_MEDIDA) as FuncionMedida[]).map(f => <option key={f} value={f}>{ETIQUETA_MEDIDA[f]}</option>)}
                        </select>
                    </Field>
                    {m.funcion !== 'contar' && (
                        <Field label="Columna">
                            {selectorCampo(m.ref, ref => onChange(actualizarMedida(def, m.id, { ref })), 'Columna de la medida', numerica ? { filtro: c => c.tipo === 'numero', ayuda: 'Solo columnas numéricas.' } : undefined)}
                        </Field>
                    )}
                    <CampoNombre valor={m.nombre ?? ''} porDefecto={nombre ?? ''} onChange={v => onChange(actualizarMedida(def, m.id, { nombre: v || undefined }))} soloLectura={soloLectura} />
                </div>
            </div>
        );
    }

    // ── Agrupación ─────────────────────────────────────────────────────────
    if (seleccion.tipo === 'dimension') {
        const d = def.resumen.dimensiones.find(x => x.id === seleccion.id);
        if (!d) return <Desaparecido onVolver={() => onSeleccion(null)} />;
        const nombre = salidas.find(s => s.id === d.id)?.nombre;
        const tipoD = d.ref.tipo ?? campoDeRef(def, tablas, d.ref)?.tipo;
        return (
            <div className="flex flex-col">
                {titulo('Agrupar por', () => { onChange(quitarElemento(def, 'dimension', d.id)); onSeleccion(null); }, 'Quitar la agrupación')}
                <div className="flex flex-col gap-3.5 p-4">
                    <Field label="Columna">
                        {selectorCampo(d.ref, ref => onChange(actualizarDimension(def, d.id, { ref, fecha: esFecha(ref.tipo) ? d.fecha ?? 'mes' : undefined })), 'Columna de la agrupación')}
                    </Field>
                    {esFecha(tipoD) && (
                        <Field label="Agrupar la fecha por" hint="En la zona horaria del dataset. La columna muestra el primer día de cada período.">
                            <select aria-label="Agrupar la fecha por" className="input h-8 text-[13px]" value={d.fecha ?? ''} disabled={soloLectura}
                                onChange={e => onChange(actualizarDimension(def, d.id, { ref: { ...d.ref, tipo: tipoD }, fecha: (e.target.value || undefined) as AgrupacionFecha | undefined }))}>
                                <option value="">Cada valor (sin agrupar)</option>
                                {(Object.keys(ETIQUETA_FECHA) as AgrupacionFecha[]).map(f => <option key={f} value={f}>{ETIQUETA_FECHA[f][0].toUpperCase() + ETIQUETA_FECHA[f].slice(1)}</option>)}
                            </select>
                        </Field>
                    )}
                    <CampoNombre valor={d.nombre ?? ''} porDefecto={nombre ?? ''} onChange={v => onChange(actualizarDimension(def, d.id, { nombre: v || undefined }))} soloLectura={soloLectura} />
                </div>
            </div>
        );
    }

    // ── Orden ──────────────────────────────────────────────────────────────
    const o = def.orden.find(x => x.id === seleccion.id);
    if (!o) return <Desaparecido onVolver={() => onSeleccion(null)} />;
    const valida = o.salida ? salidas.some(s => s.id === o.salida) : !!o.ref;
    return (
        <div className="flex flex-col">
            {titulo('Orden', () => { onChange(quitarElemento(def, 'orden', o.id)); onSeleccion(null); }, 'Quitar el orden')}
            <div className="flex flex-col gap-3.5 p-4">
                <Field label="Ordenar por">
                    <select aria-label="Ordenar por" className="input h-8 text-[13px]" value={o.salida ?? ''} disabled={soloLectura}
                        onChange={e => onChange(actualizarOrden(def, o.id, { salida: e.target.value, ref: undefined }))}>
                        {!valida && <option value={o.salida ?? ''}>{o.ref ? `${o.ref.alias}.${o.ref.campo}` : '(columna quitada)'}</option>}
                        {salidas.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                    </select>
                </Field>
                {!valida && <p className="-mt-2 text-[12px] text-warning-700 dark:text-warning-300">Esa columna no está en el resultado: este orden no se usa.</p>}
                <Field label="Dirección">
                    <SegmentedControl
                        label="Dirección"
                        value={o.direccion}
                        onChange={v => { if (!soloLectura) onChange(actualizarOrden(def, o.id, { direccion: v as 'asc' | 'desc' })); }}
                        options={[{ value: 'asc', label: 'Menor a mayor' }, { value: 'desc', label: 'Mayor a menor' }]}
                    />
                </Field>
                <p className="text-[12px] text-muted-foreground">Las filas vacías van al final cuando se ordena de mayor a menor.</p>
            </div>
        </div>
    );
}

function Desaparecido({ onVolver }: { onVolver: () => void }) {
    useEffect(() => { onVolver(); }, [onVolver]);
    return null;
}

function CampoAlias({ alias, def, onChange, soloLectura }: { alias: string; def: DefinicionVisualV2; onChange: (d: DefinicionVisualV2) => void; soloLectura: boolean }) {
    const [texto, setTexto] = useState(alias);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => { setTexto(alias); setError(null); }, [alias]);
    const aplicar = () => {
        if (texto === alias) return;
        const r = renombrarAlias(def, alias, texto);
        if (!r) { setError('Usá minúsculas, números y _, empezando por una letra, sin repetir otro alias.'); return; }
        setError(null);
        onChange(r);
    };
    return (
        <Field label="Alias" hint={error ?? 'Nombre corto de la tabla en el SQL.'} error={error ?? undefined}>
            <input
                aria-label="Alias"
                className="input h-8 font-mono text-[13px]"
                value={texto}
                disabled={soloLectura}
                maxLength={31}
                onChange={e => setTexto(e.target.value.toLowerCase())}
                onBlur={aplicar}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); aplicar(); } }}
            />
        </Field>
    );
}

function CampoNombre({ valor, porDefecto, onChange, soloLectura }: { valor: string; porDefecto: string; onChange: (v: string) => void; soloLectura: boolean }) {
    return (
        <Field label="Nombre en el resultado" hint="Así se llama la columna en el dataset y en los KPI que lo usan.">
            <div className="flex gap-1.5">
                <input
                    aria-label="Nombre en el resultado"
                    className="input h-8 min-w-0 flex-1 text-[13px]"
                    value={valor}
                    placeholder={porDefecto}
                    maxLength={63}
                    disabled={soloLectura}
                    onChange={e => onChange(e.target.value)}
                />
                {valor && !soloLectura && (
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Usar el nombre por defecto" title="Usar el nombre por defecto" onClick={() => onChange('')}><X aria-hidden="true" /></button>
                )}
            </div>
        </Field>
    );
}

function NuevaCondicion({ grupos, propia, onAgregar, primera }: {
    grupos: ReturnType<typeof gruposDeCampos>;
    propia: ReturnType<typeof gruposDeCampos>;
    onAgregar: (desde: RefCampo, hasta: RefCampo) => void;
    primera: boolean;
}) {
    const [desde, setDesde] = useState<RefCampo | null>(null);
    const [hasta, setHasta] = useState<RefCampo | null>(null);
    useEffect(() => {
        if (desde && hasta) { onAgregar(desde, hasta); setDesde(null); setHasta(null); }
    }, [desde, hasta, onAgregar]);
    const boton = (valor: RefCampo | null, texto: string): ReactNode => valor
        ? <span className="truncate"><span className="text-muted-foreground">{valor.alias}.</span>{valor.campo}</span>
        : <span className="text-muted-foreground">{texto}</span>;
    return (
        <div className={cn('flex flex-col gap-1 rounded-lg border border-dashed p-2', primera ? 'border-warning-400' : 'border-border')}>
            {!primera && <p className="text-[12px] text-muted-foreground">Otra condición (se cumplen todas)</p>}
            <SelectorCampo grupos={grupos} valor={desde} onElegir={setDesde} etiqueta="Columna de la consulta" className={BOTON_CAMPO}>
                {boton(desde, 'Columna de la consulta…')}<ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </SelectorCampo>
            <span className="text-center text-[12px] text-muted-foreground">es igual a</span>
            <SelectorCampo grupos={propia} valor={hasta} onElegir={setHasta} etiqueta="Columna de la tabla unida" className={BOTON_CAMPO}>
                {boton(hasta, 'Columna de la tabla unida…')}<ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </SelectorCampo>
        </div>
    );
}
