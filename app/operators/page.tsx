'use client';
import ModuleHeader from '@/components/ModuleHeader';
import { BarraSeleccion, useSeleccion } from '@/components/ui';
import { avisarLote, enLote } from '@/lib/lote';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
    Plus,
    Search,
    Trash2,
    Users as UsersIcon,
    Tag as TagIcon,
    X,
    UserPlus,
    CheckCircle2,
    ShieldAlert,
    AlertCircle,
    Edit3,
    XCircle,
    LayoutGrid,
    List,
    SmartphoneNfc,
    RefreshCcw,
    KeyRound
} from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { safeApiRequest } from '@/lib/offline';
import SearchableSelect from '@/components/SearchableSelect';
import { showToast } from '@/components/Toast';
import { useViewState } from '@/lib/hooks/useViewState';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { useRef } from 'react';
import AccesosDialog from '@/components/operators/AccesosDialog';
import { useAcceso, useAccessStore } from '@/lib/store/useAccessStore';
import { puedeFuncion } from '@/lib/permisos';

// PREDEFINED_TAGS is now loaded dynamically from the backend config

/** Mensaje de error que devuelve la API (p. ej. un 403 por rango o por permisos). */
async function mensajeError(res: Response, porDefecto: string): Promise<string> {
    try {
        const data = await res.json();
        return data?.error || porDefecto;
    } catch {
        return porDefecto;
    }
}

export default function OperatorsPage() {
    const [operators, setOperators] = useState<any[]>([]);
    const [filters, setFilters] = useViewState('operators-filters', {
        searchTerm: '',
        viewMode: 'list' as 'grid' | 'list'
    });
    const { searchTerm, viewMode } = filters;
    const setSearchTerm = (val: string) => setFilters({ searchTerm: val });
    const setViewMode = (val: typeof viewMode) => setFilters({ viewMode: val });

    const [systemTags, setSystemTags] = useState<string[]>([]);
    const [categoriasMO, setCategoriasMO] = useState<{ id: string; nombre: string }[]>([]);

    const [isConfirmOpen, setIsConfirmOpen] = useState(false);
    const [operatorToDelete, setOperatorToDelete] = useState<string | null>(null);
    const [isResetAllConfirmOpen, setIsResetAllConfirmOpen] = useState(false);
    const [isResetDeviceConfirmOpen, setIsResetDeviceConfirmOpen] = useState(false);
    const [operatorToReset, setOperatorToReset] = useState<string | null>(null);
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingOperator, setEditingOperator] = useState<any>(null);
    // Control de accesos: usuario cuyos permisos especiales se están editando
    const [accesosDe, setAccesosDe] = useState<any>(null);
    const { puede } = useAcceso();
    const puedeAdministrarAccesos = puede('usuarios.accesos');
    // P17: permisos del catálogo en lugar de comparar el rol a mano
    const gestionaUsuarios = puede('usuarios.gestionar');
    const asignaRol = puede('usuarios.asignar_rol');
    const [formData, setFormData] = useState<any>({ nombreCompleto: '', activo: true, enVacaciones: false, etiquetas: [], role: 'operador', dni: '', posicion: '', pin: '1234' });
    const [customTag, setCustomTag] = useState('');
    // Pestañas: activos e inactivos por separado
    const [estado, setEstado] = useState<'activos' | 'inactivos'>('activos');
    const enPestana = (op: any) => (estado === 'activos' ? op.activo : !op.activo);

    useEffect(() => {
        const stored = localStorage.getItem('currentUser');
        let parsed = null;
        if (stored) {
            try {
                parsed = JSON.parse(stored);
                setCurrentUser(parsed);
            } catch (e) { }
        }
        loadData(false, parsed);
    }, []);

    const loadData = async (silent = false, userObj?: any) => {
        if (!silent) setIsLoading(true);
        try {
            const user = userObj || currentUser;
            const [opsRes, tagsRes, catRes] = await Promise.all([
                safeApiRequest('/api/operators'),
                safeApiRequest('/api/config/tags'),
                safeApiRequest('/api/mano-obra/categorias').catch(() => null),
            ]);
            if (catRes?.ok) {
                const cats = await catRes.json();
                if (Array.isArray(cats)) setCategoriasMO(cats);
            }
            
            if (opsRes.ok) {
                let data = await opsRes.json();
                if (!puedeFuncion('usuarios.gestionar', user?.role, useAccessStore.getState().permisos)) {
                    data = data.filter((op: any) => op.id === user.id);
                }
                setOperators(Array.isArray(data) ? data : []);
                // ?editar=<id> abre la edición de esa persona (enlace desde su ficha)
                const editar = !silent && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('editar') : null;
                const op = editar && Array.isArray(data) ? data.find((o: any) => o.id === editar) : null;
                if (op) openEdit(op);
            }
            if (tagsRes.ok) {
                const tagsData = await tagsRes.json();
                if (Array.isArray(tagsData)) {
                    setSystemTags(tagsData.filter((t: any) => t.active).map((t: any) => t.name));
                }
            }
        } catch (e) {
            console.error('Error loading data:', e);
        } finally {
            if (!silent) setIsLoading(false);
        }
    };

    const openCreate = () => {
        setEditingOperator(null);
        setFormData({ nombreCompleto: '', activo: true, enVacaciones: false, etiquetas: [], role: 'operador', dni: '', posicion: '', pin: '1234' });
        setIsModalOpen(true);
    };

    const openEdit = (op: any) => {
        setEditingOperator(op);
        setFormData({
            nombreCompleto: op.nombreCompleto,
            activo: op.activo,
            enVacaciones: op.enVacaciones || false,
            etiquetas: op.etiquetas || [],
            role: op.role || 'operador',
            dni: op.dni || '',
            posicion: op.posicion || '',
            manoObraCategoriaId: op.manoObraCategoriaId || '',
            pin: '' // vacío = mantener el PIN actual
        });
        setIsModalOpen(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!formData.nombreCompleto) return;

        const method = editingOperator ? 'PATCH' : 'POST';
        const url = editingOperator ? `/api/operators?id=${editingOperator.id}` : '/api/operators';

        const res = await safeApiRequest(url, {
            method,
            body: JSON.stringify({ ...formData, manoObraCategoriaId: formData.manoObraCategoriaId || null })
        });
        if (!res.ok) {
            showToast(await mensajeError(res, 'No se pudo guardar el usuario'), 'error');
            return;
        }

        setIsModalOpen(false);
        setEditingOperator(null);
        loadData(true);
    };

    const toggleTag = (tag: string) => {
        const current = formData.etiquetas;
        if (current.includes(tag)) {
            setFormData({ ...formData, etiquetas: current.filter(t => t !== tag) });
        } else {
            setFormData({ ...formData, etiquetas: [...current, tag] });
        }
    };

    const handleAddCustomTag = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && customTag.trim()) {
            e.preventDefault();
            if (!formData.etiquetas.includes(customTag.trim())) {
                setFormData({ ...formData, etiquetas: [...formData.etiquetas, customTag.trim()] });
            }
            setCustomTag('');
        }
    };

    const toggleStatus = async (id: string, currentStatus: boolean) => {
        // Optimistic update
        setOperators(prev => prev.map(op => op.id === id ? { ...op, activo: !currentStatus } : op));
        const res = await safeApiRequest(`/api/operators?id=${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ activo: !currentStatus })
        });
        if (!res.ok) {
            setOperators(prev => prev.map(op => op.id === id ? { ...op, activo: currentStatus } : op));
            showToast(await mensajeError(res, 'No se pudo cambiar el estado'), 'error');
        }
    };

    // ── Acciones masivas (P33) ─────────────────────────────────────
    const sinAcentos = (str: string) => (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const seleccion = useSeleccion();
    const [aplicandoLote, setAplicandoLote] = useState(false);
    // Uno mismo no entra en la selección: desactivarse en lote dejaría la sesión sin acceso.
    const seleccionables: string[] = gestionaUsuarios
        ? operators.filter(op => enPestana(op) && sinAcentos(op.nombreCompleto).includes(sinAcentos(searchTerm)) && op.id !== currentUser?.id).map(op => op.id)
        : [];
    const claveSeleccionables = seleccionables.join(',');
    const { recortar } = seleccion;
    useEffect(() => { recortar(claveSeleccionables ? claveSeleccionables.split(',') : []); }, [claveSeleccionables]); // eslint-disable-line react-hooks/exhaustive-deps

    const aplicarLote = async (cambios: { activo?: boolean; enVacaciones?: boolean }, hecho: string | [string, string]) => {
        const ids = Array.from(seleccion.ids);
        if (ids.length === 0) return;
        setAplicandoLote(true);
        const r = await enLote(ids, id => safeApiRequest(`/api/operators?id=${id}`, { method: 'PATCH', body: JSON.stringify(cambios) }));
        setAplicandoLote(false);
        avisarLote(r, ['persona', 'personas'], hecho);
        seleccion.limpiar();
        await loadData(true);
    };

    const handleDeleteClick = (id: string) => {
        setOperatorToDelete(id);
        setIsConfirmOpen(true);
    };

    const confirmDelete = async () => {
        if (!operatorToDelete) return;
        const id = operatorToDelete;
        const res = await safeApiRequest(`/api/operators?id=${id}`, { method: 'DELETE' });
        setIsConfirmOpen(false);
        setOperatorToDelete(null);
        if (!res.ok) {
            showToast(await mensajeError(res, 'No se pudo eliminar el usuario'), 'error');
            return;
        }
        const data = await res.json().catch(() => null);
        if (data?.modo === 'desactivado') {
            // Tiene horas, fichadas u órdenes: queda inactivo para no perder ese historial.
            setOperators(prev => prev.map(op => op.id === id ? { ...op, activo: false } : op));
            showToast('Tiene historial: quedó desactivado en lugar de eliminarse', 'info');
            return;
        }
        setOperators(prev => prev.filter(op => op.id !== id));
        showToast('Usuario eliminado', 'success');
    };

    const handleResetAllClick = () => {
        setIsResetAllConfirmOpen(true);
    };

    const confirmResetAllDevices = async () => {
        const res = await safeApiRequest('/api/operators/reset-devices', { method: 'POST' });
        setIsResetAllConfirmOpen(false);
        if (!res.ok) {
            showToast(await mensajeError(res, 'No se pudieron resetear los dispositivos'), 'error');
            return;
        }
        loadData(true);
        showToast('Se han reseteado los dispositivos de todos los operadores.', 'success');
    };

    const handleResetDeviceClick = (id: string) => {
        setOperatorToReset(id);
        setIsResetDeviceConfirmOpen(true);
    };

    const confirmResetDevice = async () => {
        if (!operatorToReset) return;
        const id = operatorToReset;
        const res = await safeApiRequest(`/api/operators?id=${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ primaryDeviceId: null })
        });
        setIsResetDeviceConfirmOpen(false);
        setOperatorToReset(null);
        if (!res.ok) {
            showToast(await mensajeError(res, 'No se pudo resetear el dispositivo'), 'error');
            return;
        }
        loadData(true);
        showToast('El dispositivo del operador ha sido reseteado.', 'success');
    };

    const normalize = (str: string) => str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    const registerCommand = useCommandStore((state) => state.registerCommand);
    const unregisterCommand = useCommandStore((state) => state.unregisterCommand);
    const latestActions = useRef({ openCreate });
    
    useEffect(() => {
        latestActions.current = { openCreate };
    });

    useEffect(() => {
        registerCommand({
            id: 'operators-new',
            label: 'Nuevo Operador',
            category: 'Contextual',
            keys: ['ctrl', 'n'],
            action: () => latestActions.current.openCreate()
        });
        return () => unregisterCommand('operators-new');
    }, [registerCommand, unregisterCommand]);

    const filteredOperators = operators.filter(op =>
        enPestana(op) && normalize(op.nombreCompleto).includes(normalize(searchTerm))
    );
    const totalActivos = operators.filter(op => op.activo).length;

    return (
        <div className="w-full space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <ModuleHeader
                title="Usuarios y accesos"
                description="Controla el equipo técnico disponible"
                icon={<UsersIcon className="w-5 h-5" />}
                tabs={[
                    { id: 'activos', label: 'Activos', count: totalActivos },
                    { id: 'inactivos', label: 'Inactivos', count: operators.length - totalActivos },
                ]}
                activeTabId={estado}
                onTabChange={(id) => setEstado(id as 'activos' | 'inactivos')}
                actions={[
                    ...(gestionaUsuarios
                        ? [{ id: 'reset', label: 'Resetear dispositivos', icon: <RefreshCcw className="w-4 h-4" />, onClick: handleResetAllClick, variant: 'secondary' as const }]
                        : []),
                    { id: 'nuevo', label: 'Nuevo operador', icon: <UserPlus className="w-4 h-4" />, onClick: openCreate, variant: 'primary' as const },
                ]}
            />

            <div className="bg-card text-card-foreground p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col md:flex-row gap-4">
                <div className="relative flex-1 group">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 dark:text-slate-500 group-focus-within:text-primary transition-colors" />
                    <input
                        type="text"
                        placeholder="Buscar por nombre..."
                        className="w-full h-[42px] bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-4 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary transition-all font-bold text-slate-700 dark:text-slate-200 text-sm"
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                    />
                </div>
                <div className="flex bg-muted text-muted-foreground/50 p-1.5 rounded-2xl shrink-0">
                    <button
                        onClick={() => setViewMode('grid')}
                        className={`btn-icon-inline p-2 rounded-xl transition-all ${viewMode === 'grid' ? 'bg-card shadow-sm text-primary' : 'text-slate-400 dark:text-slate-500 hover:text-slate-600'}`}
                    >
                        <LayoutGrid className="w-5 h-5" />
                    </button>
                    <button
                        onClick={() => setViewMode('list')}
                        className={`btn-icon-inline p-2 rounded-xl transition-all ${viewMode === 'list' ? 'bg-card shadow-sm text-primary' : 'text-slate-400 dark:text-slate-500 hover:text-slate-600'}`}
                    >
                        <List className="w-5 h-5" />
                    </button>
                </div>
            </div>

            {/* Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-0 md:p-4 bg-slate-950/50 animate-in fade-in duration-200">
                    <div className="bg-card text-card-foreground w-full max-w-lg rounded-t-3xl md:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-in slide-in-from-bottom-2 md:zoom-in-95 duration-200 max-h-[90vh] flex flex-col">
                        {/* Header - Fixed */}
                        <div className="p-5 md:p-8 flex justify-between items-center border-b flex-shrink-0">
                            <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100">
                                {editingOperator ? 'Editar Operador' : 'Alta de Operador'}
                            </h3>
                            <button onClick={() => setIsModalOpen(false)} className="btn-icon-inline p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full text-slate-400 dark:text-slate-500 transition-all">
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
                            {/* Scrollable Content */}
                            <div className="flex-1 overflow-y-auto p-5 md:p-8 space-y-6 custom-scrollbar">
                                <div className="space-y-2">
                                    <label className="px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">Nombre Completo</label>
                                    <input
                                        autoFocus
                                        type="text"
                                        className="w-full bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl py-4 px-5 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all font-medium disabled:opacity-50"
                                        value={formData.nombreCompleto}
                                        onChange={e => setFormData({ ...formData, nombreCompleto: e.target.value })}
                                        disabled={!gestionaUsuarios}
                                        required
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <label className="px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">Rol en Sistema</label>
                                        <SearchableSelect
                                            options={[
                                                { id: 'operador', label: 'Operador' },
                                                { id: 'supervisor', label: 'Supervisor' },
                                                { id: 'admin', label: 'Administrador' },
                                                { id: 'vendedor', label: 'Vendedor' },
                                                { id: 'qa', label: 'QA' }
                                            ]}
                                            value={formData.role}
                                            onChange={(val) => setFormData({ ...formData, role: val })}
                                            disabled={!asignaRol}
                                            className="!space-y-0"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">DNI (Firma Electrónica)</label>
                                        <input
                                            type="text"
                                            className="w-full bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl py-4 px-5 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all font-medium disabled:opacity-50"
                                            value={formData.dni}
                                            onChange={e => setFormData({ ...formData, dni: e.target.value })}
                                            placeholder="Ej: 12345678"
                                            disabled={!gestionaUsuarios}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">Cargo / Posición (Firma)</label>
                                        <input
                                            type="text"
                                            className="w-full bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl py-4 px-5 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all font-medium disabled:opacity-50"
                                            value={formData.posicion}
                                            onChange={e => setFormData({ ...formData, posicion: e.target.value })}
                                            placeholder="Ej: Gerente de Calidad"
                                            disabled={!gestionaUsuarios}
                                        />
                                    </div>
                                </div>

                                {categoriasMO.length > 0 && (
                                    <div className="space-y-2">
                                        <label htmlFor="op-categoria-mo" className="px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">Categoría de mano de obra</label>
                                        <select
                                            id="op-categoria-mo"
                                            className="input"
                                            value={formData.manoObraCategoriaId || ''}
                                            onChange={e => setFormData({ ...formData, manoObraCategoriaId: e.target.value })}
                                            disabled={!gestionaUsuarios}
                                        >
                                            <option value="">Sin categoría (valor por defecto)</option>
                                            {categoriasMO.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                                        </select>
                                        <p className="px-1 text-xs text-muted-foreground">Define el valor hora en órdenes y costos. Cada cliente puede tener su propio valor por categoría.</p>
                                    </div>
                                )}

                                <div className="space-y-2">
                                    <label className="px-1 text-[13px] font-medium text-slate-700 dark:text-slate-200">PIN / Contraseña</label>
                                    <input
                                        type="password"
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        maxLength={8}
                                        className="w-full bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-2xl py-4 px-5 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all font-medium tracking-wider"
                                        value={formData.pin}
                                        onChange={e => setFormData({ ...formData, pin: e.target.value.replace(/\D/g, '').slice(0, 8) })}
                                        placeholder={editingOperator ? 'Dejar vacío para no cambiarlo' : 'PIN inicial'}
                                        required={!editingOperator}
                                    />
                                    <p className="field-hint px-1">Si el PIN es 1234, números repetidos o una escalera, la persona va a tener que elegir uno nuevo al ingresar.</p>
                                </div>

                                {editingOperator && gestionaUsuarios && (
                                    <div className="flex items-center justify-between bg-amber-50 dark:bg-amber-900/10 p-4 rounded-2xl border border-amber-100 dark:border-amber-900/30">
                                        <div>
                                            <h4 className="font-bold text-amber-900 dark:text-amber-500 text-sm flex items-center gap-2">
                                                <SmartphoneNfc className="w-4 h-4" />
                                                Dispositivo Autorizado
                                            </h4>
                                            <p className="text-[11px] text-amber-700/70 dark:text-amber-500/70 mt-0.5 max-w-[250px]">
                                                Resetea el teléfono vinculado para que el operador pueda ingresar desde un nuevo dispositivo.
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => handleResetDeviceClick(editingOperator.id)}
                                            className="bg-card text-card-foreground text-amber-600 dark:text-amber-500 px-4 py-2 rounded-xl text-xs font-bold shadow-sm border border-amber-200 dark:border-amber-900/50 hover:bg-amber-50 transition-all"
                                        >
                                            Resetear
                                        </button>
                                    </div>
                                )}

                                <div className="flex items-center justify-between bg-background text-foreground p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                                    <div>
                                        <h4 className="font-bold text-slate-800 dark:text-slate-100 text-sm">Modo Ausente / Vacaciones</h4>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                            Evita recibir alertas diarias de carga de horas.
                                        </p>
                                    </div>
                                    <label className="relative inline-flex items-center cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={formData.enVacaciones}
                                            onChange={e => setFormData({ ...formData, enVacaciones: e.target.checked })}
                                            className="sr-only peer"
                                        />
                                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
                                    </label>
                                </div>

                                {gestionaUsuarios && (
                                    <div className="space-y-3">
                                        <label className="px-1 flex items-center gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-200">
                                            <TagIcon className="w-3 h-3" />
                                            Especialidades (Presiona Enter para nueva)
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="Escribe y presiona Enter..."
                                            className="w-full bg-card text-foreground border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-4 text-sm outline-none focus:ring-1 focus:ring-primary/20"
                                            value={customTag}
                                            onChange={e => setCustomTag(e.target.value)}
                                            onKeyDown={handleAddCustomTag}
                                        />
                                        <div className="flex flex-wrap gap-2 pt-2">
                                            {Array.from(new Set([...systemTags, ...formData.etiquetas])).map(tag => (
                                                <button
                                                    key={tag}
                                                    type="button"
                                                    onClick={() => toggleTag(tag)}
                                                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${formData.etiquetas.includes(tag)
                                                        ? 'bg-primary text-white border-primary shadow-lg'
                                                        : 'bg-card border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-primary/40'
                                                        }`}
                                                >
                                                    {tag}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Footer - Fixed */}
                            <div className="p-5 md:p-8 border-t flex gap-3 flex-shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="flex-1 px-6 py-4 rounded-2xl font-bold text-slate-600 dark:text-slate-300 bg-muted hover:bg-slate-200 transition-all"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="flex-[2] bg-primary text-white px-6 py-4 rounded-2xl font-bold hover:bg-primary-hover transition-all"
                                >
                                    {editingOperator ? 'Guardar Cambios' : 'Registrar Operador'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {!isLoading && (
                <BarraSeleccion
                    total={seleccionables.length}
                    seleccionadas={seleccion.cantidad}
                    onTodas={() => seleccion.poner(seleccionables)}
                    onNinguna={seleccion.limpiar}
                    unidad={['persona', 'personas']}
                >
                    <button type="button" className="btn btn-secondary btn-sm" disabled={aplicandoLote} onClick={() => aplicarLote({ activo: true }, ['activada', 'activadas'])}>
                        <CheckCircle2 aria-hidden="true" /> Activar
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={aplicandoLote} onClick={() => aplicarLote({ activo: false }, ['desactivada', 'desactivadas'])}>
                        <XCircle aria-hidden="true" /> Desactivar
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={aplicandoLote} onClick={() => aplicarLote({ enVacaciones: true }, ['marcada de vacaciones', 'marcadas de vacaciones'])}>
                        De vacaciones
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={aplicandoLote} onClick={() => aplicarLote({ enVacaciones: false }, 'de vuelta de vacaciones')}>
                        Volvieron de vacaciones
                    </button>
                </BarraSeleccion>
            )}

            <div className={viewMode === 'grid' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" : "flex flex-col gap-3"}>
                {isLoading ? (
                    Array(6).fill(0).map((_, i) => (
                        <div key={i} className={`bg-slate-100/50 rounded-3xl animate-pulse ${viewMode === 'grid' ? 'h-40' : 'h-16'}`}></div>
                    ))
                ) : (
                    <>
                        {filteredOperators.map((op: any) => {
                            const tags = op.etiquetas || [];
                            if (viewMode === 'list') {
                                return (
                                    <div key={op.id} className={`bg-card text-card-foreground px-4 md:px-6 py-3 md:py-4 rounded-2xl border shadow-sm flex items-center justify-between hover:border-primary/30 transition-all group ${seleccion.tiene(op.id) ? 'border-brand-300 dark:border-brand-700' : 'border-slate-200 dark:border-slate-700'}`}>
                                        <div className="flex items-center gap-4 min-w-0">
                                            {gestionaUsuarios && (
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 accent-primary shrink-0 disabled:opacity-30"
                                                    aria-label={`Seleccionar a ${op.nombreCompleto}`}
                                                    checked={seleccion.tiene(op.id)}
                                                    disabled={op.id === currentUser?.id}
                                                    onChange={() => seleccion.alternar(op.id)}
                                                />
                                            )}
                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${op.activo ? 'bg-primary/10 text-primary' : 'bg-muted text-slate-400 dark:text-slate-500'}`}>
                                                <UsersIcon className="w-5 h-5" />
                                            </div>
                                            <div className="min-w-0">
                                                <h4 className="font-bold text-slate-800 dark:text-slate-100 truncate"><Link href={`/personas/${op.id}?desde=%2Foperators`} className="hover:underline" title="Abrir la ficha de la persona">{op.nombreCompleto}</Link></h4>
                                                <div className="flex flex-wrap gap-1 mt-1 mb-1">
                                                    <span className={`px-2 py-[2px] rounded-md text-[11px] font-bold uppercase tracking-wider ${
                                                        op.role === 'admin' || op.role === 'qa' ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300' : 
                                                        op.role === 'supervisor' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' :
                                                        op.role === 'vendedor' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 
                                                        'bg-muted text-slate-500 dark:text-slate-400'
                                                    }`}>
                                                        {op.role || 'operador'}
                                                    </span>
                                                </div>
                                                <div className="flex gap-1 overflow-hidden">
                                                    {tags.slice(0, 2).map((t: string) => (
                                                        <span key={t} className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-tight">{t}</span>
                                                    ))}
                                                    {tags.length > 2 && <span className="text-[11px] font-bold text-primary italic">+{tags.length - 2}</span>}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button
                                                onClick={() => openEdit(op)}
                                                className="btn-icon-inline p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-slate-400 dark:text-slate-500 hover:text-primary transition-all"
                                            >
                                                <Edit3 className="w-4 h-4 md:w-5 md:h-5" />
                                            </button>
                                            {puedeAdministrarAccesos && (
                                                <button
                                                    onClick={() => setAccesosDe(op)}
                                                    title="Accesos y permisos especiales"
                                                    aria-label={`Accesos de ${op.nombreCompleto}`}
                                                    className="btn-icon-inline p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-slate-400 dark:text-slate-500 hover:text-primary transition-all"
                                                >
                                                    <KeyRound className="w-4 h-4 md:w-5 md:h-5" />
                                                </button>
                                            )}
                                            {gestionaUsuarios && (
                                                <>
                                                    <button
                                                        onClick={() => toggleStatus(op.id, op.activo)}
                                                        className="btn-icon-inline p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-slate-400 dark:text-slate-500 transition-all"
                                                    >
                                                        {op.activo ? <CheckCircle2 className="w-4 h-4 md:w-5 md:h-5 text-green-500" /> : <XCircle className="w-4 h-4 md:w-5 md:h-5 text-slate-300" />}
                                                    </button>
                                                    <button
                                                        onClick={() => handleDeleteClick(op.id)}
                                                        className="btn-icon-inline p-2 hover:bg-red-50 rounded-xl text-slate-300 hover:text-red-500 transition-all"
                                                    >
                                                        <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            }

                            return (
                                <div key={op.id} className="bg-card text-card-foreground p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm group hover:border-primary/30 hover:shadow-xl transition-all duration-300 overflow-hidden relative">
                                    <div className="flex justify-between items-start mb-4 relative z-10">
                                        <div className="flex items-center gap-3">
                                        {gestionaUsuarios && (
                                            <input
                                                type="checkbox"
                                                className="w-4 h-4 accent-primary shrink-0 disabled:opacity-30"
                                                aria-label={`Seleccionar a ${op.nombreCompleto}`}
                                                checked={seleccion.tiene(op.id)}
                                                disabled={op.id === currentUser?.id}
                                                onChange={() => seleccion.alternar(op.id)}
                                            />
                                        )}
                                        <div className={`p-3 rounded-2xl transition-all duration-300 ${op.activo ? 'bg-background text-foreground group-hover:bg-primary group-hover:text-white' : 'bg-muted text-slate-400 dark:text-slate-500'}`}>
                                            <UsersIcon className="w-6 h-6" />
                                        </div>
                                        </div>
                                        <div className="flex gap-0.5">
                                            <button
                                                onClick={() => openEdit(op)}
                                                className="btn-icon-inline p-2.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-slate-400 dark:text-slate-500 hover:text-primary transition-all"
                                            >
                                                <Edit3 className="w-5 h-5" />
                                            </button>
                                            {puedeAdministrarAccesos && (
                                                <button
                                                    onClick={() => setAccesosDe(op)}
                                                    title="Accesos y permisos especiales"
                                                    aria-label={`Accesos de ${op.nombreCompleto}`}
                                                    className="btn-icon-inline p-2.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-slate-400 dark:text-slate-500 hover:text-primary transition-all"
                                                >
                                                    <KeyRound className="w-5 h-5" />
                                                </button>
                                            )}
                                            {gestionaUsuarios && (
                                                <>
                                                    <button
                                                        onClick={() => toggleStatus(op.id, op.activo)}
                                                        className="btn-icon-inline p-2.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-slate-400 dark:text-slate-500 transition-all"
                                                    >
                                                        {op.activo ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <XCircle className="w-5 h-5 text-slate-300" />}
                                                    </button>
                                                    <button
                                                        onClick={() => handleDeleteClick(op.id)}
                                                        className="btn-icon-inline p-2.5 hover:bg-red-50 rounded-xl text-slate-300 hover:text-red-500 transition-all"
                                                    >
                                                        <Trash2 className="w-5 h-5" />
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    <div className="relative z-10">
                                        <div className="flex flex-wrap gap-1 mt-1 mb-2">
                                            <span className={`px-2 py-[2px] rounded-md text-[11px] font-bold uppercase tracking-wider ${
                                                op.role === 'admin' || op.role === 'qa' ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300' : 
                                                op.role === 'supervisor' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' :
                                                op.role === 'vendedor' ? 'bg-emerald-100 text-emerald-700' : 'bg-muted text-slate-500 dark:text-slate-400'
                                            }`}>
                                                {op.role || 'operador'}
                                            </span>
                                        </div>
                                        <h4 className="font-bold text-lg text-slate-800 dark:text-slate-100 line-clamp-1 group-hover:text-primary transition-colors"><Link href={`/personas/${op.id}?desde=%2Foperators`} className="hover:underline" title="Abrir la ficha de la persona">{op.nombreCompleto}</Link></h4>
                                        <div className="flex flex-wrap gap-1.5 mt-3 min-h-[32px]">
                                            {tags.map((t: string) => (
                                                <span key={t} className="bg-background text-foreground text-slate-500 dark:text-slate-400 text-[11px] font-bold uppercase tracking-wider px-2 py-1 rounded-lg border border-slate-100 dark:border-slate-800 group-hover:border-primary/10 transition-colors">
                                                    {t}
                                                </span>
                                            ))}
                                            {tags.length === 0 && <span className="text-xs text-slate-300 italic font-medium">Sin etiquetas</span>}
                                        </div>
                                    </div>
                                    <div className="mt-4 pt-4 border-t border-slate-50">
                                        <span className={`text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full ${op.activo ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                            {op.activo ? 'Activo' : 'Baja'}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </>
                )}
            </div>

            {!isLoading && filteredOperators.length === 0 && (
                <div className="py-24 flex flex-col items-center justify-center bg-card border border-slate-200 dark:border-slate-700 rounded-[40px] text-slate-400 dark:text-slate-500">
                    <ShieldAlert className="w-16 h-16 mb-4 opacity-10 text-slate-900 dark:text-slate-50" />
                    <p className="font-bold text-slate-700 dark:text-slate-200 text-lg">{searchTerm ? 'Nadie coincide con la búsqueda' : estado === 'activos' ? 'No hay personas activas' : 'No hay personas inactivas'}</p>
                </div>
            )}

            <AccesosDialog
                operator={accesosDe}
                currentUserId={currentUser?.id}
                onClose={() => setAccesosDe(null)}
            />

            <ConfirmDialog
                isOpen={isConfirmOpen}
                title="Eliminar Operador"
                message="Si tiene horas, fichadas u órdenes registradas, queda desactivado para conservar ese historial. Si no tiene nada, se elimina y no se puede deshacer."
                onConfirm={confirmDelete}
                onCancel={() => setIsConfirmOpen(false)}
            />

            <ConfirmDialog
                isOpen={isResetAllConfirmOpen}
                title="Resetear Todos los Dispositivos"
                message="¿Estás seguro de que deseas resetear los dispositivos autorizados de TODOS los operadores? Tendrán que volver a validar su sesión al intentar fichar."
                onConfirm={confirmResetAllDevices}
                onCancel={() => setIsResetAllConfirmOpen(false)}
                confirmLabel="Resetear"
                variant="warning"
            />

            <ConfirmDialog
                isOpen={isResetDeviceConfirmOpen}
                title="Resetear Dispositivo"
                message="¿Estás seguro de que deseas resetear el dispositivo autorizado de este operador? Podrá validar uno nuevo la próxima vez que intente fichar."
                onConfirm={confirmResetDevice}
                onCancel={() => setIsResetDeviceConfirmOpen(false)}
                confirmLabel="Resetear"
                variant="warning"
            />
        </div>
    );
}
