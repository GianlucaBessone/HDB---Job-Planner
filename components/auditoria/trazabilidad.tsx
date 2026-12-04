'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Fingerprint, History } from 'lucide-react';
import { useAcceso } from '@/lib/store/useAccessStore';

/**
 * Auditoría y trazabilidad (auditoría, FU13): la auditoría de cambios y la verificación de firmas son una sola entrada
 * de Calidad con dos pestañas. Cada pestaña es su propia ruta y aparece solo si la persona puede abrirla.
 */
export const TITULO_TRAZABILIDAD = 'Auditoría y trazabilidad';

export function usePestanasTrazabilidad() {
    const pathname = usePathname();
    const router = useRouter();
    const { puedeVer } = useAcceso();
    const tabs = [
        { id: '/auditoria', label: 'Cambios', icon: <History />, visible: puedeVer('/auditoria') },
        { id: '/verificacion-firmas', label: 'Firmas', icon: <Fingerprint />, visible: puedeVer('/verificacion-firmas') },
    ]
        .filter((t) => t.visible)
        .map(({ visible: _v, ...t }) => t);
    return {
        tabs: tabs.length > 1 ? tabs : undefined,
        activeTabId: pathname?.startsWith('/verificacion-firmas') ? '/verificacion-firmas' : '/auditoria',
        onTabChange: (id: string) => router.push(id),
    };
}
