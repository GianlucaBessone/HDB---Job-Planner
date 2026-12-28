'use client';

import { useState } from 'react';
import ProjectsHeader from '@/components/projects/ProjectsHeader';
import { EmptyState, LoadingState, Tabs } from '@/components/ui';
import { ChecklistSection, OSSection, OptionsSection, TagsSection } from '@/components/configuracion/secciones';
import CostosManoObra from '@/components/manoObra/CostosManoObra';
import RecursosCosto from '@/components/costos/RecursosCosto';
import { useAcceso } from '@/lib/store/useAccessStore';
import { useTituloMiga } from '@/lib/hooks/useTituloMiga';

type Seccion = 'etiquetas' | 'checklists' | 'clasificacion' | 'demoras' | 'mano_obra' | 'recursos';

const SECCIONES: { id: Seccion; label: string }[] = [
    { id: 'etiquetas', label: 'Etiquetas' },
    { id: 'checklists', label: 'Checklists por etiqueta' },
    { id: 'clasificacion', label: 'Categorías y actividades' },
    { id: 'demoras', label: 'Demoras del cliente' },
    { id: 'mano_obra', label: 'Mano de obra' },
    { id: 'recursos', label: 'Vehículos y equipos' },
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
    // Los costos tienen su propio permiso: cada uno ve las secciones que le corresponden
    const veCostos = puede('mano_obra.costos_ver') || puede('mano_obra.costos_gestionar');
    const veRecursos = puede('costos.recursos_gestionar');
    const secciones = SECCIONES.filter(s => (s.id === 'mano_obra' ? administra || veCostos : s.id === 'recursos' ? veRecursos : administra));
    const actual = secciones.some(s => s.id === seccion) ? seccion : secciones[0]?.id;

    return (
        <div className="w-full space-y-6">
            <ProjectsHeader activeTabId="ajustes" />
            {!cargado ? (
                <LoadingState label="Cargando…" />
            ) : !actual ? (
                <EmptyState title="Sin acceso a los ajustes" description="Los ajustes de proyectos los cambia quien administra la configuración." />
            ) : (
                <>
                    {secciones.length > 1 && <Tabs label="Ajustes de proyectos" tabs={secciones} value={actual} onChange={id => setSeccion(id as Seccion)} />}
                    {administra && actual !== 'recursos' && (
                        <div className="bg-card text-card-foreground border border-border rounded-xl p-6">
                            {actual === 'etiquetas' && <TagsSection />}
                            {actual === 'checklists' && <ChecklistSection />}
                            {actual === 'clasificacion' && <OptionsSection titulo="Categorías y tipos de actividad" categorias={['CATEGORIA', 'TIPO_ACTIVIDAD']} />}
                            {actual === 'demoras' && <OptionsSection titulo="Áreas y motivos de demora" categorias={['AREA_DEMORA', 'MOTIVO_DEMORA']} />}
                            {actual === 'mano_obra' && <OSSection />}
                        </div>
                    )}
                    {actual === 'mano_obra' && veCostos && <CostosManoObra />}
                    {actual === 'recursos' && <RecursosCosto />}
                </>
            )}
        </div>
    );
}
