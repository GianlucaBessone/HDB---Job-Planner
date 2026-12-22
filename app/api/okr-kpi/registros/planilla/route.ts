import { NextRequest, NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { ZONA_KPI } from '@/lib/okr/kpiServidor';
import { esMesFuturo, mesDeClave, mesPredeterminado } from '@/lib/okr/planilla';
import { planillaDelMes } from '@/lib/okr/planillaServidor';

export const dynamic = 'force-dynamic';

/**
 * La planilla de carga masiva de un mes (`?mes=AAAA-MM`; sin él, el último que terminó): cada indicador en el período
 * que cierra en el mes y en los anteriores sin registrar, con su valor vigente y el anterior.
 */
export async function GET(req: NextRequest) {
    const auth = await exigirAcceso(req, ['okr.gestionar']);
    if (auth instanceof NextResponse) return auth;

    try {
        const hoy = new Date();
        const pedido = new URL(req.url).searchParams.get('mes');
        const mes = pedido ?? mesPredeterminado(hoy, ZONA_KPI);
        if (!mesDeClave(mes)) return NextResponse.json({ error: 'El mes no es válido (AAAA-MM)' }, { status: 400 });
        if (esMesFuturo(mes, hoy, ZONA_KPI)) return NextResponse.json({ error: 'Ese mes todavía no empezó' }, { status: 400 });
        return NextResponse.json(await planillaDelMes(mes, hoy));
    } catch (error) {
        console.error('Error building KPI sheet:', error);
        return NextResponse.json({ error: 'No se pudo armar la planilla' }, { status: 500 });
    }
}
