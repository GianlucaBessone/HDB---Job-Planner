import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { exigirAcceso } from '@/lib/permisosServer';
import { vistaPreviaEsquema, mensajeZod } from '@/lib/okr/esquemas';
import { calcularValor, valorParaTipo } from '@/lib/okr/automaticos';

export const dynamic = 'force-dynamic';

/**
 * Qué valor daría un indicador con el último resultado guardado del dataset, sin ejecutarlo: "Con el último resultado
 * (17/12 06:00), el valor sería 4,6". Devuelve solo el valor calculado, no las filas.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;
    const q = new URL(req.url).searchParams;
    const parsed = vistaPreviaEsquema.safeParse({
        datasetId: q.get('datasetId') ?? undefined,
        campoValor: q.get('campoValor') || null,
        funcionAgregacion: q.get('funcionAgregacion') || null,
        tipoValor: q.get('tipoValor') || undefined,
    });
    if (!parsed.success) return NextResponse.json(mensajeZod(parsed.error), { status: 400 });
    const d = parsed.data;
    try {
        const ds = await prisma.dataset.findFirst({ where: { id: d.datasetId, eliminadoEn: null }, select: { ultimoResultado: true, ultimaEjecucion: true } });
        if (!ds) return NextResponse.json({ error: 'El dataset no existe o está dado de baja' }, { status: 404 });
        if (!ds.ultimaEjecucion || !Array.isArray(ds.ultimoResultado)) {
            return NextResponse.json({ valor: null, fecha: null, filas: 0, error: 'El dataset todavía no se ejecutó: no hay un resultado para calcular.' });
        }
        const filas = ds.ultimoResultado as Record<string, unknown>[];
        const r = calcularValor(filas, d.campoValor, d.funcionAgregacion);
        const fecha = ds.ultimaEjecucion.toISOString();
        if ('error' in r) return NextResponse.json({ valor: null, fecha, filas: r.filas, error: r.error });
        return NextResponse.json({ valor: valorParaTipo(r.valor, d.tipoValor), fecha, filas: r.filas, error: null });
    } catch (error) {
        console.error('Error previewing KPI value:', error);
        return NextResponse.json({ error: 'No se pudo calcular la vista previa' }, { status: 500 });
    }
}
