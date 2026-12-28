import { NextResponse } from 'next/server';
import { errorJson, esTablaFaltante, responderError } from '@/lib/presupuestosServicio/sesion';

/** Error de una ruta de costos: avisa si falta aplicar la migración. */
export const fallaCostos = (e: unknown, contexto: string): NextResponse =>
    esTablaFaltante(e) ? errorJson(503, 'Los costos de vehículos y equipos todavía no están instalados en la base de datos.') : responderError(e, contexto);
