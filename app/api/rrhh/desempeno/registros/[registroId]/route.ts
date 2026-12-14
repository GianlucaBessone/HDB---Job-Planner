import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { avisarALaPersona, borrarRegistro, editarRegistro, informeAnterior, obtenerRegistro, recopilarMetricas } from '@/lib/rrhh/desempeno';
import { exigirGestionSobreOtro, leerFormularioRegistro, respuestaError, SIN_CACHE } from '@/lib/rrhh/desempenoApi';
import { visibleParaLaPersona } from '@/lib/desempenoTipos';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ registroId: string }> };

/**
 * PATCH /api/rrhh/desempeno/registros/[registroId] — edita un registro (multipart como el alta). En un informe, si
 * llegan `parametros` se vuelven a calcular los datos del período; si no, se conserva la foto guardada.
 */
export async function PATCH(req: Request, { params }: Ctx) {
    const { registroId } = await params;
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    try {
        const actual = await obtenerRegistro(registroId);
        if (!actual) return NextResponse.json({ error: 'El registro no existe' }, { status: 404 });
        const prohibido = exigirGestionSobreOtro(acceso, actual.operatorId);
        if (prohibido) return prohibido;
        const f = await leerFormularioRegistro(req, true);
        if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 });
        const { parametros, ...resto } = f.datos;
        const extra =
            actual.tipo === 'informe' && parametros
                ? {
                      periodoDesde: parametros.desde,
                      periodoHasta: parametros.hasta,
                      metricas: await recopilarMetricas(actual.operatorId, parametros),
                      informeAnteriorId: (await informeAnterior(actual.operatorId, parametros.hasta, registroId))?.id ?? null,
                  }
                : {};
        const { registro } = await editarRegistro(registroId, { ...resto, ...extra }, f.archivo, f.quitarArchivo, acceso.nombre);
        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: 'UPDATE',
            entity: 'RegistroDesempeno',
            entityId: registroId,
            metadata: { operatorId: actual.operatorId, campos: Object.keys(f.datos), adjunto: !!f.archivo, quitarArchivo: f.quitarArchivo },
        });
        // Pasó de interno a compartido: la persona se entera
        if (!visibleParaLaPersona(actual) && visibleParaLaPersona(registro)) await avisarALaPersona(actual.operatorId, registro);
        return NextResponse.json({ registro }, { headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'editar');
    }
}

/** DELETE /api/rrhh/desempeno/registros/[registroId] — borra el registro y su archivo. */
export async function DELETE(req: Request, { params }: Ctx) {
    const { registroId } = await params;
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    try {
        const actual = await obtenerRegistro(registroId);
        if (!actual) return NextResponse.json({ error: 'El registro no existe' }, { status: 404 });
        const prohibido = exigirGestionSobreOtro(acceso, actual.operatorId);
        if (prohibido) return prohibido;
        const borrado = await borrarRegistro(registroId);
        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: 'DELETE',
            entity: 'RegistroDesempeno',
            entityId: registroId,
            metadata: { operatorId: borrado.operatorId, tipo: borrado.tipo, titulo: borrado.titulo },
        });
        return NextResponse.json({ ok: true });
    } catch (error) {
        return respuestaError(error, 'borrar');
    }
}
