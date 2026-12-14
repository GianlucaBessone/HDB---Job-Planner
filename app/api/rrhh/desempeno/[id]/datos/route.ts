import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { informeAnterior, recopilarMetricas } from '@/lib/rrhh/desempeno';
import { analizarSchema, exigirGestionSobreOtro, respuestaError, SIN_CACHE } from '@/lib/rrhh/desempenoApi';

export const dynamic = 'force-dynamic';

/**
 * POST /api/rrhh/desempeno/[id]/datos — datos de la persona en el período (horas, faltas, carpetas médicas, llegadas
 * tarde, proyectos, tareas, formación…) y el informe anterior con el que se va a comparar. No guarda nada.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const prohibido = exigirGestionSobreOtro(acceso, id);
    if (prohibido) return prohibido;
    const parsed = analizarSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    try {
        const { parametros, excluirId } = parsed.data;
        const [metricas, anterior] = await Promise.all([recopilarMetricas(id, parametros), informeAnterior(id, parametros.hasta, excluirId)]);
        return NextResponse.json({ metricas, anterior }, { headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'datos');
    }
}
