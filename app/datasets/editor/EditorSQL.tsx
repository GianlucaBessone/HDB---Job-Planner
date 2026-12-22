'use client';

/**
 * Editor SQL del dataset (CodeMirror 6): dialecto PostgreSQL, autocompletado con las tablas y columnas del
 * diccionario (las que no son minúsculas se insertan entre comillas dobles, como las exige PostgreSQL; las columnas de
 * las tablas del FROM/JOIN se sugieren también sin escribir la tabla delante), marcas en línea
 * de los errores de la validación y colores tomados del sistema de diseño (claro y oscuro).
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { type Completion } from '@codemirror/autocomplete';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { EditorView, keymap } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { tags as t } from '@lezer/highlight';
import type { ProblemaSQL } from '@/lib/datos/validarEditor';
import { useModoOscuro } from '@/lib/useModoOscuro';

export interface TablaEsquema {
    nombreTabla: string;
    campos: { nombreCampo: string; tipo: string }[];
}

export interface EditorSQLHandle {
    /** Inserta texto en el cursor (o reemplaza la selección) y devuelve el foco al editor. */
    insertar: (texto: string) => void;
    enfocar: () => void;
}

interface Props {
    valor: string;
    onChange: (valor: string) => void;
    esquema: TablaEsquema[];
    /** Nombres de variables para completar después de "{{". */
    variables: string[];
    problemas: ProblemaSQL[];
    soloLectura?: boolean;
    onProbar?: () => void;
    onGuardar?: () => void;
    alto?: string;
}

const sinComillas = /^[a-z_][a-z_\d]*$/;
const identificador = (nombre: string) => (sinComillas.test(nombre) ? nombre : `"${nombre.replace(/"/g, '""')}"`);

/** Tablas que lee la consulta (después de FROM o JOIN), para sugerir sus columnas sin calificar. */
function tablasDelTexto(texto: string): string[] {
    const tablas: string[] = [];
    const patron = /\b(?:FROM|JOIN)\s+(?:"((?:[^"]|"")+)"|([A-Za-z_][\w$]*))/gi;
    let m: RegExpExecArray | null;
    while ((m = patron.exec(texto)) !== null) tablas.push(m[1] ? m[1].replace(/""/g, '"') : m[2]);
    return tablas;
}

const color = (v: string) => `rgb(var(${v}))`;

const estilos = {
    '&': { backgroundColor: color('--card'), color: color('--foreground'), fontSize: '13px' },
    '.cm-content': { fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Consolas, monospace', caretColor: color('--foreground') },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: color('--foreground') },
    '&.cm-focused': { outline: 'none' },
    '.cm-gutters': { backgroundColor: color('--surface-sunken'), color: color('--muted-foreground'), borderRight: `1px solid ${color('--border')}` },
    '.cm-activeLine': { backgroundColor: 'rgb(var(--neutral-500) / 0.06)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgb(var(--neutral-500) / 0.1)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'rgb(var(--brand-500) / 0.22) !important' },
    '.cm-matchingBracket': { backgroundColor: 'rgb(var(--brand-500) / 0.18)', outline: 'none' },
    '.cm-tooltip': { backgroundColor: color('--popover'), color: color('--popover-foreground'), border: `1px solid ${color('--border')}`, borderRadius: '5px' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: color('--accent'), color: color('--accent-foreground') },
    '.cm-completionDetail': { color: color('--muted-foreground'), fontStyle: 'normal', marginLeft: '0.75em' },
    '.cm-diagnostic-error': { borderLeftColor: 'rgb(var(--danger-600))' },
    '.cm-diagnostic-warning': { borderLeftColor: 'rgb(var(--warning-500))' },
    '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy rgb(var(--danger-600))', textUnderlineOffset: '3px' },
    '.cm-panels': { backgroundColor: color('--surface-sunken'), color: color('--foreground') },
};
const temaClaro = [EditorView.theme(estilos), syntaxHighlighting(resaltadoClaro())];
const temaOscuro = [EditorView.theme(estilos, { dark: true }), syntaxHighlighting(resaltadoOscuro())];
/** Colores del editor (los mismos del sistema de diseño); también los usa el editor de fórmulas. */
export const temaEditor = (oscuro: boolean) => (oscuro ? temaOscuro : temaClaro);

function resaltadoClaro() {
    return HighlightStyle.define([
    { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'rgb(var(--brand-700))', fontWeight: '500' },
    { tag: [t.string, t.special(t.string)], color: 'rgb(var(--success-700))' },
    { tag: [t.number, t.bool, t.null], color: 'rgb(var(--warning-700))' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: color('--muted-foreground'), fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.standard(t.name)], color: 'rgb(var(--info-700))' },
    { tag: [t.special(t.name), t.typeName], color: 'rgb(var(--info-700))' },
    { tag: [t.operator, t.punctuation, t.bracket], color: color('--muted-foreground') },
    ]);
}
function resaltadoOscuro() {
    return HighlightStyle.define([
    { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'rgb(var(--brand-300))', fontWeight: '500' },
    { tag: [t.string, t.special(t.string)], color: 'rgb(var(--success-300))' },
    { tag: [t.number, t.bool, t.null], color: 'rgb(var(--warning-300))' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: color('--muted-foreground'), fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.standard(t.name)], color: 'rgb(var(--info-300))' },
    { tag: [t.special(t.name), t.typeName], color: 'rgb(var(--info-300))' },
    { tag: [t.operator, t.punctuation, t.bracket], color: color('--muted-foreground') },
    ], { themeType: 'dark' });
}

const EditorSQL = forwardRef<EditorSQLHandle, Props>(function EditorSQL(
    { valor, onChange, esquema, variables, problemas, soloLectura, onProbar, onGuardar, alto = '100%' },
    ref
) {
    const cm = useRef<ReactCodeMirrorRef>(null);
    const acciones = useRef({ onProbar, onGuardar });
    acciones.current = { onProbar, onGuardar };
    const oscuro = useModoOscuro();

    useImperativeHandle(ref, () => ({
        insertar: (texto: string) => {
            const vista = cm.current?.view;
            if (!vista) { onChange(valor + texto); return; }
            const { from, to } = vista.state.selection.main;
            vista.dispatch({ changes: { from, to, insert: texto }, selection: { anchor: from + texto.length }, scrollIntoView: true });
            vista.focus();
        },
        enfocar: () => cm.current?.view?.focus(),
    }), [onChange, valor]);

    // Las extensiones cambian solo si cambia el esquema o las variables (no en cada tecla).
    const extensiones = useMemo(() => {
        const schema: Record<string, Completion[]> = {};
        for (const tabla of esquema) {
            schema[tabla.nombreTabla] = tabla.campos.map(c => ({
                label: c.nombreCampo,
                apply: identificador(c.nombreCampo),
                type: 'property',
                detail: c.tipo,
            }));
        }
        const completarVariables = (contexto: any) => {
            const previo = contexto.matchBefore(/\{\{[A-Za-zÑñ_]*$/);
            if (!previo) return null;
            return {
                from: previo.from,
                options: variables.map(v => ({ label: `{{${v}}}`, type: 'variable', detail: 'variable' })),
                validFor: /^\{\{[A-Za-zÑñ_]*$/,
            };
        };
        // Columnas de las tablas del FROM/JOIN sin escribir la tabla delante (la sugerencia propia de CodeMirror solo las
        // ofrece después de "tabla.").
        const porNombre = new Map(esquema.map(t => [t.nombreTabla.toLowerCase(), t]));
        const completarColumnas = (contexto: any) => {
            const palabra = contexto.matchBefore(/"?[A-Za-z_][\w$]*$/);
            if (!palabra && !contexto.explicit) return null;
            const desde = palabra ? palabra.from : contexto.pos;
            if (desde > 0 && contexto.state.sliceDoc(desde - 1, desde) === '.') return null;
            // Después de FROM o JOIN va una tabla, no una columna.
            if (/\b(?:FROM|JOIN)\s+$/i.test(contexto.state.sliceDoc(Math.max(0, desde - 12), desde))) return null;
            const conComillas = !!palabra && palabra.text.startsWith('"');
            const vistas = new Set<string>();
            const opciones: Completion[] = [];
            for (const nombre of tablasDelTexto(contexto.state.doc.toString())) {
                const tabla = porNombre.get(nombre.toLowerCase());
                if (!tabla || vistas.has(tabla.nombreTabla)) continue;
                vistas.add(tabla.nombreTabla);
                for (const c of tabla.campos) {
                    opciones.push({
                        label: c.nombreCampo,
                        apply: conComillas ? c.nombreCampo : identificador(c.nombreCampo),
                        type: 'property',
                        detail: `${tabla.nombreTabla} · ${c.tipo}`,
                        boost: 2,
                    });
                }
            }
            if (opciones.length === 0) return null;
            return { from: conComillas ? desde + 1 : desde, options: opciones, validFor: /^[\w$]*$/ };
        };
        const lenguaje = sql({ dialect: PostgreSQL, schema, upperCaseKeywords: true });
        return [
            lenguaje,
            lenguaje.language.data.of({ autocomplete: completarVariables }),
            lenguaje.language.data.of({ autocomplete: completarColumnas }),
            oscuro ? temaOscuro : temaClaro,
            EditorView.lineWrapping,
            lintGutter(),
            Prec.highest(keymap.of([
                { key: 'Mod-Enter', run: () => { acciones.current.onProbar?.(); return true; } },
                { key: 'Mod-s', run: () => { acciones.current.onGuardar?.(); return true; }, preventDefault: true },
            ])),
            EditorView.contentAttributes.of({ 'aria-label': 'Consulta SQL' }),
        ];
    }, [esquema, variables, oscuro]);

    // La validación la hace el servidor (con retardo) sobre el texto actual: acá solo se marcan sus problemas.
    useEffect(() => {
        const vista = cm.current?.view;
        if (!vista) return;
        const largo = vista.state.doc.length;
        const marcas: Diagnostic[] = problemas
            .filter(p => p.desde !== undefined && p.hasta !== undefined && p.desde <= largo)
            .map(p => ({
                from: p.desde!,
                to: Math.min(largo, Math.max(p.hasta!, p.desde! + 1)),
                severity: p.severidad === 'error' ? 'error' : 'warning',
                message: p.mensaje,
            }));
        vista.dispatch(setDiagnostics(vista.state, marcas));
    }, [problemas]);

    return (
        <CodeMirror
            ref={cm}
            value={valor}
            onChange={onChange}
            extensions={extensiones}
            editable={!soloLectura}
            readOnly={soloLectura}
            theme="none"
            height={alto}
            className="h-full"
            basicSetup={{ highlightActiveLine: !soloLectura, foldGutter: false, searchKeymap: true, autocompletion: true, closeBrackets: true }}
        />
    );
});

export default EditorSQL;
