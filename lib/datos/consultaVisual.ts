/**
 * Constructor visual de consultas: definición guardada en `Dataset.definicionVisual`
 * y su traducción a SQL. Es código puro (sin Prisma) para poder usarlo también
 * en el navegador.
 */

export interface DefinicionVisual {
    tablas: { nombreTabla: string; alias?: string }[];
    relaciones: {
        tablaOrigen: string;
        campoOrigen: string;
        tablaDestino: string;
        campoDestino: string;
        tipoJoin: 'INNER JOIN' | 'LEFT JOIN' | 'RIGHT JOIN' | 'FULL JOIN';
    }[];
    campos: {
        tabla: string;
        nombreCampo: string;
        alias?: string;
        funcion?: 'SUM' | 'COUNT' | 'AVG' | 'MIN' | 'MAX' | 'DISTINCT' | null;
    }[];
    filtros: {
        campo: string;         // tabla.campo
        operador: 'EQUAL' | 'NOT_EQUAL' | 'GREATER' | 'LESS' | 'GREATER_EQUAL' | 'LESS_EQUAL' | 'LIKE' | 'ILIKE' | 'NOT_LIKE' | 'IN' | 'NOT_IN' | 'BETWEEN' | 'IS_NULL' | 'IS_NOT_NULL';
        valor?: string;
        valor2?: string;       // Para BETWEEN
        conector?: 'AND' | 'OR';
    }[];
    agrupaciones: { campo: string }[];  // tabla.campo
    ordenamiento: { campo: string; direccion: 'ASC' | 'DESC' }[];
    limite?: number;
}

// ── Construir SQL desde definición visual ─────────────────────────────────

const TIPOS_JOIN = new Set(['INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN']);
const FUNCIONES = new Set(['SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'DISTINCT']);

export function construirSQLDesdeVisual(definicion: DefinicionVisual): string {
    if (!definicion.tablas || definicion.tablas.length === 0) {
        throw new Error('Se requiere al menos una tabla');
    }

    const camposValidos = (definicion.campos || []).filter(c => c && c.nombreCampo && c.nombreCampo.trim());
    if (camposValidos.length === 0) {
        throw new Error('Se requiere al menos un campo');
    }

    const partes: string[] = [];

    // SELECT
    const selectCampos = camposValidos.map(c => {
        const tablaRef = c.tabla ? `${q(c.tabla)}.` : '';
        const campo = `${tablaRef}${q(c.nombreCampo)}`;
        const aliasFinal = c.alias?.trim() || (c.funcion && c.funcion !== 'DISTINCT' ? `${c.nombreCampo}_${c.funcion.toLowerCase()}` : undefined);
        const aliasClausula = aliasFinal ? ` AS ${q(aliasFinal)}` : '';

        if (c.funcion) {
            if (!FUNCIONES.has(c.funcion)) throw new Error(`Función de agregación no válida: ${c.funcion}`);
            if (c.funcion === 'DISTINCT') {
                return `DISTINCT ${campo}${aliasClausula}`;
            }
            return `${c.funcion}(${campo})${aliasClausula}`;
        }

        return `${campo}${aliasClausula}`;
    });
    partes.push(`SELECT ${selectCampos.join(', ')}`);

    // FROM
    const tablaPrincipal = definicion.tablas[0];
    partes.push(`FROM ${q(tablaPrincipal.nombreTabla)}`);

    // JOINs - ignore incomplete relations
    if (definicion.relaciones && definicion.relaciones.length > 0) {
        for (const rel of definicion.relaciones) {
            if (!rel.tablaDestino || !rel.campoDestino || !rel.tablaOrigen || !rel.campoOrigen) {
                continue;
            }
            const tipoJoin = TIPOS_JOIN.has(rel.tipoJoin) ? rel.tipoJoin : 'INNER JOIN';
            partes.push(`${tipoJoin} ${q(rel.tablaDestino)} ON ${q(rel.tablaOrigen)}.${q(rel.campoOrigen)} = ${q(rel.tablaDestino)}.${q(rel.campoDestino)}`);
        }
    }

    // WHERE - ignore incomplete filters
    if (definicion.filtros && definicion.filtros.length > 0) {
        const condicionesValidas: { conector?: string; condicion: string }[] = [];

        for (const filtro of definicion.filtros) {
            if (!filtro.campo || !filtro.campo.trim()) continue;

            const campo = filtro.campo.includes('.') 
                ? filtro.campo.split('.').map(p => `${q(p.trim())}`).join('.')
                : `${q(filtro.campo.trim())}`;

            let condicion = '';
            const rawVal = filtro.valor !== undefined && filtro.valor !== null ? String(filtro.valor).trim() : '';
            const escaped = escapeSQLString(rawVal);
            
            // Check if value is a system variable like {{FECHA_ACTUAL}}
            const isVar = /^\{\{[A-Z0-9_]+\}\}$/i.test(rawVal);
            const valExpr = isVar ? rawVal : `'${escaped}'`;

            switch (filtro.operador) {
                case 'EQUAL': condicion = `${campo} = ${valExpr}`; break;
                case 'NOT_EQUAL': condicion = `${campo} != ${valExpr}`; break;
                case 'GREATER': condicion = `${campo} > ${valExpr}`; break;
                case 'LESS': condicion = `${campo} < ${valExpr}`; break;
                case 'GREATER_EQUAL': condicion = `${campo} >= ${valExpr}`; break;
                case 'LESS_EQUAL': condicion = `${campo} <= ${valExpr}`; break;
                case 'LIKE': condicion = `${campo} LIKE '%${escaped}%'`; break;
                case 'ILIKE': condicion = `${campo} ILIKE '%${escaped}%'`; break;
                case 'NOT_LIKE': condicion = `${campo} NOT LIKE '%${escaped}%'`; break;
                case 'IN': {
                    const items = rawVal ? rawVal.split(',').map(v => `'${escapeSQLString(v.trim())}'`).filter(Boolean) : [];
                    condicion = items.length > 0 ? `${campo} IN (${items.join(', ')})` : '';
                    break;
                }
                case 'NOT_IN': {
                    const items = rawVal ? rawVal.split(',').map(v => `'${escapeSQLString(v.trim())}'`).filter(Boolean) : [];
                    condicion = items.length > 0 ? `${campo} NOT IN (${items.join(', ')})` : '';
                    break;
                }
                case 'BETWEEN': {
                    const rawVal2 = filtro.valor2 !== undefined && filtro.valor2 !== null ? String(filtro.valor2).trim() : '';
                    const isVar2 = /^\{\{[A-Z0-9_]+\}\}$/i.test(rawVal2);
                    const valExpr2 = isVar2 ? rawVal2 : `'${escapeSQLString(rawVal2)}'`;
                    condicion = `${campo} BETWEEN ${valExpr} AND ${valExpr2}`;
                    break;
                }
                case 'IS_NULL': condicion = `${campo} IS NULL`; break;
                case 'IS_NOT_NULL': condicion = `${campo} IS NOT NULL`; break;
                default: break;
            }

            if (condicion) {
                condicionesValidas.push({
                    conector: filtro.conector === 'OR' ? 'OR' : 'AND',
                    condicion
                });
            }
        }

        if (condicionesValidas.length > 0) {
            const whereClause = condicionesValidas.map((item, idx) => {
                if (idx === 0) return item.condicion;
                return `${item.conector || 'AND'} ${item.condicion}`;
            }).join(' ');
            partes.push(`WHERE ${whereClause}`);
        }
    }

    // GROUP BY
    const tieneAgregacion = camposValidos.some(c => c.funcion && c.funcion !== 'DISTINCT');
    let gruposManuales = (definicion.agrupaciones || []).map(g => g.campo).filter(Boolean);

    if (tieneAgregacion) {
        // Auto-group by all non-aggregated fields if any aggregation exists
        const camposNoAgregados = camposValidos
            .filter(c => !c.funcion || c.funcion === 'DISTINCT')
            .map(c => c.tabla ? `${q(c.tabla)}.${q(c.nombreCampo)}` : `${q(c.nombreCampo)}`);
        
        if (camposNoAgregados.length > 0) {
            partes.push(`GROUP BY ${camposNoAgregados.join(', ')}`);
        }
    } else if (gruposManuales.length > 0) {
        const gruposFormateados = gruposManuales.map(campo => {
            return campo.includes('.')
                ? campo.split('.').map(p => `${q(p.trim())}`).join('.')
                : `${q(campo.trim())}`;
        });
        partes.push(`GROUP BY ${gruposFormateados.join(', ')}`);
    }

    // ORDER BY
    const ordenValido = (definicion.ordenamiento || []).filter(o => o && o.campo && o.campo.trim());
    if (ordenValido.length > 0) {
        const ordenes = ordenValido.map(o => {
            const campo = o.campo.includes('.')
                ? o.campo.split('.').map(p => `${q(p.trim())}`).join('.')
                : `${q(o.campo.trim())}`;
            return `${campo} ${o.direccion === 'DESC' ? 'DESC' : 'ASC'}`;
        });
        partes.push(`ORDER BY ${ordenes.join(', ')}`);
    }

    // LIMIT
    const limite = Math.floor(Number(definicion.limite));
    if (Number.isFinite(limite) && limite > 0) {
        partes.push(`LIMIT ${limite}`);
    }

    return partes.join('\n');
}

/** Identificador entre comillas dobles, con las comillas internas duplicadas. */
function q(identificador: string): string {
    return `"${String(identificador).replace(/"/g, '""')}"`;
}

function escapeSQLString(value: string): string {
    return value.replace(/'/g, "''");
}
