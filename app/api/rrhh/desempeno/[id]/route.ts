import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { storageConfigurado } from '@/lib/objectStorage';
import { avisarALaPersona, crearRegistro, informeAnterior, listarRegistros, recopilarMetricas } from '@/lib/rrhh/desempeno';
import { exigirGestionSobreOtro, leerFormularioRegistro, respuestaError, SIN_CACHE, veDesempeno, type CuerpoRegistro } from '@/lib/rrhh/desempenoApi';
import type { HistorialDesempeno } from '@/lib/desempenoTipos';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/rrhh/desempeno/[id] — historial de desempeño de una persona (id de Operator). Quien tiene
 * rrhh.desempeno_ver ve todo; la propia persona, solo los llamados de atención y lo compartido (aunque tenga la
 * función: nadie ve lo interno de sí mismo).
 */
export async function GET(req: Request, { params }: Ctx) {
    const { id } = await params;
    const sesion = await exigirAcceso(req);
    if (sesion instanceof NextResponse) return sesion;
    const propia = sesion.userId === id;
    if (!propia && !veDesempeno(sesion)) return NextResponse.json({ error: 'No tenés permiso para ver el desempeño del personal' }, { status: 403 });
    try {
        const historial: HistorialDesempeno = {
            registros: await listarRegistros(id, propia),
            gestiona: !propia && sesion.puede('rrhh.desempeno_gestionar'),
            propia,
            adjuntos: storageConfigurado(),
        };
        return NextResponse.json(historial, { headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'historial');
    }
}

/**
 * POST /api/rrhh/desempeno/[id] — nuevo registro. Multipart: `datos` (JSON) y `archivo` opcional (PDF o imagen
 * escaneada). En un informe, los datos del período se recalculan acá con `parametros` (no se toman del cliente).
 */
export async function POST(req: Request, { params }: Ctx) {
    const { id } = await params;
    const acceso = await exigirAcceso(req);
    if (acceso instanceof NextResponse) return acceso;
    const prohibido = exigirGestionSobreOtro(acceso, id);
    if (prohibido) return prohibido;
    const f = await leerFormularioRegistro(req, false);
    if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 });
    const d = f.datos as CuerpoRegistro;
    if (d.tipo !== 'informe' && !d.contenido && !f.archivo) return NextResponse.json({ error: 'Escribí el contenido o adjuntá el escaneo' }, { status: 400 });
    if (d.tipo === 'informe' && !d.parametros) return NextResponse.json({ error: 'Indicá el período del informe' }, { status: 400 });
    try {
        const { parametros, ...resto } = d;
        const extra =
            d.tipo === 'informe' && parametros
                ? {
                      periodoDesde: parametros.desde,
                      periodoHasta: parametros.hasta,
                      metricas: await recopilarMetricas(id, parametros),
                      informeAnteriorId: (await informeAnterior(id, parametros.hasta))?.id ?? null,
                  }
                : {};
        const registro = await crearRegistro(id, { ...resto, ...extra }, f.archivo, { id: acceso.userId, nombre: acceso.nombre });
        await logAudit({
            userId: acceso.userId,
            userName: acceso.nombre,
            action: 'CREATE',
            entity: 'RegistroDesempeno',
            entityId: registro.id,
            metadata: { operatorId: id, tipo: registro.tipo, visibilidad: registro.visibilidad, adjunto: !!f.archivo },
        });
        await avisarALaPersona(id, registro);
        return NextResponse.json({ registro }, { status: 201, headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'crear');
    }
}
