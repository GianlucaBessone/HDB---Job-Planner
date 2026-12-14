import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { tomarConocimiento } from '@/lib/rrhh/desempeno';
import { respuestaError } from '@/lib/rrhh/desempenoApi';

export const dynamic = 'force-dynamic';

/** POST /api/rrhh/desempeno/registros/[registroId]/conocimiento — la persona deja constancia de que lo leyó. */
export async function POST(req: Request, { params }: { params: Promise<{ registroId: string }> }) {
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const { registroId } = await params;
    try {
        const conocidoAt = await tomarConocimiento(registroId, acceso.userId);
        await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'UPDATE', entity: 'RegistroDesempeno', entityId: registroId, metadata: { tomoConocimiento: true } });
        return NextResponse.json({ conocidoAt: conocidoAt?.toISOString() ?? null });
    } catch (error) {
        return respuestaError(error, 'conocimiento');
    }
}
