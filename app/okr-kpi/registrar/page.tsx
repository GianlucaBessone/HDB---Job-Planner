'use client';

import { Suspense } from 'react';
import PlanillaRegistro from './PlanillaRegistro';

/** Carga masiva de indicadores: `/okr-kpi/registrar?mes=AAAA-MM`. */
export default function RegistrarValoresPage() {
    return (
        <Suspense fallback={null}>
            <PlanillaRegistro />
        </Suspense>
    );
}
