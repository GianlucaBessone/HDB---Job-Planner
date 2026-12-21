'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingState } from '@/components/ui';
import DiccionarioCliente from './DiccionarioCliente';

export default function DiccionarioDatosPage() {
    const router = useRouter();
    const [sesion, setSesion] = useState(false);

    useEffect(() => {
        // El acceso a la vista lo decide el layout (roles por vista y permisos especiales).
        if (localStorage.getItem('currentUser')) setSesion(true);
        else router.replace('/');
    }, [router]);

    if (!sesion) return <LoadingState className="min-h-[60vh]" />;
    return <DiccionarioCliente />;
}
