import { NextResponse } from 'next/server';
import { errorJson, esTablaFaltante, responderError } from '@/lib/presupuestosServicio/sesion';

/** Error de una ruta de costos: avisa si falta aplicar la migración. */
export const fallaCostos = (e: unknown, contexto: string): NextResponse =>
    esTablaFaltante(e) ? errorJson(503, 'Falta actualizar la base de datos para usar esta parte de los costos.') : responderError(e, contexto);
