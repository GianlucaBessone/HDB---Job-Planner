'use client';

import { useState } from 'react';
import ProjectsHeader from '@/components/projects/ProjectsHeader';
import { EmptyState, LoadingState, Tabs } from '@/components/ui';
import { ChecklistSection, OSSection, OptionsSection, TagsSection } from '@/components/configuracion/secciones';
import CostosManoObra from '@/components/manoObra/CostosManoObra';
import { useAcceso } from '@/lib/store/useAccessStore';
import { useTituloMiga } from '@/lib/hooks/useTituloMiga';

type Seccion = 'etiquetas' | 'checklists' | 'clasificacion' | 'demoras' | 'mano_obra';

const SECCIONES: { id: Seccion; label: string }[] = [
    { id: 'etiquetas', label: 'Etiquetas' },
    { id: 'checklists', label: 'Checklists por etiqueta' },
    { id: 'clasificacion', label: 'Categorías y actividades' },
    { id: 'demoras', label: 'Demoras del cliente' },
    { id: 'mano_obra', label: 'Mano de obra' },
];

/**
 * Ajustes de Proyectos (auditoría, P19): los catálogos que usan los proyectos, junto a
 * los proyectos. Antes estaban mezclados en Configuración con los de otros módulos.
 */
export default function AjustesProyectosPage() {
    const { puede, cargado } = useAcceso();
    useTituloMiga('/projects/ajustes', 'Ajustes');
    const [seccion, setSeccion] = useState<Seccion>('etiquetas');
    const administra = puede('config.administrar');
    // Los costos tienen su propio permiso: quien solo ve costos entra directo a Mano de obra
    const veCostos = puede('mano_obra.costos_ver') || puede('mano_obra.costos_gestionar');
    const actual: Seccion = administra ? seccion : 'mano_obra';

    return (
        <div className="w-full space-y-6">
            <ProjectsHeader activeTabId="ajustes" />
            {!cargado ? (
                <LoadingState label="Cargando…" />
            ) : !administra && !veCostos ? (
                <EmptyState title="Sin acceso a los ajustes" description="Los ajustes de proyectos los cambia quien administra la configuración." />
            ) : (
                <>
                    {administra && <Tabs label="Ajustes de proyectos" tabs={SECCIONES} value={actual} onChange={id => setSeccion(id as Seccion)} />}
                    {administra && (
                        <div className="bg-card text-card-foreground border border-border rounded-xl p-6">
                            {actual === 'etiquetas' && <TagsSection />}
                            {actual === 'checklists' && <ChecklistSection />}
                            {actual === 'clasificacion' && <OptionsSection titulo="Categorías y tipos de actividad" categorias={['CATEGORIA', 'TIPO_ACTIVIDAD']} />}
                            {actual === 'demoras' && <OptionsSection titulo="Áreas y motivos de demora" categorias={['AREA_DEMORA', 'MOTIVO_DEMORA']} />}
                            {actual === 'mano_obra' && <OSSection />}
                        </div>
                    )}
                    {actual === 'mano_obra' && veCostos && <CostosManoObra />}
                </>
            )}
        </div>
    );
}
