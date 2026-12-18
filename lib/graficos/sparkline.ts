/** Geometría de una línea de tendencia en un área chica (SVG). Lógica pura, sin DOM. */

export interface GeometriaSparkline {
    /** Atributo `d` del trazo (vacío si no hay al menos un valor). */
    ruta: string;
    /** Altura de la línea de objetivo, si está dentro del rango dibujado. */
    objetivoY: number | null;
    /** Último punto, para marcarlo. */
    ultimo: { x: number; y: number } | null;
    minimo: number;
    maximo: number;
}

function redondear(n: number) {
    return Math.round(n * 100) / 100;
}

/**
 * Escala los valores al área `ancho`×`alto` con un margen para que el trazo no se corte.
 * Los vacíos cortan la línea. El objetivo entra en la escala para que siempre se vea.
 */
export function geometriaSparkline(
    valores: Array<number | null | undefined>,
    ancho: number,
    alto: number,
    opciones: { objetivo?: number | null; margen?: number } = {}
): GeometriaSparkline {
    const margen = opciones.margen ?? 2;
    const numeros = valores.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const objetivo = typeof opciones.objetivo === 'number' && Number.isFinite(opciones.objetivo) ? opciones.objetivo : null;
    if (numeros.length === 0) return { ruta: '', objetivoY: null, ultimo: null, minimo: 0, maximo: 0 };

    const escala = objetivo === null ? numeros : numeros.concat(objetivo);
    let minimo = Math.min(...escala);
    let maximo = Math.max(...escala);
    if (minimo === maximo) {
        minimo -= 1;
        maximo += 1;
    }
    const y = (v: number) => redondear(margen + (1 - (v - minimo) / (maximo - minimo)) * (alto - 2 * margen));
    const paso = valores.length > 1 ? (ancho - 2 * margen) / (valores.length - 1) : 0;
    const x = (i: number) => redondear(valores.length > 1 ? margen + i * paso : ancho / 2);

    let ruta = '';
    let enTrazo = false;
    let ultimo: { x: number; y: number } | null = null;
    valores.forEach((v, i) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
            enTrazo = false;
            return;
        }
        const px = x(i);
        const py = y(v);
        ruta += `${enTrazo ? 'L' : 'M'}${px} ${py}`;
        enTrazo = true;
        ultimo = { x: px, y: py };
    });
    // Un único punto: un trazo mínimo para que se vea
    if (numeros.length === 1 && ultimo) {
        const u = ultimo as { x: number; y: number };
        ruta = `M${redondear(u.x - 0.5)} ${u.y}L${redondear(u.x + 0.5)} ${u.y}`;
    }
    return { ruta, objetivoY: objetivo === null ? null : y(objetivo), ultimo, minimo, maximo };
}
