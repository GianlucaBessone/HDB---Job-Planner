'use client';

/**
 * Editor de la fórmula de un campo calculado (CodeMirror 6, como el editor SQL): colores para funciones, columnas,
 * textos, números y variables; autocompletado de funciones (con su firma y ayuda), columnas de las tablas de la
 * consulta y variables del sistema; marca en línea del error y de las columnas que no existen.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { StreamLanguage } from '@codemirror/language';
import { autocompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { EditorView, keymap } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { FUNCIONES_FORMULA, type ErrorFormula } from '@/lib/datos/formulas';
import { useModoOscuro } from '@/lib/useModoOscuro';
import { temaEditor } from '../EditorSQL';

export interface ColumnaFormula {
    alias: string;
    tabla: string;
    campo: string;
    tipoTexto: string;
}

export interface EditorFormulaHandle {
    /** Inserta texto en el cursor (o reemplaza la selección); con `cursor`, deja el cursor ahí dentro del texto. */
    insertar: (texto: string, cursor?: number) => void;
}

interface Props {
    valor: string;
    onChange: (valor: string) => void;
    columnas: ColumnaFormula[];
    variables: string[];
    error: ErrorFormula | null;
    avisos: { mensaje: string; desde: number; hasta: number }[];
    soloLectura?: boolean;
    etiqueta?: string;
}

const NOMBRES = new Set(FUNCIONES_FORMULA.map(f => f.nombre));

/** Resaltado: lo mismo que lee el analizador de fórmulas, en pocas reglas. */
const lenguajeFormula = StreamLanguage.define<{ dentro: false }>({
    startState: () => ({ dentro: false }),
    token(stream) {
        if (stream.eatSpace()) return null;
        if (stream.match(/^\{\{[^{}]*\}\}/)) return 'variableName.special';
        if (stream.match(/^'(?:[^']|'')*'?/) || stream.match(/^"(?:[^"]|"")*"?/)) return 'string';
        if (stream.match(/^\d+(?:\.\d+)?/)) return 'number';
        const palabra = stream.match(/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ_][\wÁÉÍÓÚÜÑáéíóúüñ]*/) as RegExpMatchArray | null;
        if (palabra) {
            const texto = palabra[0];
            if (stream.peek() === '.') return 'variableName';
            if (/^(VERDADERO|FALSO)$/i.test(texto)) return 'bool';
            const nombre = texto.toUpperCase().replace(/Ñ/g, 'NI').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (NOMBRES.has(nombre)) return 'function(variableName)';
            return 'propertyName';
        }
        if (stream.match(/^(<>|!=|<=|>=|[+\-*/&=<>])/)) return 'operator';
        stream.next();
        return 'punctuation';
    },
});

const estilo = EditorView.theme({
    '&': { minHeight: '68px', border: '1px solid rgb(var(--border))', borderRadius: '6px' },
    '&.cm-focused': { borderColor: 'rgb(var(--brand-500))', boxShadow: '0 0 0 1px rgb(var(--brand-500))' },
    '.cm-content': { padding: '6px 2px' },
    '.cm-scroller': { borderRadius: '6px' },
});

const EditorFormula = forwardRef<EditorFormulaHandle, Props>(function EditorFormula(
    { valor, onChange, columnas, variables, error, avisos, soloLectura, etiqueta = 'Fórmula' },
    ref
) {
    const cm = useRef<ReactCodeMirrorRef>(null);
    const oscuro = useModoOscuro();

    useImperativeHandle(ref, () => ({
        insertar: (texto: string, cursor?: number) => {
            const vista = cm.current?.view;
            if (!vista) { onChange(valor + texto); return; }
            const { from, to } = vista.state.selection.main;
            vista.dispatch({ changes: { from, to, insert: texto }, selection: { anchor: from + (cursor ?? texto.length) }, scrollIntoView: true });
            vista.focus();
        },
    }), [onChange, valor]);

    const extensiones = useMemo(() => {
        const funciones: Completion[] = FUNCIONES_FORMULA.map(f => ({
            label: f.nombre,
            apply: `${f.nombre}(`,
            type: 'function',
            detail: f.firma,
            info: `${f.descripcion} Ejemplo: ${f.ejemplo}`,
            section: f.categoria,
        }));
        const campos: Completion[] = columnas.map(c => ({
            label: `${c.alias}.${c.campo}`,
            type: 'property',
            detail: `${c.tabla} · ${c.tipoTexto}`,
            boost: 1,
        }));
        const completar = (contexto: CompletionContext) => {
            const variable = contexto.matchBefore(/\{\{[A-Za-zÑñ_]*$/);
            if (variable) {
                return { from: variable.from, options: variables.map(v => ({ label: `{{${v}}}`, type: 'variable', detail: 'variable' })), validFor: /^\{\{[A-Za-zÑñ_]*$/ };
            }
            const palabra = contexto.matchBefore(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ_][\wÁÉÍÓÚÜÑáéíóúüñ]*(\.[\w]*)?$/);
            if (!palabra && !contexto.explicit) return null;
            // Dentro de un texto no se sugiere nada.
            const antes = contexto.state.sliceDoc(0, palabra ? palabra.from : contexto.pos);
            if (((antes.match(/'/g) ?? []).length % 2) === 1) return null;
            return { from: palabra ? palabra.from : contexto.pos, options: palabra?.text.includes('.') ? campos : [...funciones, ...campos], validFor: /^[\wÁÉÍÓÚÜÑáéíóúüñ.]*$/ };
        };
        return [
            lenguajeFormula,
            autocompletion({ override: [completar], activateOnTyping: true }),
            temaEditor(oscuro),
            estilo,
            EditorView.lineWrapping,
            // Enter no agrega líneas: la fórmula se lee en un renglón (puede ocupar varios al ajustarse).
            Prec.highest(keymap.of([{ key: 'Enter', run: () => true }])),
            EditorView.contentAttributes.of({ 'aria-label': etiqueta }),
        ];
    }, [columnas, variables, oscuro, etiqueta]);

    useEffect(() => {
        const vista = cm.current?.view;
        if (!vista) return;
        const largo = vista.state.doc.length;
        const marcas: Diagnostic[] = [];
        if (error && valor.trim()) {
            const desde = Math.min(error.desde, largo);
            marcas.push({ from: desde, to: Math.min(largo, Math.max(error.hasta, desde + 1)), severity: 'error', message: error.mensaje });
        }
        for (const a of avisos) {
            if (a.desde <= largo) marcas.push({ from: a.desde, to: Math.min(largo, Math.max(a.hasta, a.desde + 1)), severity: 'warning', message: a.mensaje });
        }
        vista.dispatch(setDiagnostics(vista.state, marcas));
    }, [error, avisos, valor]);

    return (
        <CodeMirror
            ref={cm}
            value={valor}
            onChange={onChange}
            extensions={extensiones}
            editable={!soloLectura}
            readOnly={soloLectura}
            theme="none"
            basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false, highlightActiveLineGutter: false, autocompletion: false, closeBrackets: true, searchKeymap: false }}
        />
    );
});

export default EditorFormula;
