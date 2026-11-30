import { siguienteNumero } from '@/lib/numeracion';

/**
 * Número anual de OT (OT-AAAA-NNNN) con el numerador común: atómico y reinicia en 0001 cada año.
 */
export async function generateOtNumber(targetYear?: number): Promise<{ numeroOT: string; numeroSecuencial: number; anio: number }> {
  const anio = targetYear || new Date().getFullYear();

  // Numerador común (lib/numeracion.ts)
  const { codigo: numeroOT, numero: numeroSecuencial } = await siguienteNumero('OT', { anio });

  return { numeroOT, numeroSecuencial, anio };
}

export const getNextOtNumber = generateOtNumber;
