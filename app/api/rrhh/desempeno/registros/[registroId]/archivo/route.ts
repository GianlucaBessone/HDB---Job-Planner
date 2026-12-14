import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { storageConfigurado, urlPrefirmada } from '@/lib/objectStorage';
import { obtenerRegistro } from '@/lib/rrhh/desempeno';
import { respuestaError, veDesempeno } from '@/lib/rrhh/desempenoApi';
import { visibleParaLaPersona } from '@/lib/desempenoTipos';

export const dynamic = 'force-dynamic';

/**
 * GET /api/rrhh/desempeno/registros/[registroId]/archivo — abre el escaneo con una URL prefirmada de corta duración,
 * para verlo dentro de la app (inline). Quien ve el desempeño, o la persona si el registro es visible para ella.
 */
export async function GET(req: Request, { params }: { params: Promise<{ registroId: string }> }) {
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const { registroId } = await params;
    try {
        const r = await obtenerRegistro(registroId);
        const propia = !!r && r.operatorId === acceso.userId;
        const puedeVer = !!r && (propia ? visibleParaLaPersona(r) : veDesempeno(acceso));
        if (!puedeVer) return NextResponse.json({ error: 'El archivo no está disponible' }, { status: 404 });
        if (!r.archivoKey || !storageConfigurado()) return NextResponse.json({ error: 'El archivo no está disponible' }, { status: 404 });
        return NextResponse.redirect(urlPrefirmada('GET', r.archivoKey, { descargaComo: r.archivoNombre || undefined, tipo: r.archivoTipo || undefined }), 302);
    } catch (error) {
        return respuestaError(error, 'archivo');
    }
}
