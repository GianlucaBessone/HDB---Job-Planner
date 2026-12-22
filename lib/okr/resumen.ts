/**
 * Resumen de Objetivos e indicadores (fase 11): lo que la dirección mira primero. Reemplaza al Tablero estratégico.
 * Lógica pura: recibe las mismas filas que las pestañas (objetivos, indicadores y planes) y cuenta.
 */
import type { KpiFila, OkrFila, PlanFila } from './tipos';

export const MAXIMO_LISTA_RESUMEN = 8;

export type EstadoResumen = 'cumple' | 'enRiesgo' | 'noCumple' | 'sinDatos';

export interface ConteoEstados {
    cumple: number;
    enRiesgo: number;
    noCumple: number;
    sinDatos: number;
    total: number;
}

export interface FilaMatriz extends ConteoEstados {
    /** null: indicadores sin área. */
    area: { id: string; nombre: string } | null;
}

export interface ResumenIndicadores {
    objetivos: { activos: number; avancePromedio: number | null; requierenAtencion: number };
    indicadores: ConteoEstados;
    /** Manuales activos con el último período cerrado sin registrar. */
    pendientes: number;
    /** Automáticos activos con el último período sin actualizar. */
    desactualizados: number;
    /** Automáticos activos cuya última actualización falló. */
    conError: number;
    desviosSinTratar: number;
    planesAbiertos: number;
    planesVencidos: number;
    planesPorVerificar: number;
    /** Una fila por área (ordenadas por nombre; "Sin área" al final). */
    matriz: FilaMatriz[];
    listas: {
        desvios: KpiFila[];
        pendientes: KpiFila[];
        conError: KpiFila[];
        planesVencidos: PlanFila[];
    };
    /** Cuántos hay en cada lista, aunque se muestren menos. */
    totales: { desvios: number; pendientes: number; conError: number; planesVencidos: number };
}

export function estadoResumen(k: Pick<KpiFila, 'estadoCumplimiento'>): EstadoResumen {
    if (k.estadoCumplimiento === 'Cumple') return 'cumple';
    if (k.estadoCumplimiento === 'En Riesgo') return 'enRiesgo';
    if (k.estadoCumplimiento === 'No Cumple') return 'noCumple';
    return 'sinDatos';
}

const vacio = (): ConteoEstados => ({ cumple: 0, enRiesgo: 0, noCumple: 0, sinDatos: 0, total: 0 });

const planAbierto = (p: PlanFila) => p.estado === 'Pendiente' || p.estado === 'En Curso';

export function resumirIndicadores(entrada: { okrs: readonly OkrFila[]; kpis: readonly KpiFila[]; planes: readonly PlanFila[] }): ResumenIndicadores {
    const okrs = entrada.okrs.filter(o => o.estado === 'Activo');
    const conAvance = okrs.filter(o => o.conDatos > 0);
    const avancePromedio = conAvance.length > 0 ? Math.round(conAvance.reduce((s, o) => s + o.porcentajeAvance, 0) / conAvance.length) : null;

    const kpis = entrada.kpis.filter(k => k.estado === 'Activo' && !k.eliminadoEn);
    const indicadores = vacio();
    const porArea = new Map<string, FilaMatriz>();
    for (const k of kpis) {
        const e = estadoResumen(k);
        indicadores[e] += 1;
        indicadores.total += 1;
        const clave = k.area?.id ?? '';
        if (!porArea.has(clave)) porArea.set(clave, { area: k.area ? { id: k.area.id, nombre: k.area.nombre } : null, ...vacio() });
        const fila = porArea.get(clave)!;
        fila[e] += 1;
        fila.total += 1;
    }
    const matriz = Array.from(porArea.values()).sort((a, b) => {
        if (!a.area) return 1;
        if (!b.area) return -1;
        return a.area.nombre.localeCompare(b.area.nombre, 'es');
    });

    const desvios = kpis.filter(k => k.desvioSinTratar);
    // Los que más períodos deben, primero.
    const pendientes = kpis.filter(k => !k.automatico && k.pendiente).sort((a, b) => b.faltantes - a.faltantes || a.codigoKpi.localeCompare(b.codigoKpi));
    const conError = kpis.filter(k => k.automatico && k.actualizacion?.estado === 'error');
    const desactualizados = kpis.filter(k => k.automatico && k.desactualizado).length;

    const abiertos = entrada.planes.filter(planAbierto);
    // Los más atrasados primero.
    const vencidos = abiertos.filter(p => p.vencimiento.estado === 'vencido').sort((a, b) => (a.vencimiento.dias ?? 0) - (b.vencimiento.dias ?? 0));
    const porVerificar = entrada.planes.filter(p => p.estado === 'Cerrado' && p.eficacia === 'Pendiente').length;

    const corto = <T,>(xs: T[]) => xs.slice(0, MAXIMO_LISTA_RESUMEN);
    return {
        objetivos: { activos: okrs.length, avancePromedio, requierenAtencion: okrs.filter(o => o.motivos.length > 0).length },
        indicadores,
        pendientes: pendientes.length,
        desactualizados,
        conError: conError.length,
        desviosSinTratar: desvios.length,
        planesAbiertos: abiertos.length,
        planesVencidos: vencidos.length,
        planesPorVerificar: porVerificar,
        matriz,
        listas: { desvios: corto(desvios), pendientes: corto(pendientes), conError: corto(conError), planesVencidos: corto(vencidos) },
        totales: { desvios: desvios.length, pendientes: pendientes.length, conError: conError.length, planesVencidos: vencidos.length },
    };
}
