// Informes operativos: borrador de conclusiones con IA (solo servidor). generateObject registra cada llamada en la
// Auditoría de IA. A la IA llegan solo los datos consolidados del informe; las personas van con un código ([P3]) y el
// nombre se repone al volver, así los nombres no salen del sistema. No se guarda nada: quien gestiona el informe
// revisa la propuesta y la guarda (o la edita) antes de validar.
import { z } from 'zod';
import { generateObject } from '@/lib/ai';
import { CLASIFICACION_OBRA_INFO, fechaLarga, type DatosInforme } from './tipos';
import { ErrorInforme } from './servicio';

const texto = (max: number) => z.string().trim().max(max * 2).transform((s) => s.slice(0, max)).catch('');
const lista = (n: number, max = 500) => z.array(z.string()).catch([]).transform((a) => a.map((s) => s.trim().slice(0, max)).filter(Boolean).slice(0, n));

const respuestaSchema = z.object({
    resumenEjecutivo: texto(3000),
    cambiosRelevantes: lista(8),
    obrasConDesvio: lista(10),
    asignacionPersonal: lista(8),
    desempenoOperativo: texto(2000),
    puntosAtencion: lista(8),
    informacionInsuficiente: lista(8),
});
export type PropuestaIA = z.infer<typeof respuestaSchema>;

const pct = (v: number | null | undefined) => (v === null || v === undefined || !isFinite(v) ? 'sin datos' : `${Math.round(v * 100)} %`);
const nulo = <T,>(v: T | null | undefined) => (v === null || v === undefined ? 'sin datos' : v);

/** Datos del informe en forma compacta, con las personas codificadas. */
function datosParaIA(d: DatosInforme, codigo: (id: string) => string) {
    const p = d.produccion;
    const obrasRelevantes = [
        ...d.obras.filter((o) => o.clasificacion === 'con_inconvenientes'),
        ...d.obras.filter((o) => o.clasificacion !== 'con_inconvenientes').slice(0, 30),
    ].slice(0, 40);
    return {
        produccion: {
            obrasActivas: p.obrasActivas,
            obrasConActividad: p.obrasConActividad,
            obrasIniciadas: p.obrasIniciadas,
            obrasFinalizadas: p.obrasFinalizadas,
            obrasQueContinuan: p.obrasContinuan,
            otEjecutadas: p.otEjecutadas,
            otAbiertasAlCierre: p.otAbiertasAlCierre,
            osEmitidas: p.osEmitidas,
            tareasDeObraCompletadas: p.tareasCompletadas,
            horasRegistradas: p.horasTotales,
            horasEnObras: p.horasEnObras,
            horasExtra: p.horasExtra,
            horasSinObra: p.horasSinProyecto,
            periodoAnterior: p.anterior,
            evolucion: p.serie.map((s) => ({ periodo: s.etiqueta, horas: s.horasTotales, obrasConActividad: s.obrasConActividad, ot: s.otEjecutadas, os: s.osEmitidas, tareas: s.tareasCompletadas, rendimiento: pct(s.rendimiento) })),
            porCliente: p.porCliente.slice(0, 12).map((c) => ({ cliente: c.cliente, obras: c.obras, horas: c.horas, ot: c.otEjecutadas, os: c.osEmitidas })),
        },
        obras: obrasRelevantes.map((o) => ({
            obra: o.codigo ? `${o.codigo} · ${o.nombre}` : o.nombre,
            cliente: o.cliente,
            situacion: CLASIFICACION_OBRA_INFO[o.clasificacion].label,
            motivosRegistrados: o.motivos,
            horasPeriodo: o.horas,
            horasAcumuladas: o.horasAcumuladas,
            horasEstimadas: o.horasEstimadas || 'sin estimar',
            consumoHoras: pct(o.consumo),
            avanceTareas: o.avance.actual === null ? 'sin tareas con horas' : `${pct(o.avance.anterior)} → ${pct(o.avance.actual)}`,
            personas: o.personal.length,
            bitacoraBloqueantes: o.bitacora.filter((b) => b.categoria === 'Bloqueante').map((b) => b.texto.slice(0, 200)),
            demorasCliente: o.demoras.cantidad ? `${o.demoras.cantidad} (${o.demoras.horas} h): ${o.demoras.motivos.join('; ')}` : 'ninguna',
        })),
        totalObrasListadas: d.obras.length,
        personal: {
            disponible: d.personal.totalDisponible,
            activoEnElPeriodo: d.personal.activosEnPeriodo,
            asignadoAObras: d.personal.asignadosAObras,
            sinAsignacion: d.personal.sinAsignacion,
            utilizacion: pct(d.personal.utilizacion),
            personas: d.personal.empleados
                .filter((e) => e.horas > 0 || e.horasDisponibles > 0)
                .slice(0, 40)
                .map((e) => ({
                    persona: codigo(e.id),
                    horas: e.horas,
                    horasEnObras: e.horasEnObras,
                    horasDisponibles: e.horasDisponibles,
                    utilizacion: pct(e.utilizacion),
                    obras: e.obras.length,
                    ot: e.otEjecutadas,
                    os: e.osEmitidas,
                    tareasCompletadas: e.tareasCompletadas,
                    rendimiento: pct(e.rendimiento.valor),
                    coberturaDeLaMedicion: pct(e.rendimiento.cobertura),
                    cumplimientoTareasAsignadas: e.cumplimiento.porcentaje === null ? 'sin datos suficientes' : pct(e.cumplimiento.porcentaje),
                    faltas: e.faltas,
                    llegadasTarde: e.llegadasTarde,
                    horasPeriodoAnterior: e.anterior.horas,
                })),
        },
        productividad: {
            rendimientoGlobal: pct(d.productividad.rendimiento),
            rendimientoAnterior: pct(d.productividad.rendimientoAnterior),
            horasMedidas: d.productividad.horasMedidas,
            cobertura: pct(d.productividad.cobertura),
            porTipoDeTrabajo: d.productividad.porEtiqueta.slice(0, 12).map((e) => ({ tipo: e.etiqueta, tareas: e.tareas, horasEstimadas: e.horasEstimadas, horasReales: e.horasReales, rendimiento: pct(e.valor) })),
        },
        obrasCerradas: d.obrasCerradas.map((o) => ({
            obra: o.codigo ? `${o.codigo} · ${o.nombre}` : o.nombre,
            cliente: o.cliente,
            duracionDias: nulo(o.duracionDias),
            horasEstimadas: nulo(o.horasEstimadas),
            horasReales: o.horasReales,
            desvioHoras: pct(o.desvioHorasPct),
            desvioMateriales: pct(o.materiales.desvioPct),
            desvioCostos: pct(o.costos.desvioPct),
            diasDeDesvioDelPlazo: nulo(o.diasDesvioPlazo),
            finalizadaConPendientes: o.finalizadaConPendientes,
        })),
        proyeccion: {
            horizonte: `${fechaLarga(d.proyeccion.desde)} al ${fechaLarga(d.proyeccion.hasta)}`,
            confirmado: {
                obrasQueContinuan: d.proyeccion.confirmados.obrasContinuan.length,
                tareasPendientes: d.proyeccion.confirmados.tareasPendientes,
                horasPendientesDeTareas: d.proyeccion.confirmados.horasPendientes,
                otAbiertas: d.proyeccion.confirmados.otAbiertas.length,
                horasAgendadas: d.proyeccion.confirmados.horasPlanificadas,
                obrasAComenzar: d.proyeccion.confirmados.obrasAComenzar.map((o) => o.codigo || o.nombre),
                obrasAFinalizar: d.proyeccion.confirmados.obrasAFinalizar.map((o) => o.codigo || o.nombre),
            },
            estimado: {
                horasRequeridas: nulo(d.proyeccion.estimaciones.horasRequeridas),
                personasRequeridasPorDia: nulo(d.proyeccion.estimaciones.personasRequeridas),
                capacidadHoras: d.proyeccion.estimaciones.capacidadHoras,
                personasDisponibles: d.proyeccion.estimaciones.personasDisponibles,
                obrasSinDatosParaEstimar: d.proyeccion.estimaciones.obrasSinDatos.length,
            },
            alertas: d.proyeccion.alertas.map((a) => a.mensaje),
            conflictosDeAsignacion: d.proyeccion.conflictos.length,
        },
        avisosSobreLosDatos: d.avisos.map((a) => a.mensaje),
        ...(d.semanas.length && { informesSemanalesDelMes: d.semanas.map((s) => ({ semana: s.etiqueta, estado: s.estado, resumen: (s.resumenEjecutivo || '').slice(0, 600) })) }),
    };
}

export async function proponerConclusiones(
    d: DatosInforme,
    observaciones: string | null,
    opciones: { userId: string; userName: string; userRole: string; entityId: string }
): Promise<PropuestaIA> {
    const codigos = new Map<string, string>();
    const nombres = new Map<string, string>();
    d.personal.empleados.forEach((e, i) => {
        codigos.set(e.id, `[P${i + 1}]`);
        nombres.set(`P${i + 1}`, e.nombre);
    });
    const codigo = (id: string) => codigos.get(id) ?? '[P?]';
    const datos = datosParaIA(d, codigo);

    const res = await generateObject(
        'INFORME_OPERATIVO',
        {
            tipo: d.tipo === 'semanal' ? 'Informe semanal' : 'Informe mensual',
            periodo: `${d.periodo.etiqueta} (${fechaLarga(d.periodo.desde)} al ${fechaLarga(d.periodo.hasta)}, ${d.periodo.diasHabiles} días hábiles)`,
            anterior: d.anterior.etiqueta,
            datos: JSON.stringify(datos, null, 1),
            observaciones: (observaciones || 'Sin observaciones').slice(0, 6000),
        },
        { ...opciones, entity: 'InformeOperativo', timeoutMs: 90_000, temperature: 0.2 }
    );
    if (!res.success) {
        if (/GEMINI_API_KEY|ANTHROPIC_API_KEY/.test(res.error || '')) throw new ErrorInforme('La IA no está configurada en el servidor (falta la clave de API).', 503);
        if (/timed out/i.test(res.error || '')) throw new ErrorInforme('La IA tardó demasiado. Probá de nuevo en unos minutos.', 504);
        throw new ErrorInforme(res.error || 'La IA no respondió.', 502);
    }
    const parsed = respuestaSchema.safeParse(res.data);
    if (!parsed.success || !parsed.data.resumenEjecutivo) throw new ErrorInforme('La respuesta de la IA no tiene el formato esperado. Probá de nuevo.', 502);

    // Reponer los nombres en lugar de los códigos
    const reponer = (s: string) => s.replace(/\[P(\d+)\]/g, (m, n) => nombres.get(`P${n}`) ?? m);
    const p = parsed.data;
    return {
        resumenEjecutivo: reponer(p.resumenEjecutivo),
        cambiosRelevantes: p.cambiosRelevantes.map(reponer),
        obrasConDesvio: p.obrasConDesvio.map(reponer),
        asignacionPersonal: p.asignacionPersonal.map(reponer),
        desempenoOperativo: reponer(p.desempenoOperativo),
        puntosAtencion: p.puntosAtencion.map(reponer),
        informacionInsuficiente: p.informacionInsuficiente.map(reponer),
    };
}

/** Texto de conclusiones editable a partir de la propuesta (secciones separadas por líneas en blanco). */
export function conclusionesDesdePropuesta(p: PropuestaIA): { conclusiones: string; puntosAtencion: string } {
    const bloque = (titulo: string, items: string[]) => (items.length ? `${titulo}\n${items.map((i) => `- ${i}`).join('\n')}` : '');
    const conclusiones = [
        bloque('Cambios relevantes', p.cambiosRelevantes),
        bloque('Obras con desvíos o inconvenientes', p.obrasConDesvio),
        bloque('Uso y asignación del personal', p.asignacionPersonal),
        p.desempenoOperativo ? `Desempeño operativo\n${p.desempenoOperativo}` : '',
        bloque('Información insuficiente', p.informacionInsuficiente),
    ]
        .filter(Boolean)
        .join('\n\n');
    return { conclusiones, puntosAtencion: p.puntosAtencion.map((i) => `- ${i}`).join('\n') };
}

