/**
 * Borrador de dataset que otra pantalla (el diccionario de datos) deja para abrir el formulario
 * de Datasets ya completado. Vive en sessionStorage: no se guarda nada hasta que la persona
 * confirma el formulario, y se consume una sola vez.
 */
const CLAVE = 'sgi:borrador-dataset';

export interface BorradorDataset {
    nombre: string;
    descripcion: string;
    modoConsulta: 'SQL';
    consultaSQL: string;
}

export function guardarBorradorDataset(borrador: BorradorDataset): void {
    sessionStorage.setItem(CLAVE, JSON.stringify(borrador));
}

/** Devuelve el borrador pendiente y lo borra. */
export function tomarBorradorDataset(): BorradorDataset | null {
    let crudo: string | null = null;
    try {
        crudo = sessionStorage.getItem(CLAVE);
        sessionStorage.removeItem(CLAVE);
        if (!crudo) return null;
        const b = JSON.parse(crudo);
        if (typeof b?.consultaSQL !== 'string' || !b.consultaSQL.trim()) return null;
        return {
            nombre: typeof b.nombre === 'string' ? b.nombre.slice(0, 200) : '',
            descripcion: typeof b.descripcion === 'string' ? b.descripcion.slice(0, 2000) : '',
            modoConsulta: 'SQL',
            consultaSQL: b.consultaSQL,
        };
    } catch {
        return null;
    }
}
