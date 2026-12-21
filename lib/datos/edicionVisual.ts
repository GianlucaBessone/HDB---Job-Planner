/**
 * Cambios sobre una definición visual (versión 2), como funciones puras: el editor por pasos las usa para agregar,
 * quitar y mover elementos sin dejar referencias colgadas (una columna de una tabla que ya no está, un orden por una
 * columna quitada). Sin React ni Prisma, para poder probarlas.
 */
import {
    agregarUnionSugerida,
    aliasesDe,
    aliasPara,
    definicionVacia,
    esFecha,
    grupoVacio,
    nuevoId,
    unionesSugeridas,
    type ColumnaVisual,
    type DefinicionVisualV2,
    type DimensionVisual,
    type FuncionMedida,
    type GrupoFiltro,
    type MedidaVisual,
    type OperadorFiltro,
    type OrdenVisual,
    type RefCampo,
    type ReglaFiltro,
    type TablaConCampos,
    type TipoCampo,
    type UnionVisual,
} from './compilador';

type Def = DefinicionVisualV2;

// ─── Datos y uniones ─────────────────────────────────────────────────────────

/** Empieza la consulta desde esta tabla. Lo armado antes se descarta, porque depende de las tablas. */
export function conTablaPrincipal(def: Def, tabla: string): Def {
    return { ...definicionVacia(), tabla: { tabla, alias: aliasPara(tabla, []) }, limite: def.limite };
}

/**
 * Une una tabla a la consulta. Si el diccionario tiene una clave foránea entre ella y una tabla de la consulta, la
 * condición sale completa; si no, queda para completar (y la consulta no compila hasta entonces).
 */
export function agregarUnion(def: Def, tabla: string, tablas: TablaConCampos[]): { def: Def; union: UnionVisual } {
    const sugerida = unionesSugeridas(def, tablas).find(s => s.tabla === tabla);
    if (sugerida) return agregarUnionSugerida(def, sugerida, tablas);
    const union: UnionVisual = { id: nuevoId('u'), tabla, alias: aliasPara(tabla, aliasesDe(def).map(a => a.alias)), tipo: 'izquierda', condiciones: [] };
    return { def: { ...def, uniones: [...def.uniones, union] }, union };
}

export function actualizarUnion(def: Def, id: string, cambios: Partial<Omit<UnionVisual, 'id'>>): Def {
    return { ...def, uniones: def.uniones.map(u => (u.id === id ? { ...u, ...cambios } : u)) };
}

/**
 * Quita una unión y todo lo que dependía de ella: las uniones posteriores que se unían a través suyo y las columnas,
 * filtros, medidas, agrupaciones y órdenes que usaban sus columnas.
 */
export function quitarUnion(def: Def, id: string): Def {
    const union = def.uniones.find(u => u.id === id);
    if (!union) return def;
    const quitados = new Set([union.alias]);
    let uniones = def.uniones.filter(u => u.id !== id);
    for (let cambio = true; cambio;) {
        cambio = false;
        uniones = uniones.filter(u => {
            const depende = u.condiciones.some(c => quitados.has(c.desde.alias));
            if (depende) { quitados.add(u.alias); cambio = true; }
            return !depende;
        });
    }
    return sinReferenciasA({ ...def, uniones }, quitados);
}

/** Lo que se pierde al quitar una unión, para avisarlo antes. */
export function dependenciasDeUnion(def: Def, id: string): { uniones: string[]; elementos: number } {
    const despues = quitarUnion(def, id);
    const quedan = new Set(despues.uniones.map(u => u.id));
    const contar = (d: Def) => d.columnas.length + d.resumen.medidas.length + d.resumen.dimensiones.length + d.orden.length + reglas(d.filtros).length;
    return {
        uniones: def.uniones.filter(u => u.id !== id && !quedan.has(u.id)).map(u => `${u.tabla} (${u.alias})`),
        elementos: contar(def) - contar(despues),
    };
}

const reglas = (g: GrupoFiltro): ReglaFiltro[] => g.reglas.flatMap(r => (r.tipo === 'grupo' ? reglas(r) : [r]));

function sinReferenciasA(def: Def, aliases: Set<string>): Def {
    const usa = (r?: RefCampo | null) => !!r && aliases.has(r.alias);
    const columnas = def.columnas.filter(c => !usa(c.ref));
    const medidas = def.resumen.medidas.filter(m => !usa(m.ref));
    const dimensiones = def.resumen.dimensiones.filter(d => !usa(d.ref));
    const ids = new Set([...columnas, ...medidas, ...dimensiones].map(x => x.id));
    return {
        ...def,
        columnas,
        filtros: filtrarReglas(def.filtros, r => !usa(r.ref)),
        resumen: { medidas, dimensiones },
        orden: def.orden.filter(o => (o.salida ? ids.has(o.salida) : !usa(o.ref))),
    };
}

/** Cambia el alias de una tabla en toda la definición. Devuelve null si no es válido o ya está en uso. */
export function renombrarAlias(def: Def, viejo: string, nuevo: string): Def | null {
    const n = nuevo.trim();
    if (n === viejo) return def;
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(n) || aliasesDe(def).some(a => a.alias === n)) return null;
    const ref = <T extends RefCampo | null | undefined>(r: T): T => (r && r.alias === viejo ? { ...r, alias: n } : r);
    const grupo = (g: GrupoFiltro): GrupoFiltro => ({ ...g, reglas: g.reglas.map(r => (r.tipo === 'grupo' ? grupo(r) : { ...r, ref: ref(r.ref) })) });
    return {
        ...def,
        tabla: def.tabla && def.tabla.alias === viejo ? { ...def.tabla, alias: n } : def.tabla,
        uniones: def.uniones.map(u => ({
            ...u,
            alias: u.alias === viejo ? n : u.alias,
            condiciones: u.condiciones.map(c => ({ desde: ref(c.desde), hasta: ref(c.hasta) })),
        })),
        columnas: def.columnas.map(c => ({ ...c, ref: ref(c.ref) })),
        filtros: grupo(def.filtros),
        resumen: {
            medidas: def.resumen.medidas.map(m => ({ ...m, ref: ref(m.ref) })),
            dimensiones: def.resumen.dimensiones.map(d => ({ ...d, ref: ref(d.ref) })),
        },
        orden: def.orden.map(o => ({ ...o, ref: ref(o.ref) })),
    };
}

// ─── Columnas ────────────────────────────────────────────────────────────────

export function agregarColumnas(def: Def, refs: RefCampo[]): { def: Def; ids: string[] } {
    const ya = new Set(def.columnas.map(c => `${c.ref.alias}.${c.ref.campo}`));
    const nuevas: ColumnaVisual[] = refs.filter(r => !ya.has(`${r.alias}.${r.campo}`)).map(ref => ({ id: nuevoId('c'), ref }));
    return { def: { ...def, columnas: [...def.columnas, ...nuevas] }, ids: nuevas.map(c => c.id) };
}

export function moverColumna(def: Def, desde: number, hasta: number): Def {
    if (desde === hasta || desde < 0 || hasta < 0 || desde >= def.columnas.length || hasta >= def.columnas.length) return def;
    const columnas = [...def.columnas];
    const [c] = columnas.splice(desde, 1);
    columnas.splice(hasta, 0, c);
    return { ...def, columnas };
}

// ─── Filtros ─────────────────────────────────────────────────────────────────

/** Operador con el que empieza un filtro nuevo, según el tipo de la columna. */
export function operadorInicial(tipo: TipoCampo | undefined): OperadorFiltro {
    if (tipo === 'logico') return 'verdadero';
    if (esFecha(tipo)) return 'mayor_igual';
    return 'igual';
}

function mapearGrupo(g: GrupoFiltro, fn: (g: GrupoFiltro) => GrupoFiltro): GrupoFiltro {
    const hijo = { ...g, reglas: g.reglas.map(r => (r.tipo === 'grupo' ? mapearGrupo(r, fn) : r)) };
    return fn(hijo);
}

function filtrarReglas(g: GrupoFiltro, conservar: (r: ReglaFiltro) => boolean): GrupoFiltro {
    return { ...g, reglas: g.reglas.filter(r => r.tipo === 'grupo' || conservar(r)).map(r => (r.tipo === 'grupo' ? filtrarReglas(r, conservar) : r)) };
}

export function agregarRegla(def: Def, grupoId: string, ref: RefCampo): { def: Def; id: string } {
    const regla: ReglaFiltro = { id: nuevoId('r'), tipo: 'regla', ref, operador: operadorInicial(ref.tipo) };
    return { def: { ...def, filtros: mapearGrupo(def.filtros, g => (g.id === grupoId ? { ...g, reglas: [...g.reglas, regla] } : g)) }, id: regla.id };
}

/** Grupo nuevo dentro de otro, con el conector contrario (lo útil es mezclar Y con O). */
export function agregarGrupo(def: Def, grupoId: string): { def: Def; id: string } {
    let id = '';
    const filtros = mapearGrupo(def.filtros, g => {
        if (g.id !== grupoId) return g;
        const nuevo = grupoVacio(g.union === 'Y' ? 'O' : 'Y');
        id = nuevo.id;
        return { ...g, reglas: [...g.reglas, nuevo] };
    });
    return { def: { ...def, filtros }, id };
}

export function alternarConector(def: Def, grupoId: string): Def {
    return { ...def, filtros: mapearGrupo(def.filtros, g => (g.id === grupoId ? { ...g, union: g.union === 'Y' ? 'O' : 'Y' } : g)) };
}

export function actualizarRegla(def: Def, id: string, cambios: Partial<Omit<ReglaFiltro, 'id' | 'tipo'>>): Def {
    const grupo = (g: GrupoFiltro): GrupoFiltro => ({ ...g, reglas: g.reglas.map(r => (r.tipo === 'grupo' ? grupo(r) : r.id === id ? { ...r, ...cambios } : r)) });
    return { ...def, filtros: grupo(def.filtros) };
}

/** Quita una regla o un grupo (con lo que tenga adentro). El grupo raíz no se quita: se vacía. */
export function quitarFiltro(def: Def, id: string): Def {
    if (def.filtros.id === id) return { ...def, filtros: { ...def.filtros, reglas: [] } };
    const grupo = (g: GrupoFiltro): GrupoFiltro => ({ ...g, reglas: g.reglas.filter(r => r.id !== id).map(r => (r.tipo === 'grupo' ? grupo(r) : r)) });
    return { ...def, filtros: grupo(def.filtros) };
}

export function buscarRegla(def: Def, id: string): ReglaFiltro | null {
    return reglas(def.filtros).find(r => r.id === id) ?? null;
}

// ─── Resumen y orden ─────────────────────────────────────────────────────────

export function agregarMedida(def: Def, funcion: FuncionMedida, ref?: RefCampo): { def: Def; id: string } {
    const medida: MedidaVisual = { id: nuevoId('m'), funcion, ...(funcion === 'contar' ? {} : { ref }) };
    return { def: { ...def, resumen: { ...def.resumen, medidas: [...def.resumen.medidas, medida] } }, id: medida.id };
}

/** Agrupa por una columna; si es una fecha, por mes (agrupar por cada instante casi nunca es lo que se busca). */
export function agregarDimension(def: Def, ref: RefCampo): { def: Def; id: string } {
    const dimension: DimensionVisual = { id: nuevoId('d'), ref, ...(esFecha(ref.tipo) ? { fecha: 'mes' as const } : {}) };
    return { def: { ...def, resumen: { ...def.resumen, dimensiones: [...def.resumen.dimensiones, dimension] } }, id: dimension.id };
}

export function agregarOrden(def: Def, salida: string, direccion: 'asc' | 'desc' = 'asc'): { def: Def; id: string } {
    const orden: OrdenVisual = { id: nuevoId('o'), salida, direccion };
    return { def: { ...def, orden: [...def.orden.filter(o => o.salida !== salida), orden] }, id: orden.id };
}

export type TipoElemento = 'columna' | 'medida' | 'dimension' | 'orden';

/** Quita una columna, medida, agrupación u orden (y los órdenes que apuntaban a lo quitado). */
export function quitarElemento(def: Def, tipo: TipoElemento, id: string): Def {
    const orden = def.orden.filter(o => o.id !== id && o.salida !== id);
    switch (tipo) {
        case 'columna': return { ...def, columnas: def.columnas.filter(c => c.id !== id), orden };
        case 'medida': return { ...def, resumen: { ...def.resumen, medidas: def.resumen.medidas.filter(m => m.id !== id) }, orden };
        case 'dimension': return { ...def, resumen: { ...def.resumen, dimensiones: def.resumen.dimensiones.filter(d => d.id !== id) }, orden };
        case 'orden': return { ...def, orden };
    }
}

export function actualizarColumna(def: Def, id: string, cambios: Partial<Omit<ColumnaVisual, 'id'>>): Def {
    return { ...def, columnas: def.columnas.map(c => (c.id === id ? { ...c, ...cambios } : c)) };
}

export function actualizarMedida(def: Def, id: string, cambios: Partial<Omit<MedidaVisual, 'id'>>): Def {
    return {
        ...def,
        resumen: {
            ...def.resumen,
            medidas: def.resumen.medidas.map(m => {
                if (m.id !== id) return m;
                const sig = { ...m, ...cambios };
                if (sig.funcion === 'contar') delete sig.ref;
                return sig;
            }),
        },
    };
}

export function actualizarDimension(def: Def, id: string, cambios: Partial<Omit<DimensionVisual, 'id'>>): Def {
    return {
        ...def,
        resumen: {
            ...def.resumen,
            dimensiones: def.resumen.dimensiones.map(d => {
                if (d.id !== id) return d;
                const sig = { ...d, ...cambios };
                if (!esFecha(sig.ref.tipo) || !sig.fecha) delete sig.fecha;
                return sig;
            }),
        },
    };
}

export function actualizarOrden(def: Def, id: string, cambios: Partial<Omit<OrdenVisual, 'id'>>): Def {
    return { ...def, orden: def.orden.map(o => (o.id === id ? { ...o, ...cambios } : o)) };
}

/** Deja de resumir: quita medidas y agrupaciones (y los órdenes por ellas). */
export function sinResumen(def: Def): Def {
    const ids = new Set([...def.resumen.medidas, ...def.resumen.dimensiones].map(x => x.id));
    return { ...def, resumen: { medidas: [], dimensiones: [] }, orden: def.orden.filter(o => !o.salida || !ids.has(o.salida)) };
}
