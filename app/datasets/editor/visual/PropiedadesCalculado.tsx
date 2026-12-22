'use client';

/**
 * Propiedades de un campo calculado: nombre, fórmula (con autocompletado, funciones, columnas y variables para
 * insertar), el tipo que da, el error en palabras, dónde se usa y el SQL que arma.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Braces, CheckCircle2, Columns3, Plus, SquareFunction } from 'lucide-react';
import { Button, Field } from '@/components/ui';
import { agregarColumnas, actualizarCalculado, refCalculado, usosDeCalculado } from '@/lib/datos/edicionVisual';
import { FUNCIONES_FORMULA, type CategoriaFuncion } from '@/lib/datos/formulas';
import type { DefinicionVisualV2 } from '@/lib/datos/compilador';
import { VARIABLES_SISTEMA } from '../PanelDatos';
import EditorFormula, { type ColumnaFormula, type EditorFormulaHandle } from './EditorFormula';
import MenuBuscable, { type GrupoMenu } from './MenuBuscable';
import SelectorCampo from './SelectorCampo';
import { analizarCalculado, columnasParaFormula, gruposDeCampos, TIPO_CORTO, type TablaVisual } from './tipos';

interface Props {
    def: DefinicionVisualV2;
    onChange: (def: DefinicionVisualV2) => void;
    tablas: TablaVisual[];
    id: string;
    zona: string;
    soloLectura: boolean;
}

const CATEGORIAS: CategoriaFuncion[] = ['Lógica', 'Números', 'Texto', 'Fechas'];
const BOTON_INSERTAR = 'btn btn-ghost btn-sm h-7 px-2 text-[12.5px]';
/** Las fórmulas leen las variables de fecha y las numéricas del sistema. */
const VARIABLES = VARIABLES_SISTEMA.map(v => v.nombre);

export default function PropiedadesCalculado({ def, onChange, tablas, id, zona, soloLectura }: Props) {
    const c = def.calculados.find(x => x.id === id)!;
    const editor = useRef<EditorFormulaHandle>(null);
    const grupos = useMemo(() => gruposDeCampos(def, tablas), [def, tablas]);
    const analisis = useMemo(() => analizarCalculado(def, tablas, c, zona), [def, tablas, c, zona]);
    const columnas: ColumnaFormula[] = useMemo(
        () => grupos.flatMap(g => g.campos.map(k => ({ alias: g.alias, tabla: g.tabla, campo: k.nombreCampo, tipoTexto: k.tipoTexto }))),
        [grupos]
    );
    const usos = usosDeCalculado(def, c.id);
    const esColumna = def.columnas.some(x => x.ref.calculado === c.id);

    const cambiarFormula = (formula: string) => {
        const tipo = analizarCalculado(def, tablas, { ...c, formula }, zona).tipo ?? undefined;
        onChange(actualizarCalculado(def, c.id, { formula, columnas: columnasParaFormula(def, tablas, formula) }, tipo));
    };

    const funciones: GrupoMenu[] = CATEGORIAS.map(cat => ({
        id: cat,
        titulo: cat,
        opciones: FUNCIONES_FORMULA.filter(f => f.categoria === cat).map(f => ({
            id: f.nombre,
            texto: f.nombre,
            detalle: f.firma.slice(f.nombre.length),
            titulo: `${f.descripcion} Ejemplo: ${f.ejemplo}`,
            buscar: f.descripcion,
        })),
    }));

    return (
        <div className="flex flex-col gap-3.5 p-4">
            <CampoNombreCalculado def={def} id={c.id} nombre={c.nombre} onChange={nombre => onChange(actualizarCalculado(def, c.id, { nombre }, analisis.tipo ?? undefined))} soloLectura={soloLectura} />

            <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                    <span className="text-[13px] font-medium text-foreground">Fórmula</span>
                    {!soloLectura && (
                        <div className="-mr-1.5 flex flex-wrap items-center gap-0.5">
                            <MenuBuscable grupos={funciones} onElegir={nombre => editor.current?.insertar(`${nombre}()`, nombre.length + 1)} etiqueta="Insertar una función" placeholder="Buscar función…" ancho={320} className={BOTON_INSERTAR}>
                                <SquareFunction aria-hidden="true" /> Función
                            </MenuBuscable>
                            <SelectorCampo grupos={grupos} etiqueta="Insertar una columna" className={BOTON_INSERTAR} onElegir={ref => editor.current?.insertar(`${ref.alias}.${ref.campo}`)}>
                                <Columns3 aria-hidden="true" /> Columna
                            </SelectorCampo>
                            <MenuBuscable
                                grupos={[{ id: 'variables', opciones: VARIABLES_SISTEMA.map(v => ({ id: v.nombre, texto: `{{${v.nombre}}}`, detalle: v.descripcion })) }]}
                                onElegir={nombre => editor.current?.insertar(`{{${nombre}}}`)}
                                etiqueta="Insertar una variable"
                                placeholder="Buscar variable…"
                                ancho={300}
                                className={BOTON_INSERTAR}
                            >
                                <Braces aria-hidden="true" /> Variable
                            </MenuBuscable>
                        </div>
                    )}
                </div>
                <EditorFormula
                    ref={editor}
                    valor={c.formula}
                    onChange={cambiarFormula}
                    columnas={columnas}
                    variables={VARIABLES}
                    error={analisis.error}
                    avisos={analisis.desconocidas.map(d => ({ ...d, mensaje: `${d.texto} no existe en el diccionario.` }))}
                    soloLectura={soloLectura}
                />
                <Resultado analisis={analisis} vacia={!c.formula.trim()} />
                <p className="text-[12px] text-muted-foreground">
                    Como en una planilla: columnas como <code className="font-mono">p.horas</code>, textos entre comillas simples y funciones en español.
                    Una división por cero da vacío. Las fechas se leen en la zona horaria del dataset.
                </p>
            </div>

            <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2">
                <p className="text-[13px] text-foreground">
                    {usos === 0 ? 'Todavía no se usa.' : `Se usa en ${usos} ${usos === 1 ? 'lugar' : 'lugares'}.`}
                    <span className="text-muted-foreground"> Elegilo como columna, filtro, medida o agrupación: aparece en el grupo "Campos calculados".</span>
                </p>
                {!soloLectura && !esColumna && analisis.tipo && !analisis.error && (
                    <Button variant="secondary" size="sm" icon={<Plus />} className="self-start" onClick={() => onChange(agregarColumnas(def, [refCalculado(c, analisis.tipo!)]).def)}>
                        Agregar como columna
                    </Button>
                )}
            </div>

            <details className="group rounded-lg border border-border">
                <summary className="cursor-pointer select-none px-3 py-2 text-[13px] font-medium text-foreground">Funciones disponibles</summary>
                <dl className="max-h-72 overflow-y-auto border-t border-border px-3 py-2 text-[12.5px]">
                    {CATEGORIAS.map(cat => (
                        <div key={cat} className="py-1">
                            <dt className="py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{cat}</dt>
                            {FUNCIONES_FORMULA.filter(f => f.categoria === cat).map(f => (
                                <dd key={f.nombre} className="py-1">
                                    <span className="font-mono text-[12px] text-foreground">{f.firma}</span>
                                    <span className="block text-muted-foreground">{f.descripcion}</span>
                                </dd>
                            ))}
                        </div>
                    ))}
                </dl>
            </details>

            {analisis.sql && (
                <details className="rounded-lg border border-border">
                    <summary className="cursor-pointer select-none px-3 py-2 text-[13px] font-medium text-foreground">SQL que arma</summary>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all border-t border-border bg-surface-sunken px-3 py-2 font-mono text-[12px] text-foreground">{analisis.sql}</pre>
                </details>
            )}
        </div>
    );
}

function Resultado({ analisis, vacia }: { analisis: ReturnType<typeof analizarCalculado>; vacia: boolean }) {
    if (vacia) return <p className="text-[12.5px] text-muted-foreground">Escribí la fórmula. Por ejemplo: <code className="font-mono">REDONDEAR(p.horas / 8, 1)</code></p>;
    if (analisis.error) {
        return (
            <p role="alert" className="flex items-start gap-1.5 text-[12.5px] text-danger-700 dark:text-danger-400">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{analisis.error.mensaje}</span>
            </p>
        );
    }
    return (
        <div className="flex flex-col gap-1 text-[12.5px]">
            <p className="flex items-center gap-1.5 text-success-700 dark:text-success-400">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Da {analisis.tipo === 'otro' ? 'un valor' : analisis.tipo === 'numero' ? 'un número' : analisis.tipo === 'texto' ? 'un texto' : analisis.tipo === 'logico' ? 'un sí/no' : `una ${TIPO_CORTO[analisis.tipo!]}`}.</span>
            </p>
            {analisis.desconocidas.map(d => (
                <p key={d.texto} className="flex items-start gap-1.5 text-warning-800 dark:text-warning-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{d.texto} no está en el diccionario: si la columna no existe, la consulta va a fallar.</span>
                </p>
            ))}
        </div>
    );
}

function CampoNombreCalculado({ def, id, nombre, onChange, soloLectura }: { def: DefinicionVisualV2; id: string; nombre: string; onChange: (n: string) => void; soloLectura: boolean }) {
    const [texto, setTexto] = useState(nombre);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => { setTexto(nombre); setError(null); }, [nombre, id]);
    const aplicar = () => {
        const limpio = texto.trim();
        if (limpio === nombre) { setError(null); return; }
        if (!limpio) { setError('Poné un nombre.'); return; }
        if (def.calculados.some(x => x.id !== id && x.nombre.trim().toLowerCase() === limpio.toLowerCase())) { setError('Ya hay un campo calculado con ese nombre.'); return; }
        setError(null);
        onChange(limpio);
    };
    return (
        <Field label="Nombre" hint={error ?? 'Con este nombre se elige en los menús y sale en el resultado.'} error={error ?? undefined}>
            <input
                aria-label="Nombre del campo calculado"
                className="input h-8 text-[13px]"
                value={texto}
                maxLength={63}
                disabled={soloLectura}
                onChange={e => setTexto(e.target.value)}
                onBlur={aplicar}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); aplicar(); } }}
            />
        </Field>
    );
}
