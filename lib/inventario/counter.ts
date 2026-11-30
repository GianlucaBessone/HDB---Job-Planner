import { siguienteNumero } from '@/lib/numeracion';
import { Prisma } from '@prisma/client';

export type SerieInventario = 'MOV' | 'OPI' | 'CNT' | 'OC' | 'REC';

/**
 * Genera el siguiente número correlativo atómico para documentos de inventario.
 * Debe llamarse SIEMPRE dentro de una transacción `tx` de Prisma para garantizar atomicidad y secuencialidad.
 * Formato: SERIE-YYYY-XXXXXX (ej: MOV-2026-000001, OPI-2026-000001, CNT-2026-000001). 'REC' = recepción de compra (RCP-…).
 */
export async function getNextInventarioNumero(
  tx: Prisma.TransactionClient,
  serie: SerieInventario,
  date: Date = new Date()
): Promise<string> {
  // Numerador común (lib/numeracion.ts). Las recepciones de compra usan RCP (antes REC, igual que los recibos).
  const { codigo } = await siguienteNumero(serie === 'REC' ? 'RCP' : serie, { db: tx, anio: date.getFullYear() });
  return codigo;
}
