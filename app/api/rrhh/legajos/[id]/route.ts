import { NextResponse } from 'next/server';
import { exigirAcceso } from '@/lib/permisosServer';
import { logAudit } from '@/lib/audit';
import { fichaLegajo, guardarDatos } from '@/lib/legajo';
import { datosLegajoSchema, datosPropiosSchema, respuestaError, SIN_CACHE } from '@/lib/legajoApi';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/rrhh/legajos/[id] — ficha del legajo de una persona (id de Operator). */
export async function GET(req: Request, { params }: Ctx) {
    const { id } = await params;
    // La propia persona ve su legajo (solo lectura, sin las observaciones internas de RRHH)
    const sesion = await exigirAcceso(req);
    if (sesion instanceof NextResponse) return sesion;
    const propio = sesion.userId === id && !sesion.puede('rrhh.legajo_ver') && !sesion.puede('rrhh.legajo_gestionar');
    if (!propio) {
        const acceso = await exigirAcceso(req, ['rrhh.legajo_ver', 'rrhh.legajo_gestionar']);
        if (acceso instanceof NextResponse) return acceso;
    }
    try {
        const ficha = await fichaLegajo(id);
        if (!ficha) return NextResponse.json({ error: 'La persona no existe' }, { status: 404 });
        if (propio) {
            ficha.datos.observaciones = null;
            ficha.actualizadoPorNombre = null;
            ficha.documentos = ficha.documentos.map((d) => ({ ...d, observaciones: null }));
        }
        return NextResponse.json({ ficha }, { headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'ficha');
    }
}

/** PUT /api/rrhh/legajos/[id] — guarda los datos del legajo (solo los campos enviados). */
export async function PUT(req: Request, { params }: Ctx) {
    const acceso = await exigirAcceso(req, ['rrhh.legajo_gestionar']);
    if (acceso instanceof NextResponse) return acceso;
    const { id } = await params;
    const parsed = datosLegajoSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    try {
        await guardarDatos(id, parsed.data, acceso.nombre);
        // Auditoría sin los valores: son datos personales
        await logAudit({ userId: acceso.userId, userName: acceso.nombre, action: 'UPDATE', entity: 'LegajoPersonal', entityId: id, metadata: { campos: Object.keys(parsed.data) } });
        return NextResponse.json({ ficha: await fichaLegajo(id) }, { headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'guardar');
    }
}

/**
 * PATCH /api/rrhh/legajos/[id] — Mi legajo: la propia persona actualiza sus datos de contacto, domicilio, obra social
 * y contacto de emergencia. Nadie más usa esta ruta (RRHH usa PUT).
 */
export async function PATCH(req: Request, { params }: Ctx) {
    const sesion = await exigirAcceso(req);
    if (sesion instanceof NextResponse) return sesion;
    const { id } = await params;
    if (sesion.userId !== id) return NextResponse.json({ error: 'Solo podés actualizar tu propio legajo' }, { status: 403 });
    const parsed = datosPropiosSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        const extra = parsed.error.issues.some((i) => i.code === 'unrecognized_keys');
        const msg = extra ? 'Solo podés cambiar tus datos de contacto; el resto lo actualiza RRHH' : parsed.error.issues[0]?.message || 'Datos inválidos';
        return NextResponse.json({ error: msg }, { status: extra ? 403 : 400 });
    }
    try {
        await guardarDatos(id, parsed.data, `${sesion.nombre} (la persona)`);
        await logAudit({ userId: sesion.userId, userName: sesion.nombre, action: 'UPDATE', entity: 'LegajoPersonal', entityId: id, metadata: { campos: Object.keys(parsed.data), porLaPersona: true } });
        const ficha = await fichaLegajo(id);
        if (!ficha) return NextResponse.json({ error: 'La persona no existe' }, { status: 404 });
        ficha.datos.observaciones = null;
        ficha.actualizadoPorNombre = null;
        ficha.documentos = ficha.documentos.map((d) => ({ ...d, observaciones: null }));
        return NextResponse.json({ ficha }, { headers: SIN_CACHE });
    } catch (error) {
        return respuestaError(error, 'guardar');
    }
}
