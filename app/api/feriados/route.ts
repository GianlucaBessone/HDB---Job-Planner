import { NextResponse } from 'next/server';
import { cargarFeriados } from '@/lib/feriadosServidor';

export const dynamic = 'force-dynamic';

/** GET /api/feriados — feriados nacionales y días no laborables guardados. Cualquier usuario con sesión. */
export async function GET() {
    return NextResponse.json({ feriados: await cargarFeriados() }, { headers: { 'Cache-Control': 'private, max-age=3600' } });
}
