'use client';

import ModuleHeader from '@/components/ModuleHeader';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { formatWhatsAppMessage } from '@/lib/whatsappFormatter';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { showToast } from '@/components/Toast';
import { safeApiRequest } from '@/lib/offline';
import { usePlanningStore } from '@/lib/store/usePlanningStore';
import {
    Calendar as CalendarIcon,
    Plus,
    Save,
    Copy,
    MessageCircle,
    Trash2,
    Clock,
    Users as UsersIcon,
    AlertCircle,
    Files,
    Star,
    ChevronUp,
    ChevronDown,
    StickyNote,
    X,
    PanelLeftOpen,
    Send
} from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import VacacionesPanel from '@/components/planning/VacacionesPanel';
import SemanaPanel from '@/components/planning/SemanaPanel';
import { Badge } from '@/components/ui';
import { feriadoEn, seTrabaja } from '@/lib/feriados';
import { useFeriados } from '@/lib/store/useFeriadosStore';

import SearchableSelect from '@/components/SearchableSelect';
import { Layout } from 'lucide-react';
import { getProjectOptions } from '@/lib/projectSelectHelper';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { useRef } from 'react';

import ListaBuscable from '@/components/ui/ListaBuscable';
export default function PlanningPage() {
    const {
        fecha: storeFecha,
        setFecha: setStoreFecha,
        blocksByDate,
        setBlocksForDate
    } = usePlanningStore();

    useFeriados();
    const [isHydrated, setIsHydrated] = useState(false);
    const [projects, setProjects] = useState<any[]>([]);
    const [operators, setOperators] = useState<any[]>([]);
    const [favorites, setFavorites] = useState<any[]>([]);
    const [recentProjects, setRecentProjects] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [duplicateDate, setDuplicateDate] = useState('');
    const router = useRouter();

    // Pestañas: la agenda del día, la planificación semanal (?tab=semana) y las vacaciones (?tab=vacaciones, lo usa el aviso a supervisores)
    type Tab = 'agenda' | 'semana' | 'vacaciones';
    const [tab, setTab] = useState<Tab>('agenda');
    useEffect(() => {
        const t = new URLSearchParams(window.location.search).get('tab');
        if (t === 'vacaciones' || t === 'semana') setTab(t);
    }, []);
    const cambiarTab = (t: Tab) => {
        setTab(t);
        const url = new URL(window.location.href);
        if (t !== 'agenda') url.searchParams.set('tab', t);
        else url.searchParams.delete('tab');
        window.history.replaceState(null, '', url.toString());
    };

    useEffect(() => {
        const stored = localStorage.getItem('currentUser');
        if (stored) {
            const user = JSON.parse(stored);
            if (user.role?.toLowerCase() === 'operador') {
                router.replace('/timesheets');
            }
        }
    }, [router]);

    // Hydration fix for client-side persistence
    useEffect(() => {
        setIsHydrated(true);
        if (!storeFecha) {
            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            setStoreFecha(format(tomorrow, 'yyyy-MM-dd'));
        }
    }, [storeFecha, setStoreFecha]);

    // Use store values
    const fecha = storeFecha || '';
    const blocks = blocksByDate[fecha] || [];

    // Helper to update blocks for current fecha
    const setBlocks = (update: any[] | ((prev: any[]) => any[])) => {
        const nextBlocks = typeof update === 'function' ? update(blocks) : update;
        setBlocksForDate(fecha, nextBlocks);
    };

    // Mobile panels
    const [showWhatsApp, setShowWhatsApp] = useState(false);
    const [showFavorites, setShowFavorites] = useState(false);
    const [expandedIndices, setExpandedIndices] = useState<number[]>([]);

    const [isConfirmOpen, setIsConfirmOpen] = useState(false);
    const [favoriteToDelete, setFavoriteToDelete] = useState<string | null>(null);
    const [isPromptOpen, setIsPromptOpen] = useState(false);
    const [promptValue, setPromptValue] = useState('');
    const [blockToFavorite, setBlockToFavorite] = useState<any>(null);

    const loadPlanning = useCallback(async () => {
        if (!fecha || !isHydrated) return;

        // If we already have blocks for this date in the store,
        // we skip the API call to keep unsaved changes or respect the empty state.
        if (blocksByDate[fecha] !== undefined) {
            setIsLoading(false);
            return;
        }

        setIsLoading(true);
        try {
            const data = await safeApiRequest(`/api/planning?fecha=${fecha}&t=${Date.now()}`).then(res => res.json());
            if (data && data.blocks) {
                setBlocks(data.blocks);
            } else {
                setBlocks([]);
            }
        } catch (error) {
            console.error('Error loading planning:', error);
            setBlocks([]); // Ensure we mark it as loaded even on error
        } finally {
            setIsLoading(false);
        }
    }, [fecha, isHydrated]); // eslint-disable-line react-hooks/exhaustive-deps

    const loadData = useCallback(async () => {
        try {
            const [p, o, f] = await Promise.all([
                safeApiRequest('/api/projects').then(res => res.json()),
                safeApiRequest('/api/operators').then(res => res.json()),
                safeApiRequest('/api/favorites').then(res => res.json())
            ]);
            setProjects(p.filter((x: any) => x.activo && x.estado !== 'finalizado'));
            setOperators(o.filter((x: any) => x.activo && (x.role === 'operador' || x.role === 'supervisor')));
            setFavorites(f);
            
            const stored = localStorage.getItem('currentUser');
            if (stored) {
                const user = JSON.parse(stored);
                if (user?.id || user?.nombreCompleto) {
                    try {
                        const url = new URL('/api/projects/recent', window.location.origin);
                        if (user.id) url.searchParams.append('userId', user.id);
                        if (user.nombreCompleto) url.searchParams.append('userName', user.nombreCompleto);
                        const recentData = await safeApiRequest(url.toString()).then(res => res.json());
                        setRecentProjects(Array.isArray(recentData) ? recentData : []);
                    } catch(e) {}
                }
            }
        } catch (error) {
            console.error('Error loading static data:', error);
        }
    }, []);

    useEffect(() => { loadData(); }, [loadData]);
    useEffect(() => {
        if (isHydrated) loadPlanning();
    }, [loadPlanning, isHydrated]);

    // Quién está de vacaciones el día de la agenda: no se puede asignar (se relee al volver de la pestaña Vacaciones)
    const [deVacaciones, setDeVacaciones] = useState<Map<string, string>>(new Map());
    useEffect(() => {
        if (!fecha || tab !== 'agenda') return;
        let vigente = true;
        safeApiRequest(`/api/planning/vacaciones?fecha=${fecha}`)
            .then(res => (res.ok ? res.json() : { deVacaciones: [] }))
            .then((d: { deVacaciones?: { operatorId: string; hasta: string }[] }) => {
                if (vigente) setDeVacaciones(new Map((d.deVacaciones || []).map(v => [v.operatorId, v.hasta])));
            })
            .catch(() => { if (vigente) setDeVacaciones(new Map()); });
        return () => { vigente = false; };
    }, [fecha, tab]);

    const addBlock = (type: 'work' | 'note' = 'work') => {
        const newBlock = type === 'work' ? {
            projectId: '',
            projectName: '',
            startTime: '08:00',
            endTime: '',
            note: '',
            operatorIds: [],
            operatorNames: [],
            isNoteOnly: false
        } : {
            projectId: null,
            projectName: 'Nota',
            startTime: '',
            note: '',
            operatorIds: [],
            operatorNames: [],
            isNoteOnly: true
        };
        setBlocks(prev => [...prev, newBlock]);
    };

    const removeBlock = (indexToDelete: number) => {
        setBlocks(prev => prev.filter((_, index) => index !== indexToDelete));
    };

    const updateBlock = (index: number, field: string, value: any) => {
        setBlocks(prev => {
            const newBlocks = [...prev];
            const updatedBlock = { ...newBlocks[index], [field]: value };
            if (field === 'projectId') {
                const project = projects.find(p => p.id === value);
                updatedBlock.projectName = project ? (project.codigoProyecto ? `${project.codigoProyecto} | ${project.nombre}` : project.nombre) : '';
            }
            if (field === 'operatorIds') {
                updatedBlock.operatorNames = value.map((id: string) => {
                    const op = operators.find(o => o.id === id);
                    return op ? op.nombreCompleto : '';
                });
            }
            newBlocks[index] = updatedBlock;
            return newBlocks;
        });
    };

    const moveBlock = (index: number, direction: 'up' | 'down') => {
        const newBlocks = [...blocks];
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= newBlocks.length) return;
        [newBlocks[index], newBlocks[targetIndex]] = [newBlocks[targetIndex], newBlocks[index]];
        setBlocks(newBlocks);
    };

    const saveAsFavorite = (block: any) => {
        setBlockToFavorite(block);
        setPromptValue(block.projectName || 'Bloc de nota');
        setIsPromptOpen(true);
    };

    const confirmSaveFavorite = async () => {
        if (!promptValue.trim() || !blockToFavorite) return;
        setIsPromptOpen(false);
        const data = { ...blockToFavorite, name: promptValue.trim() };
        try {
            const res = await safeApiRequest('/api/favorites', {
                method: 'POST',
                body: JSON.stringify(data)
            }).then(r => r.json());
            setFavorites(prev => [...prev, res]);
            showToast('Guardado en favoritos', 'success');
        } catch (e) {
            showToast('Error al guardar favorito', 'error');
        }
    };

    const addFromFavorite = (fav: any) => {
        const newBlock = {
            ...fav,
            operatorIds: fav.operatorIds || [],
            operatorNames: fav.operatorNames || [],
            id: undefined
        };
        setBlocks(prev => [...prev, newBlock]);
        setShowFavorites(false);
    };

    const handleDeleteFavoriteClick = (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        setFavoriteToDelete(id);
        setIsConfirmOpen(true);
    };

    const confirmDeleteFavorite = async () => {
        if (!favoriteToDelete) return;
        const id = favoriteToDelete;
        await safeApiRequest(`/api/favorites?id=${id}`, { method: 'DELETE' });
        setFavorites(prev => prev.filter(f => f.id !== id));
        setIsConfirmOpen(false);
        setFavoriteToDelete(null);
    };

    const handleSave = async () => {
        setIsSaving(true);
        try {
            const res = await safeApiRequest('/api/planning', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fecha, blocks })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                showToast(err.error || 'Error al guardar', 'error');
                return;
            }
            showToast('Planificación guardada con éxito', 'success');
        } catch (error) {
            showToast('Error al guardar', 'error');
        } finally { setIsSaving(false); }
    };

    const handleDuplicate = async () => {
        if (!duplicateDate) return;
        setIsLoading(true);
        try {
            const data = await safeApiRequest(`/api/planning?fecha=${duplicateDate}&t=${Date.now()}`).then(res => res.json());
            if (data && data.blocks && data.blocks.length > 0) {
                setBlocks(data.blocks);
                showToast(`Planificación copiada de ${duplicateDate}`, 'success');
            } else { showToast('No se encontró planificación para esa fecha', 'info'); }
        } catch (error) { showToast('Error al duplicar', 'error'); } finally { setIsLoading(false); }
    };

    const whatsappMessage = formatWhatsAppMessage({ date: fecha, blocks });
    const copyToClipboard = () => { navigator.clipboard.writeText(whatsappMessage); showToast('Mensaje copiado al portapapeles', 'success'); };
    const openInWhatsApp = () => { const url = `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`; window.open(url, '_blank'); };

    const registerCommand = useCommandStore((state) => state.registerCommand);
    const unregisterCommand = useCommandStore((state) => state.unregisterCommand);
    const latestActions = useRef({
        addWorkBlock: () => addBlock('work'),
        addNoteBlock: () => addBlock('note'),
        save: handleSave,
        copyWA: copyToClipboard
    });
    
    useEffect(() => {
        latestActions.current = {
            addWorkBlock: () => addBlock('work'),
            addNoteBlock: () => addBlock('note'),
            save: handleSave,
            copyWA: copyToClipboard
        };
    });

    useEffect(() => {
        registerCommand({
            id: 'planning-add-block',
            label: 'Añadir Bloque',
            category: 'Contextual',
            keys: ['ctrl', 'n'],
            action: () => latestActions.current.addWorkBlock()
        });
        registerCommand({
            id: 'planning-add-note',
            label: 'Añadir Nota',
            category: 'Contextual',
            keys: ['ctrl', 'shift', 'n'],
            action: () => latestActions.current.addNoteBlock()
        });
        registerCommand({
            id: 'planning-save',
            label: 'Guardar Planificación',
            category: 'Contextual',
            keys: ['ctrl', 's'],
            action: () => latestActions.current.save()
        });
        return () => {
            unregisterCommand('planning-add-block');
            unregisterCommand('planning-add-note');
            unregisterCommand('planning-save');
        };
    }, [registerCommand, unregisterCommand]);

    const handleNotifyPlanning = async () => {
        try {
            const res = await safeApiRequest('/api/planning/notify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fecha, blocks })
            }).then(r => r.json());

            if (res.success) {
                showToast(`Planificación enviada a ${res.notifiedCount} operadores: ${res.notifiedNames.join(', ')}`, 'success');
            } else {
                showToast('Error al enviar notificaciones', 'error');
            }
        } catch (error) {
            showToast('Error de conexión al notificar', 'error');
        }
    };

    // Safety check for display date during hydration
    if (!isHydrated || !fecha) return <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
    </div>;

    const feriado = feriadoEn(fecha);
    const dateObj = new Date(fecha + 'T12:00:00');
    const dayName = format(dateObj, "EEEE", { locale: es });
    const formattedDate = format(dateObj, "dd/MM/yyyy");
    const displayDate = `${dayName.charAt(0).toUpperCase() + dayName.slice(1)} ${formattedDate}`;

    return (
        <div className="w-full space-y-4 md:space-y-8 animate-in fade-in duration-200 pb-20">
            {/* Page Title */}
            <ModuleHeader
                title="Agenda del equipo"
                description="Gestiona y organiza el cronograma de trabajo"
                icon={<CalendarIcon className="w-5 h-5" />}
                tabs={[
                    { id: 'agenda', label: 'Agenda' },
                    { id: 'semana', label: 'Semana' },
                    { id: 'vacaciones', label: 'Vacaciones' },
                ]}
                activeTabId={tab}
                onTabChange={(id) => cambiarTab(id as Tab)}
            />

            {tab === 'vacaciones' ? (
                <VacacionesPanel personas={operators} />
            ) : tab === 'semana' ? (
                <SemanaPanel personas={operators} proyectos={projects} />
            ) : (
            <>

            {/* Header / Date Selector — compact on mobile */}
            <div className="bg-card text-card-foreground p-4 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm dark:shadow-none">
                <div className="mb-4 flex flex-wrap items-center gap-2">
                    <h2 className="text-title text-slate-900 dark:text-slate-50 capitalize">{displayDate}</h2>
                    {feriado && <Badge tone={seTrabaja(feriado) ? 'neutral' : 'info'}>{seTrabaja(feriado) ? 'No laborable' : 'Feriado'}: {feriado.nombre}</Badge>}
                </div>

                <div className="flex items-center gap-2">
                    <div className="relative group flex-1">
                        <CalendarIcon className="hidden md:block absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500 group-focus-within:text-primary transition-colors" />
                        <input
                            type="date"
                            className="h-[50px] bg-card border border-slate-200 dark:border-slate-700 rounded-2xl px-3 md:pl-10 md:pr-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-4 focus:ring-primary/10 focus:border-primary outline-none transition-all w-full appearance-none"
                            value={fecha}
                            onChange={e => setStoreFecha(e.target.value)}
                        />
                    </div>
                    <div className="h-8 w-[1px] bg-slate-200 dark:bg-slate-700 hidden md:block"></div>
                    <input type="date" className="h-[50px] bg-card border border-slate-200 dark:border-slate-700 rounded-2xl px-3 text-sm font-bold text-slate-700 dark:text-slate-200 outline-none flex-1 md:flex-none md:w-44 appearance-none" value={duplicateDate} onChange={e => setDuplicateDate(e.target.value)} />
                    <button onClick={handleDuplicate} className="btn-icon-inline p-2 text-slate-500 dark:text-slate-400 hover:text-primary hover:bg-primary/5 rounded-xl border border-slate-200 dark:border-slate-700 transition-colors shrink-0" title="Copiar de otra fecha">
                        <Files className="w-4 h-4" />
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-8 items-start">
                {/* Main Editor */}
                <div className="lg:col-span-8 space-y-3 md:space-y-6">
                    {/* Toolbar — compact on mobile */}
                    <div className="flex justify-between items-center px-1">
                        <div className="flex items-center gap-2">
                            {/* Favorites toggle — mobile only */}
                            <button
                                onClick={() => setShowFavorites(true)}
                                className="md:hidden flex items-center gap-1.5 text-slate-500 dark:text-slate-400 text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-all"
                            >
                                <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                                <span className="hidden xs:inline">Favoritos</span>
                            </button>
                            <h3 className="hidden md:flex font-semibold text-slate-700 dark:text-slate-200 items-center gap-2">
                                <Clock className="w-4 h-4 text-primary" /> Bloques de Trabajo
                            </h3>
                        </div>
                        <div className="flex gap-1.5 md:gap-2">
                            <button onClick={() => addBlock('note')} className="flex items-center gap-1.5 bg-muted text-slate-600 dark:text-slate-300 px-3 py-2 rounded-xl text-xs font-semibold hover:bg-slate-200 transition-all">
                                <StickyNote className="w-3.5 h-3.5" /> Nota
                            </button>
                            <button onClick={() => addBlock('work')} className="flex items-center gap-1.5 bg-primary text-white px-3 py-2 rounded-xl text-xs font-semibold hover:bg-primary-hover transition-all">
                                <Plus className="w-3.5 h-3.5" /> Bloque
                            </button>
                        </div>
                    </div>

                    {isLoading ? (
                        <div className="flex flex-col items-center justify-center py-20 animate-pulse"><div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin mb-4"></div><p className="text-slate-400 dark:text-slate-500 font-medium">Cargando...</p></div>
                    ) : (
                        <div className="space-y-3 md:space-y-4">
                            {blocks.map((block, index) => {
                                const isCollapsed = !expandedIndices.includes(index);
                                const estadoOperador = (op: { id: string }) => {
                                    const isSelected = block.operatorIds.includes(op.id);
                                    const isFirstBlock = index === 0;
                                    const isUsedElsewhere = blocks.some((otherBlock, otherIndex) => index !== otherIndex && otherBlock.operatorIds.includes(op.id));
                                    const hasConflict = isUsedElsewhere && blocks.some((b, i) => {
                                        if (i === index || !b.operatorIds.includes(op.id)) return false;
                                        return !b.endTime || (!!block.startTime && block.startTime < b.endTime);
                                    });
                                    const vacacionesHasta = deVacaciones.get(op.id);
                                    const isDisabled = !isSelected && (!!vacacionesHasta || (!isFirstBlock && isUsedElsewhere && (!block.startTime || hasConflict)));
                                    return { isSelected, isDisabled, hasConflict, vacacionesHasta };
                                };
                                const toggleCollapse = () => {
                                    setExpandedIndices(prev =>
                                        prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index]
                                    );
                                };

                                return (
                                    <div key={`block-${index}`} className="bg-card text-card-foreground rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm relative group hover:border-primary/30 transition-all duration-300 overflow-hidden">
                                        {/* Top Controls & Collapse Trigger */}
                                        <div className="flex items-center px-4 md:px-6 py-3 border-b border-transparent group-hover:bg-slate-50/50 transition-colors">
                                            <div className="flex items-center gap-0.5 shrink-0">
                                                <button
                                                    onClick={() => moveBlock(index, 'up')}
                                                    disabled={index === 0}
                                                    className="btn-icon-inline p-1 text-slate-300 hover:text-primary hover:bg-primary/5 rounded-lg disabled:opacity-0 transition-all"
                                                >
                                                    <ChevronUp className="w-4 h-4 md:w-5 md:h-5" />
                                                </button>
                                                <button
                                                    onClick={() => moveBlock(index, 'down')}
                                                    disabled={index === blocks.length - 1}
                                                    className="btn-icon-inline p-1 text-slate-300 hover:text-primary hover:bg-primary/5 rounded-lg disabled:opacity-0 transition-all"
                                                >
                                                    <ChevronDown className="w-4 h-4 md:w-5 md:h-5" />
                                                </button>
                                            </div>

                                            {/* Clickable area for collapse */}
                                            <div
                                                className="flex-1 flex justify-center items-center cursor-pointer h-10 select-none"
                                                onClick={toggleCollapse}
                                            >
                                                {isCollapsed ? (
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-tight truncate max-w-[150px] md:max-w-xs px-2 py-1 bg-muted rounded-lg">
                                                            {block.projectName || 'Sin Proyecto'}
                                                        </span>
                                                        <ChevronDown className="w-4 h-4 text-slate-400 dark:text-slate-500 animate-bounce-slow" />
                                                    </div>
                                                ) : (
                                                    <div className="w-12 h-1.5 bg-muted text-muted-foreground/50 rounded-full group-hover:bg-slate-200 transition-colors"></div>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    onClick={() => saveAsFavorite(block)}
                                                    className="btn-icon-inline p-2 text-slate-300 hover:text-amber-500 hover:bg-amber-50 rounded-lg transition-all"
                                                >
                                                    <Star className="w-4 h-4 md:w-5 md:h-5" />
                                                </button>
                                                <button
                                                    onClick={() => removeBlock(index)}
                                                    className="btn-icon-inline p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                                                >
                                                    <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                                                </button>
                                            </div>
                                        </div>

                                        {!isCollapsed && (
                                            <div className="p-4 md:p-6 pt-2 md:pt-4 animate-in slide-in-from-top-2 duration-200">
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8">
                                                    <div className="space-y-3 md:space-y-5">
                                                        <div className="space-y-1.5">
                                                            <label className="md:text-xs px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">Tipo / Proyecto</label>
                                                            {block.isNoteOnly ? (
                                                                <div className="w-full bg-muted border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 px-3 text-sm text-slate-500 dark:text-slate-400 font-bold italic flex items-center gap-2">
                                                                    <StickyNote className="w-4 h-4" /> NOTA LIBRE
                                                                </div>
                                                            ) : (
                                                                <SearchableSelect
                                                                    options={getProjectOptions(projects, recentProjects)}
                                                                    value={block.projectId || ''}
                                                                    onChange={(val) => updateBlock(index, 'projectId', val)}
                                                                    placeholder="Seleccionar Proyecto"
                                                                />
                                                            )}
                                                        </div>

                                                        {!block.isNoteOnly && (
                                                            <div className="grid grid-cols-2 gap-3">
                                                                <div className="space-y-1.5">
                                                                    <label className="md:text-xs px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">Inicio</label>
                                                                    <input type="time" className="w-full h-[50px] bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl px-4 text-sm font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-4 focus:ring-primary/10 transition-all appearance-none" value={block.startTime || ''} onChange={e => updateBlock(index, 'startTime', e.target.value)} />
                                                                </div>
                                                                <div className="space-y-1.5">
                                                                    <label className="md:text-xs px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">Fin</label>
                                                                    <input type="time" className="w-full h-[50px] bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl px-4 text-sm font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-4 focus:ring-primary/10 transition-all appearance-none" value={block.endTime || ''} onChange={e => updateBlock(index, 'endTime', e.target.value)} />
                                                                </div>
                                                            </div>
                                                        )}

                                                        <div className="space-y-1.5">
                                                            <label className="md:text-xs px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">{block.isNoteOnly ? 'Contenido de la Nota' : 'Nota / Detalles'}</label>
                                                            <textarea
                                                                placeholder={block.isNoteOnly ? "Escribe tu mensaje aquí..." : "Añade detalles relevantes..."}
                                                                className="w-full bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 px-3 text-sm text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-primary/20 resize-none h-16 md:h-24"
                                                                value={block.note || ''} onChange={e => updateBlock(index, 'note', e.target.value)}
                                                            />
                                                        </div>
                                                    </div>

                                                    {!block.isNoteOnly && (
                                                        <div className="space-y-2">
                                                            <div className="flex justify-between items-center px-1">
                                                                <label className="md:text-xs text-[13px] font-medium text-slate-700 dark:text-slate-200">Operadores</label>
                                                                <span className="text-[11px] bg-muted text-slate-500 dark:text-slate-400 px-2 py-0.5 rounded-full">{block.operatorIds.length} sel.</span>
                                                            </div>
                                                            <ListaBuscable
                                                                items={operators}
                                                                getId={op => op.id}
                                                                getTexto={op => op.nombreCompleto}
                                                                isDisabled={op => estadoOperador(op).isDisabled}
                                                                onToggle={op => {
                                                                    const sel = block.operatorIds.includes(op.id);
                                                                    updateBlock(index, 'operatorIds', sel ? block.operatorIds.filter((id: string) => id !== op.id) : [...block.operatorIds, op.id]);
                                                                }}
                                                                aria-label="Buscar operador"
                                                                placeholder="Buscar operador…"
                                                                listClassName="bg-slate-50/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-2 md:p-4 max-h-[160px] md:max-h-[250px] overflow-y-auto space-y-0.5 custom-scrollbar overscroll-contain"
                                                                renderItem={op => {
                                                                    const { isSelected, isDisabled, hasConflict, vacacionesHasta } = estadoOperador(op);
                                                                    return (
                                                                        <label key={op.id} className={`flex items-center gap-2 p-2 md:p-3 rounded-xl transition-all text-sm ${isSelected ? 'bg-primary/20 text-primary-dark font-medium border border-primary/20' : isDisabled ? 'opacity-40 cursor-not-allowed bg-background text-foreground text-slate-400 dark:text-slate-500' : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-transparent cursor-pointer'}`}>
                                                                            <input type="checkbox" className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-primary disabled:cursor-not-allowed shrink-0" checked={isSelected} disabled={isDisabled} onChange={e => {
                                                                                const next = e.target.checked ? [...block.operatorIds, op.id] : block.operatorIds.filter((id: string) => id !== op.id);
                                                                                updateBlock(index, 'operatorIds', next);
                                                                            }} />
                                                                            <div className="flex flex-col min-w-0">
                                                                                <span className="text-xs md:text-sm truncate">{op.nombreCompleto}</span>
                                                                                {vacacionesHasta ? (
                                                                                    <span className="text-[11px] font-bold uppercase text-red-400">De vacaciones hasta el {vacacionesHasta.slice(8, 10)}/{vacacionesHasta.slice(5, 7)}{isSelected ? ' · sacalo para guardar' : ''}</span>
                                                                                ) : isDisabled && !isSelected && <span className="text-[11px] font-bold uppercase text-red-400">{hasConflict ? 'Ocupado' : 'Re-Asignar'}</span>}
                                                                            </div>
                                                                        </label>
                                                                    );
                                                                }}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Desktop Sidebar — hidden on mobile */}
                <div className="hidden lg:block lg:col-span-4 sticky top-24 space-y-6">
                    {/* WhatsApp Preview */}
                    <div className="bg-card text-card-foreground p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-xl space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 italic flex items-center gap-2">PREVIEW <span className="text-primary not-italic bg-primary/10 px-2 py-0.5 rounded text-[11px] tracking-wider uppercase">WhatsApp</span></h3>
                        </div>
                        <div className="whatsapp-preview text-xs min-h-[150px]">{whatsappMessage}</div>
                        <div className="grid grid-cols-2 gap-2">
                            <button onClick={copyToClipboard} className="bg-slate-900 text-white p-3 rounded-xl font-bold hover:bg-slate-800 transition-all text-xs flex items-center justify-center gap-2"><Copy className="w-4 h-4" /> Copiar</button>
                            <button onClick={handleNotifyPlanning} className="bg-indigo-600 text-white p-3 rounded-xl font-bold hover:bg-indigo-700 transition-all text-xs flex items-center justify-center gap-2"><Send className="w-4 h-4" /> Notificar</button>
                        </div>
                        <div className="pt-2">
                            <button onClick={openInWhatsApp} className="w-full bg-[#25D366]/10 text-[#128C7E] p-2.5 rounded-xl font-bold hover:bg-[#25D366]/20 transition-all text-[12px] flex items-center justify-center gap-2 border border-[#25D366]/20"><MessageCircle className="w-3.5 h-3.5" /> Abrir en WhatsApp</button>
                        </div>
                        <button onClick={handleSave} disabled={isSaving} className="w-full bg-green-600 text-white py-4 rounded-xl font-bold hover:bg-green-700 transition-all flex items-center justify-center gap-3">
                            {isSaving ? <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin"></div> : <Save className="w-5 h-5" />}
                            {isSaving ? 'Guardando...' : 'Guardar Planificación'}
                        </button>
                    </div>

                    {/* Favorite Blocks */}
                    <div className="bg-card text-card-foreground p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2 uppercase tracking-tight">
                            <Star className="w-4 h-4 text-amber-500 fill-amber-500" /> Plantillas Favoritas
                        </h3>
                        <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1 custom-scrollbar">
                            {favorites.map(fav => (
                                <div key={fav.id} onClick={() => addFromFavorite(fav)} className="p-3 bg-background text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl hover:border-primary/40 hover:bg-primary/5 cursor-pointer transition-all group flex justify-between items-center">
                                    <div className="flex items-center gap-3 overflow-hidden">
                                        <div className={`p-2 rounded-lg ${fav.isNoteOnly ? 'bg-amber-100 text-amber-600' : 'bg-primary/10 text-primary'}`}>
                                            {fav.isNoteOnly ? <StickyNote className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                                        </div>
                                        <div className="truncate">
                                            <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{fav.name}</p>
                                            <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{fav.isNoteOnly ? 'Tipo: Nota' : `Ref: ${fav.projectName || 'Sin Proyecto'}`}</p>
                                        </div>
                                    </div>
                                    <button onClick={(e) => handleDeleteFavoriteClick(fav.id, e)} className="btn-icon-inline p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg opacity-0 group-hover:opacity-100 transition-all"><X className="w-4 h-4" /></button>
                                </div>
                            ))}
                            {favorites.length === 0 && <p className="text-[11px] text-slate-400 dark:text-slate-500 italic text-center py-4">No tienes plantillas guardadas</p>}
                        </div>
                    </div>
                </div>
            </div>

            {/* ============================================ */}
            {/* MOBILE: Floating Action Buttons              */}
            {/* ============================================ */}
            <div className="lg:hidden fixed bottom-20 right-4 z-40 flex flex-col gap-2">
                {/* Save button */}
                <button
                    onClick={handleSave}
                    disabled={isSaving}
                    className="w-12 h-12 bg-green-600 text-white rounded-full shadow-lg flex items-center justify-center hover:bg-green-700 transition-all"
                    title="Guardar"
                >
                    {isSaving ? <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin"></div> : <Save className="w-5 h-5" />}
                </button>
                {/* WhatsApp FAB */}
                <button
                    onClick={() => setShowWhatsApp(true)}
                    className="w-12 h-12 bg-[#25D366] text-white rounded-full shadow-lg shadow-[#25D366]/30 flex items-center justify-center hover:bg-[#22c35e] transition-all"
                    title="WhatsApp Preview"
                >
                    <MessageCircle className="w-5 h-5" />
                </button>
            </div>

            {/* ============================================ */}
            {/* MOBILE: WhatsApp Preview Modal               */}
            {/* ============================================ */}
            {showWhatsApp && (
                <div className="lg:hidden fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/50 animate-in fade-in duration-200" onClick={() => setShowWhatsApp(false)}>
                    <div className="bg-card text-card-foreground w-full max-h-[85vh] rounded-t-3xl shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200" onClick={e => e.stopPropagation()}>
                        {/* Handle bar */}
                        <div className="flex justify-center pt-3 pb-1">
                            <div className="w-10 h-1 bg-slate-300 rounded-full"></div>
                        </div>
                        <div className="p-5 space-y-4 overflow-y-auto max-h-[calc(85vh-40px)]">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 italic flex items-center gap-2">PREVIEW <span className="text-primary not-italic bg-primary/10 px-2 py-0.5 rounded text-[11px] tracking-wider uppercase">WhatsApp</span></h3>
                                <button onClick={() => setShowWhatsApp(false)} className="btn-icon-inline p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full text-slate-400 dark:text-slate-500"><X className="w-5 h-5" /></button>
                            </div>
                            <div className="whatsapp-preview text-xs min-h-[120px]">{whatsappMessage}</div>
                            <div className="grid grid-cols-2 gap-2">
                                <button onClick={copyToClipboard} className="bg-slate-900 text-white p-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all"><Copy className="w-4 h-4" /> Copiar</button>
                                <button onClick={handleNotifyPlanning} className="bg-indigo-600 text-white p-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all"><Send className="w-4 h-4" /> Notificar</button>
                            </div>
                            <div className="pt-2">
                                <button onClick={openInWhatsApp} className="w-full bg-[#25D366]/10 text-[#128C7E] p-3 rounded-xl font-bold text-[12px] flex items-center justify-center gap-2 transition-all border border-[#25D366]/20"><MessageCircle className="w-4 h-4" /> Abrir WA</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ============================================ */}
            {/* MOBILE: Favorites Slide-in Panel             */}
            {/* ============================================ */}
            {showFavorites && (
                <div className="lg:hidden fixed inset-0 z-[100] flex bg-slate-950/50 animate-in fade-in duration-200" onClick={() => setShowFavorites(false)}>
                    <div className="bg-card text-card-foreground w-[85%] max-w-sm h-full shadow-2xl overflow-hidden animate-in slide-in-from-left duration-200" onClick={e => e.stopPropagation()}>
                        <div className="p-5 h-full flex flex-col">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2 uppercase tracking-tight">
                                    <Star className="w-4 h-4 text-amber-500 fill-amber-500" /> Plantillas Favoritas
                                </h3>
                                <button onClick={() => setShowFavorites(false)} className="btn-icon-inline p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full text-slate-400 dark:text-slate-500"><X className="w-5 h-5" /></button>
                            </div>
                            <div className="flex-1 overflow-y-auto space-y-2 overscroll-contain">
                                {favorites.map(fav => (
                                    <div key={fav.id} onClick={() => addFromFavorite(fav)} className="p-3 bg-background text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl hover:border-primary/40 hover:bg-primary/5 cursor-pointer transition-all group flex justify-between items-center">
                                        <div className="flex items-center gap-3 overflow-hidden">
                                            <div className={`p-2 rounded-lg shrink-0 ${fav.isNoteOnly ? 'bg-amber-100 text-amber-600' : 'bg-primary/10 text-primary'}`}>
                                                {fav.isNoteOnly ? <StickyNote className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                                            </div>
                                            <div className="truncate">
                                                <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{fav.name}</p>
                                                <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{fav.isNoteOnly ? 'Tipo: Nota' : `Ref: ${fav.projectName || 'Sin Proyecto'}`}</p>
                                            </div>
                                        </div>
                                        <button onClick={(e) => handleDeleteFavoriteClick(fav.id, e)} className="btn-icon-inline p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all shrink-0"><X className="w-4 h-4" /></button>
                                    </div>
                                ))}
                                {favorites.length === 0 && (
                                    <div className="flex flex-col items-center justify-center py-12 text-slate-400 dark:text-slate-500">
                                        <Star className="w-10 h-10 mb-3 opacity-20" />
                                        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Sin plantillas</p>
                                        <p className="text-[11px] mt-1">Guarda bloques con la ★ para reutilizarlos</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
            </>
            )}

            <ConfirmDialog
                isOpen={isConfirmOpen}
                title="Eliminar Favorito"
                message="¿Estás seguro de que deseas eliminar esta plantilla favorita?"
                onConfirm={confirmDeleteFavorite}
                onCancel={() => setIsConfirmOpen(false)}
            />

            {isPromptOpen && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 animate-in fade-in duration-200">
                    <div className="bg-card text-card-foreground rounded-3xl shadow-xl w-[90%] max-w-sm overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="p-5">
                            <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-3">Nombre del favorito:</h3>
                            <input 
                                autoFocus
                                type="text" 
                                className="w-full bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-4 focus:ring-primary/10 transition-all"
                                value={promptValue}
                                onChange={e => setPromptValue(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && confirmSaveFavorite()}
                            />
                        </div>
                        <div className="flex bg-background text-foreground border-t border-slate-100 dark:border-slate-800 p-2 gap-2">
                            <button onClick={() => setIsPromptOpen(false)} className="flex-1 px-4 py-2.5 rounded-xl font-bold text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-200 transition-colors">Cancelar</button>
                            <button onClick={confirmSaveFavorite} disabled={!promptValue.trim()} className="flex-1 px-4 py-2.5 rounded-xl font-bold text-sm bg-primary text-white hover:bg-primary-hover transition-colors disabled:opacity-50">Aceptar</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
