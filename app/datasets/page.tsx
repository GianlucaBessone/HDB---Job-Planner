'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingState } from '@/components/ui';
import DatasetsCliente from './DatasetsCliente';

export default function DatasetsPage() {
    const router = useRouter();
    const [usuarioId, setUsuarioId] = useState<string | null>(null);

    useEffect(() => {
        // El acceso a la vista lo decide el layout (roles por vista y permisos especiales).
        const guardado = localStorage.getItem('currentUser');
        if (!guardado) { router.replace('/'); return; }
        try {
            setUsuarioId(JSON.parse(guardado).id ?? '');
        } catch {
            router.replace('/');
        }
    }, [router]);

    if (usuarioId === null) return <LoadingState className="min-h-[60vh]" />;
    return <DatasetsCliente usuarioId={usuarioId} />;
}
