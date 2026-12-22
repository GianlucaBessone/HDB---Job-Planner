/**
 * Libro de Excel (.xlsx) con estilos: colores, negrita, bordes, paneles fijos y configuración de impresión.
 * La edición libre de `xlsx` no escribe estilos, así que acá se arma el XML de cada hoja y se usa solo su
 * empaquetador zip (CFB). No agrega dependencias.
 */

export type ValorCelda = string | number | null | undefined;

export interface Estilo {
    negrita?: boolean;
    cursiva?: boolean;
    tamano?: number;
    /** Color de fuente RRGGBB. */
    color?: string;
    /** Color de fondo RRGGBB. */
    fondo?: string;
    alinear?: 'left' | 'center' | 'right';
    /** Ajusta el texto en varias líneas. */
    ajustar?: boolean;
    /** Deja un margen entre el texto y el borde (con alineación izquierda o derecha). */
    sangria?: boolean;
    /** Borde fino en los cuatro lados. */
    borde?: boolean;
    /** Borde izquierdo grueso: separa grupos de columnas. */
    separador?: boolean;
    /** Formato de número (por ejemplo "0.00"). */
    formato?: string;
}

export interface Celda {
    v: ValorCelda;
    e?: Estilo;
}

export interface Hoja {
    nombre: string;
    filas: (Celda | ValorCelda)[][];
    anchos: number[];
    /** Alto en puntos de algunas filas (índice desde 0). */
    altos?: Record<number, number>;
    /** Rangos combinados: [fila, columna, filaFin, columnaFin], desde 0. */
    combinadas?: [number, number, number, number][];
    /** Filas y columnas que quedan fijas al desplazarse. */
    fijar?: { filas: number; columnas: number };
    /** Filtro automático: [filaEncabezado, columna, filaFin, columnaFin], desde 0. */
    filtro?: [number, number, number, number];
    /** Filas que se repiten en cada página impresa (desde 0, inclusive). */
    repetirFilas?: [number, number];
    /** Color de la pestaña RRGGBB. */
    colorPestana?: string;
}

/** Letra de una columna (0 → A, 26 → AA). */
export function columnaExcel(c: number): string {
    let s = '';
    for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
}

const ref = (r: number, c: number) => `${columnaExcel(c)}${r + 1}`;

export function escaparXml(s: string): string {
    return s
        // Caracteres de control que XML no admite
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const esCelda = (x: Celda | ValorCelda): x is Celda => typeof x === 'object' && x !== null;

/** Junta los estilos usados y le da a cada uno su índice en styles.xml. */
class Estilos {
    private fuentes = ['<font><sz val="10"/><name val="Calibri"/></font>'];
    private rellenos = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    private bordes = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
    private formatos: string[] = [];
    private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    private indices = new Map<string, number>();

    private agregar(lista: string[], xml: string): number {
        const i = lista.indexOf(xml);
        return i >= 0 ? i : lista.push(xml) - 1;
    }

    indice(e?: Estilo): number {
        if (!e) return 0;
        const clave = JSON.stringify(e, Object.keys(e).sort());
        const previo = this.indices.get(clave);
        if (previo !== undefined) return previo;

        const fuente = this.agregar(this.fuentes,
            `<font>${e.negrita ? '<b/>' : ''}${e.cursiva ? '<i/>' : ''}<sz val="${e.tamano ?? 10}"/>${e.color ? `<color rgb="FF${e.color}"/>` : ''}<name val="Calibri"/></font>`);
        const relleno = e.fondo
            ? this.agregar(this.rellenos, `<fill><patternFill patternType="solid"><fgColor rgb="FF${e.fondo}"/><bgColor indexed="64"/></patternFill></fill>`)
            : 0;
        const fino = '<color rgb="FFCBD5E1"/>';
        const borde = e.borde || e.separador
            ? this.agregar(this.bordes,
                `<border>${e.separador ? '<left style="medium"><color rgb="FF475569"/></left>' : `<left style="thin">${fino}</left>`}` +
                `<right style="thin">${fino}</right><top style="thin">${fino}</top><bottom style="thin">${fino}</bottom><diagonal/></border>`)
            : 0;
        const formato = e.formato ? 164 + this.agregar(this.formatos, e.formato) : 0;
        const alineacion = `<alignment vertical="center"${e.alinear ? ` horizontal="${e.alinear}"` : ''}${e.sangria ? ' indent="1"' : ''}${e.ajustar ? ' wrapText="1"' : ''}/>`;
        const i = this.xfs.push(
            `<xf numFmtId="${formato}" fontId="${fuente}" fillId="${relleno}" borderId="${borde}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${alineacion}</xf>`
        ) - 1;
        this.indices.set(clave, i);
        return i;
    }

    xml(): string {
        const lista = (tag: string, xs: string[]) => `<${tag} count="${xs.length}">${xs.join('')}</${tag}>`;
        return `${CABECERA}<styleSheet xmlns="${NS}">` +
            (this.formatos.length ? lista('numFmts', this.formatos.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escaparXml(f)}"/>`)) : '') +
            lista('fonts', this.fuentes) + lista('fills', this.rellenos) + lista('borders', this.bordes) +
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
            lista('cellXfs', this.xfs) +
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    }
}

const CABECERA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function xmlHoja(h: Hoja, estilos: Estilos, activa: boolean): string {
    const filas = h.filas.map((fila, r) => {
        const celdas = fila.map((x, c) => {
            const { v, e } = esCelda(x) ? x : { v: x, e: undefined };
            const s = estilos.indice(e);
            if (v === null || v === undefined || v === '') return s ? `<c r="${ref(r, c)}" s="${s}"/>` : '';
            if (typeof v === 'number') return isFinite(v) ? `<c r="${ref(r, c)}" s="${s}"><v>${v}</v></c>` : '';
            // Texto en línea: nunca se interpreta como fórmula
            return `<c r="${ref(r, c)}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${escaparXml(v)}</t></is></c>`;
        }).join('');
        const alto = h.altos?.[r];
        return `<row r="${r + 1}"${alto ? ` ht="${alto}" customHeight="1"` : ''}>${celdas}</row>`;
    }).join('');

    const f = h.fijar;
    let panel = '';
    if (f && (f.filas || f.columnas)) {
        const zona = f.filas && f.columnas ? 'bottomRight' : f.filas ? 'bottomLeft' : 'topRight';
        panel = `<pane${f.columnas ? ` xSplit="${f.columnas}"` : ''}${f.filas ? ` ySplit="${f.filas}"` : ''} topLeftCell="${ref(f.filas, f.columnas)}" activePane="${zona}" state="frozen"/><selection pane="${zona}"/>`;
    }
    // El orden de los elementos lo exige el esquema de la hoja
    return `${CABECERA}<worksheet xmlns="${NS}">` +
        `<sheetPr>${h.colorPestana ? `<tabColor rgb="FF${h.colorPestana}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr>` +
        `<sheetViews><sheetView showGridLines="0" workbookViewId="0"${activa ? ' tabSelected="1"' : ''}>${panel}</sheetView></sheetViews>` +
        '<sheetFormatPr defaultRowHeight="15"/>' +
        `<cols>${h.anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
        `<sheetData>${filas}</sheetData>` +
        (h.filtro ? `<autoFilter ref="${ref(h.filtro[0], h.filtro[1])}:${ref(h.filtro[2], h.filtro[3])}"/>` : '') +
        (h.combinadas?.length ? `<mergeCells count="${h.combinadas.length}">${h.combinadas.map(m => `<mergeCell ref="${ref(m[0], m[1])}:${ref(m[2], m[3])}"/>`).join('')}</mergeCells>` : '') +
        '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
        '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
        '<headerFooter><oddFooter>&amp;L&amp;A&amp;RPágina &amp;P de &amp;N</oddFooter></headerFooter>' +
        '</worksheet>';
}

/** Archivos que forman el .xlsx (ruta → contenido XML). */
export function partesLibro(hojas: Hoja[]): Record<string, string> {
    const estilos = new Estilos();
    const partes: Record<string, string> = {};
    hojas.forEach((h, i) => { partes[`xl/worksheets/sheet${i + 1}.xml`] = xmlHoja(h, estilos, i === 0); });

    const cita = (n: string) => `'${n.replace(/'/g, "''")}'`;
    const definidos = hojas.map((h, i) =>
        (h.filtro ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escaparXml(cita(h.nombre))}!$${columnaExcel(h.filtro[1])}$${h.filtro[0] + 1}:$${columnaExcel(h.filtro[3])}$${h.filtro[2] + 1}</definedName>` : '') +
        (h.repetirFilas ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${escaparXml(cita(h.nombre))}!$${h.repetirFilas[0] + 1}:$${h.repetirFilas[1] + 1}</definedName>` : '')
    ).join('');

    partes['xl/workbook.xml'] = `${CABECERA}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>` +
        hojas.map((h, i) => `<sheet name="${escaparXml(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        `</sheets>${definidos ? `<definedNames>${definidos}</definedNames>` : ''}</workbook>`;
    partes['xl/_rels/workbook.xml.rels'] = `${CABECERA}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${hojas.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`;
    partes['xl/styles.xml'] = estilos.xml();
    partes['_rels/.rels'] = `${CABECERA}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    partes['[Content_Types].xml'] = `${CABECERA}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>` +
        hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.worksheet+xml"/>`).join('') + '</Types>';
    return partes;
}

/** Genera el .xlsx listo para descargar. */
export async function generarLibro(hojas: Hoja[]): Promise<Uint8Array> {
    const { CFB } = await import('xlsx');
    const zip = CFB.utils.cfb_new();
    const utf8 = new TextEncoder();
    const partes = partesLibro(hojas);
    // [Content_Types].xml va primero
    for (const ruta of Object.keys(partes).sort((a, b) => (a === '[Content_Types].xml' ? -1 : b === '[Content_Types].xml' ? 1 : a.localeCompare(b)))) {
        CFB.utils.cfb_add(zip, `/${ruta}`, utf8.encode(partes[ruta]));
    }
    return new Uint8Array(CFB.write(zip, { fileType: 'zip', type: 'array' }));
}
