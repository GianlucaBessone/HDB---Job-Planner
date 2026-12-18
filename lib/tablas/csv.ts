/**
 * Exportación a CSV compatible con Excel en español: separador `;`, coma decimal,
 * BOM UTF-8 y fin de línea CRLF (el mismo formato que ya usan Almacén y Datasets).
 */

export type ValorCSV = string | number | boolean | Date | null | undefined;

const SEPARADOR = ';';

function dos(n: number) {
    return String(n).padStart(2, '0');
}

/** Fecha local como `aaaa-mm-dd hh:mm` (Excel la reconoce como fecha). */
function fechaCSV(d: Date): string {
    if (Number.isNaN(d.getTime())) return '';
    const fecha = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
    const conHora = d.getHours() !== 0 || d.getMinutes() !== 0;
    return conHora ? `${fecha} ${dos(d.getHours())}:${dos(d.getMinutes())}` : fecha;
}

/**
 * Convierte un valor en una celda de CSV. Los textos que empiezan con `=`, `+`, `-`, `@`
 * o un tabulador se anteponen con un apóstrofo para que Excel no los ejecute como fórmula.
 */
export function celdaCSV(valor: ValorCSV): string {
    if (valor === null || valor === undefined) return '';
    if (valor instanceof Date) return fechaCSV(valor);
    if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor).replace('.', ',') : '';
    if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
    let texto = String(valor);
    if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
    if (/[";\r\n]/.test(texto)) texto = `"${texto.replace(/"/g, '""')}"`;
    return texto;
}

/** Arma el contenido completo del archivo, con BOM para que Excel lea bien los acentos. */
export function generarCSV(encabezados: string[], filas: ValorCSV[][]): string {
    const lineas = [encabezados.map(celdaCSV).join(SEPARADOR), ...filas.map(f => f.map(celdaCSV).join(SEPARADOR))];
    return '\uFEFF' + lineas.join('\r\n');
}

/** Nombre de archivo seguro con la fecha del día: `datasets_2026-12-18.csv`. */
export function nombreArchivoCSV(base: string, hoy: Date = new Date()): string {
    const limpio = base
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'exportacion';
    return `${limpio}_${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}.csv`;
}

/** Descarga un texto como archivo en el navegador. */
export function descargarArchivo(nombre: string, contenido: string, tipo = 'text/csv;charset=utf-8') {
    const blob = new Blob([contenido], { type: tipo });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
