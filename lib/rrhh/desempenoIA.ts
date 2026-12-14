// Desempeño: análisis con IA del informe (solo servidor). generateObject registra cada llamada en la Auditoría de IA.
import { z } from 'zod';
import { generateObject } from '@/lib/ai';
import { antiguedad } from '@/lib/legajoTipos';
import { CRITERIOS, type AnalisisDesempeno, type MetricasDesempeno, type RegistroDesempeno } from '@/lib/desempenoTipos';

export class ErrorAnalisisDesempeno extends Error {}

const texto = (max: number) => z.string().trim().max(max * 2).transform((s) => s.slice(0, max)).catch('');
const lista = (n: number, max = 400) => z.array(z.string()).catch([]).transform((a) => a.map((s) => s.trim().slice(0, max)).filter(Boolean).slice(0, n));
const tendencia = z.enum(['mejora', 'estable', 'empeora']).catch('estable');

const analisisSchema = z.object({
    resumen: texto(2000),
    fortalezas: lista(6),
    aspectosAMejorar: lista(6),
    alertas: lista(5),
    calificacionSugerida: z.coerce.number().int().min(1).max(5).nullable().catch(null),
    planMejora: z
        .array(
            z.object({
                objetivo: texto(300),
                acciones: lista(6, 300),
                indicador: texto(300),
                plazo: texto(100),
                responsable: texto(120),
            })
        )
        .catch([])
        .transform((a) => a.filter((x) => x.objetivo).slice(0, 6)),
    comparacion: z
        .object({
            tendencia: z.enum(['mejora', 'estable', 'empeora', 'mixta', 'sin_anterior']).catch('sin_anterior'),
            resumen: texto(1500),
            cambios: z
                .array(z.object({ aspecto: texto(120), antes: texto(160), ahora: texto(160), tendencia }))
                .catch([])
                .transform((a) => a.filter((x) => x.aspecto).slice(0, 10)),
        })
        .catch({ tendencia: 'sin_anterior', resumen: '', cambios: [] }),
});

const fechaAr = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');

/** Métricas sin el detalle por fecha (la IA no lo necesita y las fechas de carpetas médicas no aportan). */
function metricasParaIA(m: MetricasDesempeno) {
    return {
        diasHabilesDelPeriodo: m.diasHabiles,
        horas: m.horas,
        ausencias: { faltasInjustificadas: m.ausencias.faltas, carpetasMedicas: m.ausencias.carpetasMedicas, otrasCausas: m.ausencias.otras },
        puntualidad: {
            horaEntradaDeReferencia: m.parametros.horaEntrada,
            toleranciaMinutos: m.parametros.toleranciaMin,
            diasConIngresoRegistrado: m.puntualidad.diasConIngreso,
            llegadasTarde: m.puntualidad.llegadasTarde,
            ...(m.puntualidad.marcadas !== undefined && {
                llegadasTardeConfirmadasEnControlHorario: m.puntualidad.marcadas,
                llegadasTardeEstimadasContraHoraDeReferencia: m.puntualidad.llegadasTarde - m.puntualidad.marcadas,
            }),
            minutosPromedioDeDemora: m.puntualidad.minutosPromedioTarde,
        },
        proyectos: m.proyectos.slice(0, 15).map((p) => ({ proyecto: p.codigo ? `${p.codigo} · ${p.nombre}` : p.nombre, horas: p.horas, dias: p.dias })),
        tareas: m.tareas,
        formacion: m.formacion,
        diasDeVacaciones: m.vacaciones.dias,
        viajesDeTrabajo: m.viajes,
        sugerenciasDeMejoraPresentadas: m.sugerencias,
        llamadosDeAtencion: m.llamadosAtencion,
        fichadasMarcadasComoSospechosas: m.fichadasObservadas,
    };
}

const textoCriterios = (criterios: { id: string; puntaje: number }[]) => {
    const conPuntaje = criterios.filter((c) => c.puntaje >= 1 && c.puntaje <= 5);
    if (!conPuntaje.length) return 'Sin puntajes';
    return conPuntaje.map((c) => `${CRITERIOS.find((x) => x.id === c.id)?.label ?? c.id}: ${c.puntaje}`).join('; ');
};

function textoAnterior(a: RegistroDesempeno | null): string {
    if (!a) return 'ninguno';
    return JSON.stringify(
        {
            periodo: `${fechaAr(a.periodoDesde)} al ${fechaAr(a.periodoHasta)}`,
            calificacion: a.calificacion,
            criterios: textoCriterios(a.criterios),
            datos: a.metricas ? metricasParaIA(a.metricas) : null,
            resumen: a.analisis?.resumen?.slice(0, 1500) || a.contenido?.slice(0, 1500) || null,
            planDeMejoraPropuesto: a.analisis?.planMejora?.map((p) => ({ objetivo: p.objetivo, indicador: p.indicador, plazo: p.plazo })) ?? [],
        },
        null,
        1
    );
}

export async function analizarDesempeno(
    entrada: {
        persona: { puesto: string | null; categoria: string | null; fechaIngreso: string | null };
        metricas: MetricasDesempeno;
        calificacion: number | null;
        criterios: { id: string; puntaje: number }[];
        observaciones: string | null;
        anterior: RegistroDesempeno | null;
    },
    opciones: { userId: string; userName: string; userRole: string; entityId: string }
): Promise<AnalisisDesempeno> {
    const m = entrada.metricas;
    const res = await generateObject(
        'DESEMPENO_ANALISIS',
        {
            puesto: entrada.persona.puesto || 'No especificado',
            categoria: entrada.persona.categoria || 'No especificada',
            antiguedad: antiguedad(entrada.persona.fechaIngreso) || 'No especificada',
            periodo: `${fechaAr(m.parametros.desde)} al ${fechaAr(m.parametros.hasta)}`,
            metricas: JSON.stringify(metricasParaIA(m), null, 1),
            calificacion: entrada.calificacion ?? 'sin calificar',
            criterios: textoCriterios(entrada.criterios),
            observaciones: (entrada.observaciones || 'Sin observaciones').slice(0, 6000),
            anterior: textoAnterior(entrada.anterior),
        },
        { ...opciones, entity: 'RegistroDesempeno', timeoutMs: 60_000, temperature: 0.3 }
    );
    if (!res.success) {
        if (/GEMINI_API_KEY|ANTHROPIC_API_KEY/.test(res.error || '')) throw new ErrorAnalisisDesempeno('La IA no está configurada en el servidor (falta la clave de API).');
        if (/timed out/i.test(res.error || '')) throw new ErrorAnalisisDesempeno('La IA tardó demasiado. Probá de nuevo en unos minutos.');
        throw new ErrorAnalisisDesempeno(res.error || 'La IA no respondió.');
    }
    const parsed = analisisSchema.safeParse(res.data);
    if (!parsed.success || !parsed.data.resumen) throw new ErrorAnalisisDesempeno('La respuesta de la IA no tiene el formato esperado. Probá de nuevo.');
    const a = parsed.data as AnalisisDesempeno;
    if (!entrada.anterior) a.comparacion = { ...a.comparacion, tendencia: 'sin_anterior', cambios: [] };
    return a;
}
