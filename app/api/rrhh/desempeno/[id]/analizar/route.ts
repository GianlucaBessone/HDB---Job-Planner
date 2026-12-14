import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { contextoPersona, informeAnterior, recopilarMetricas } from '@/lib/rrhh/desempeno';
import { analizarDesempeno } from '@/lib/rrhh/desempenoIA';
import { analizarSchema, exigirGestionSobreOtro, respuestaError, SIN_CACHE } from '@/lib/rrhh/desempenoApi';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/rrhh/desempeno/[id]/analizar — recopila los datos del período y le pide a la IA el análisis, el plan de
 * mejora y la comparación con el informe anterior. No guarda nada: quien evalúa lo revisa y lo guarda con el informe.
 * A la IA no le llegan nombre, DNI ni fechas de carpetas médicas.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const prohibido = exigirGestionSobreOtro(acceso, id);
    if (prohibido) return prohibido;
    const parsed = analizarSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const { parametros, calificacion, criterios, observaciones, excluirId } = parsed.data;
    try {
        const [persona, metricas, anterior] = await Promise.all([contextoPersona(id), recopilarMetricas(id, parametros), informeAnterior(id, parametros.hasta, excluirId)]);
        const analisis = await analizarDesempeno(
            { persona, metricas, calificacion: calificacion ?? null, criterios: criterios ?? [], observaciones: observaciones ?? null, anterior },
            { userId: acceso.userId, userName: acceso.nombre, userRole: acceso.role, entityId: id }
        );
        return NextResponse.json({ metricas, anterior, analisis }, { headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'analizar');
    }
}
