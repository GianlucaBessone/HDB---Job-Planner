'use client';

import { useState, useEffect, useRef } from 'react';
import { useViewState } from '@/lib/hooks/useViewState';
import { useCommandStore } from '@/lib/store/useCommandStore';
import { 
    Play, 
    Square, 
    MapPin, 
    QrCode, 
    Smartphone, 
    RefreshCcw,
    AlertTriangle,
    CheckCircle2,
    Clock,
    User,
    ChevronRight,
    Search,
    X,
    Camera
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import SearchableSelect from '@/components/SearchableSelect';
import { filterOperatorProjects } from '@/lib/projectSelectHelper';
import { safeApiRequest } from '@/lib/offline';
import { formatTime, formatDate } from '@/lib/formatDate';
import { showToast } from '@/components/Toast';
import ConfirmDialog from '@/components/ConfirmDialog';
import { v4 as uuidv4 } from 'uuid';
import HelpContextual from '@/components/HelpContextual';

interface Project {
    id: string;
    nombre: string;
    geofenceLat: number | null;
    geofenceLng: number | null;
    geofenceRadius: number | null;
    qrToken: string | null;
}

// Destino posible según el GPS. id '' = Base / Empresa.
interface DestinoCandidato {
    id: string;
    nombre: string;
    distancia: number;
    asignado: boolean;
}

interface Ubicacion {
    lat: number;
    lng: number;
    precision: number; // radio de incertidumbre en metros (coords.accuracy)
}

// Por encima de este margen la lectura no alcanza para distinguir geovallas vecinas
// (p. ej. la base y una obra lindera): se avisa antes de fichar.
const PRECISION_MAXIMA_M = 50;

export default function PunchInPage() {
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [projects, setProjects] = useState<Project[]>([]);
    const [activeEntries, setActiveEntries] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [selectedProjectId, setSelectedProjectId] = useState<string>('');
    const [candidatos, setCandidatos] = useState<DestinoCandidato[]>([]);
    const [proyectosAsignadosHoy, setProyectosAsignadosHoy] = useState<string[]>([]);
    const [location, setLocation] = useState<Ubicacion | null>(null);
    const [locationError, setLocationError] = useState<string | null>(null);
    const [isRefreshingLocation, setIsRefreshingLocation] = useState(false);
    const watchIdRef = useRef<number | null>(null);
    // Destino que el operador eligió a mano entre geovallas superpuestas: una lectura GPS nueva no lo pisa.
    const eleccionManualRef = useRef<string | null>(null);
    const ultimaUbicacionRef = useRef<Ubicacion | null>(null);
    // El operador ya aceptó fichar con la lectura imprecisa (no saltea las demás confirmaciones).
    const precisionAceptadaRef = useRef(false);
    const [deviceId, setDeviceId] = useState<string>('');
    const [filters, setFilters] = useViewState('fichado-filters', {
        validationMode: 'gps' as 'gps' | 'qr'
    });
    const { validationMode } = filters;
    const setValidationMode = (val: 'gps' | 'qr') => setFilters({ validationMode: val });

    const registerCommand = useCommandStore((state) => state.registerCommand);
    const unregisterCommand = useCommandStore((state) => state.unregisterCommand);
    const latestActions = useRef({ refreshLocation: () => {} });

    // QR State
    const [isScanning, setIsScanning] = useState(false);
    const [scannedToken, setScannedToken] = useState<string>('');
    const [systemSetting, setSystemSetting] = useState<any>(null);

    // Custom modal states
    const [geoConfirmOpen, setGeoConfirmOpen] = useState(false);
    const [precisionConfirmOpen, setPrecisionConfirmOpen] = useState(false);
    const [unassignedConfirmOpen, setUnassignedConfirmOpen] = useState(false);
    const [pendingPunchAction, setPendingPunchAction] = useState<{ action: 'IN' | 'OUT', entryId?: string, projId?: string } | null>(null);
    const [forceConfirmed, setForceConfirmed] = useState(false);

    useEffect(() => {
        if (typeof window !== 'undefined' && window.location.search.includes('trigger_error=true')) {
            const url = new URL(window.location.href);
            url.searchParams.delete('trigger_error');
            window.history.replaceState({}, '', url.pathname + url.search);
            throw new Error('Loading chunk 456 failed (ChunkLoadError)');
        }

        const user = localStorage.getItem('currentUser');
        if (user) {
            const parsed = JSON.parse(user);
            setCurrentUser(parsed);
            loadData(parsed.id);
        }

        // Initialize Device ID
        let dId = localStorage.getItem('hdb_device_id');
        if (!dId) {
            dId = uuidv4();
            localStorage.setItem('hdb_device_id', dId);
        }
        setDeviceId(dId);

        // Get initial location
        refreshLocation();
        return () => detenerSeguimiento();
    }, []);

    useEffect(() => {
        latestActions.current = { refreshLocation };
    });

    useEffect(() => {
        registerCommand({
            id: 'fichado-refresh-location',
            label: 'Actualizar GPS',
            category: 'Contextual',
            keys: ['ctrl', 'r'],
            action: () => latestActions.current.refreshLocation()
        });
        return () => unregisterCommand('fichado-refresh-location');
    }, [registerCommand, unregisterCommand]);

    const loadData = async (userId: string) => {
        setIsLoading(true);
        try {
            const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
            const [projectsRes, entriesRes, systemRes, planningRes] = await Promise.all([
                safeApiRequest('/api/projects').then(res => res.json()),
                safeApiRequest(`/api/fichadas?operatorId=${userId}&openOnly=true`).then(res => res.json()),
                safeApiRequest('/api/config/system').then(res => res.json()),
                // La planificación solo desempata destinos superpuestos: si falla, se sigue sin ella.
                safeApiRequest(`/api/planning?fecha=${hoy}`).then(res => res.json()).catch(() => null)
            ]);

            setProjects(Array.isArray(projectsRes) ? filterOperatorProjects(projectsRes) : []);
            setActiveEntries(Array.isArray(entriesRes) ? entriesRes.filter((e: any) => !e.horaEgreso) : []);
            setSystemSetting(systemRes && !systemRes.error ? systemRes : null);

            const blocks: any[] = Array.isArray(planningRes?.blocks) ? planningRes.blocks : [];
            const asignados = blocks
                .filter(b => {
                    let ids: unknown = b?.operatorIds;
                    if (typeof ids === 'string') { try { ids = JSON.parse(ids); } catch { ids = []; } }
                    return b?.projectId && Array.isArray(ids) && ids.includes(userId);
                })
                .map(b => b.projectId as string);
            setProyectosAsignadosHoy(Array.from(new Set(asignados)));
        } catch (err) {
            console.error(err);
        } finally {
            setIsLoading(false);
        }
    };

    const detenerSeguimiento = () => {
        if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
            navigator.geolocation.clearWatch(watchIdRef.current);
        }
        watchIdRef.current = null;
    };

    // La primera lectura suele venir de wifi/antenas, con cientos de metros de error, y recién
    // después llega el GPS. Por eso se sigue la posición mientras la pantalla está abierta y se
    // usa la última lectura: el destino detectado se corrige solo a medida que mejora la señal.
    const refreshLocation = () => {
        if (!navigator.geolocation) {
            setLocationError("Geolocalización no soportada por este navegador");
            return;
        }

        detenerSeguimiento();
        setIsRefreshingLocation(true);
        setLocationError(null);
        setLocation(null);
        ultimaUbicacionRef.current = null;

        watchIdRef.current = navigator.geolocation.watchPosition(
            (pos) => {
                const nueva = { lat: pos.coords.latitude, lng: pos.coords.longitude, precision: pos.coords.accuracy };
                ultimaUbicacionRef.current = nueva;
                setLocation(nueva);
                setLocationError(null);
                setIsRefreshingLocation(false);
            },
            (err) => {
                console.error(err);
                setIsRefreshingLocation(false);
                if (err.code === err.PERMISSION_DENIED) {
                    ultimaUbicacionRef.current = null;
                    setLocation(null);
                    setLocationError("Sin permiso de ubicación. Habilitá el GPS para esta app.");
                    return;
                }
                // Un timeout con una lectura ya obtenida no invalida esa lectura.
                if (!ultimaUbicacionRef.current) {
                    setLocationError("Error al obtener ubicación. Asegúrate de dar permisos de GPS.");
                }
            },
            { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
        );
    };

    const precisionBaja = !!location && location.precision > PRECISION_MAXIMA_M;


    const getDistance = (lat1: number, lng1: number, lat2: number, lng2: number) => {
        const R = 6371000;
        const dLat = (lat1 - lat2) * Math.PI / 180;
        const dLon = (lng1 - lng2) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat2 * Math.PI / 180) * Math.cos(lat1 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    };

    // Destino según GPS. Si la ubicación cae en varias geovallas (base y/o proyectos superpuestos):
    // 1) proyecto asignado hoy en la planificación, 2) base, 3) proyecto con centro más cercano.
    // Con más de un candidato, el operador puede cambiar el destino propuesto.
    useEffect(() => {
        if (!location || validationMode === 'qr') {
            setCandidatos([]);
            return;
        }

        const encontrados: DestinoCandidato[] = [];

        if (systemSetting?.companyGeofenceLat && systemSetting?.companyGeofenceLng && systemSetting?.companyGeofenceRadius) {
            const dist = getDistance(location.lat, location.lng, systemSetting.companyGeofenceLat, systemSetting.companyGeofenceLng);
            if (dist <= systemSetting.companyGeofenceRadius) {
                encontrados.push({ id: '', nombre: 'Base / Empresa', distancia: dist, asignado: false });
            }
        }

        for (const p of projects) {
            if (p.geofenceLat && p.geofenceLng && p.geofenceRadius) {
                const dist = getDistance(location.lat, location.lng, p.geofenceLat, p.geofenceLng);
                if (dist <= p.geofenceRadius) {
                    encontrados.push({ id: p.id, nombre: p.nombre, distancia: dist, asignado: proyectosAsignadosHoy.includes(p.id) });
                }
            }
        }

        const prioridad = (c: DestinoCandidato) => (c.asignado ? 0 : c.id === '' ? 1 : 2);
        encontrados.sort((a, b) => prioridad(a) - prioridad(b) || a.distancia - b.distancia);

        setCandidatos(encontrados);
        const manual = eleccionManualRef.current;
        if (manual !== null && encontrados.some(c => c.id === manual)) {
            setSelectedProjectId(manual);
        } else {
            eleccionManualRef.current = null;
            setSelectedProjectId(encontrados[0]?.id ?? ''); // Fuera de toda geovalla = Base
        }
    }, [location, projects, systemSetting, validationMode, proyectosAsignadosHoy]);

    // Pre-validation: check geofence client-side before sending to backend
    const checkGeofenceClientSide = (): boolean => {
        if (!location || validationMode === 'qr') return true; // QR mode doesn't need geofence check

        const targetProject = projects.find(p => p.id === selectedProjectId);
        let checkLat: number | null = null, checkLng: number | null = null, checkRadius: number | null = null;

        if (selectedProjectId && targetProject) {
            checkLat = targetProject.geofenceLat;
            checkLng = targetProject.geofenceLng;
            checkRadius = targetProject.geofenceRadius;
        } else if (systemSetting) {
            checkLat = systemSetting.companyGeofenceLat;
            checkLng = systemSetting.companyGeofenceLng;
            checkRadius = systemSetting.companyGeofenceRadius;
        }

        if (checkLat && checkLng && checkRadius) {
            const distance = getDistance(location.lat, location.lng, checkLat, checkLng);
            return distance <= checkRadius;
        }

        return true; // No geofence configured
    };

    const handlePunch = async (action: 'IN' | 'OUT', entryId?: string, projId?: string, isForced: boolean = false) => {
        // Enforce validations based on mode (Only for Clock IN)
        if (action === 'IN') {
            if (validationMode === 'gps' && !location) {
                showToast("Ubicación necesaria para fichar por GPS. Por favor refresca el GPS.", "info");
                refreshLocation();
                return;
            }

            // Lectura imprecisa: el destino detectado puede ser una geovalla vecina.
            if (!isForced && !precisionAceptadaRef.current && validationMode === 'gps' && precisionBaja) {
                setPendingPunchAction({ action, entryId, projId });
                setPrecisionConfirmOpen(true);
                return;
            }

            if (validationMode === 'qr' && !scannedToken) {
                showToast("Debes escanear el código QR para validar tu ingreso.", "info");
                setIsScanning(true);
                return;
            }

            // Client-side geofence check — show modal instead of blocking
            if (!isForced && !checkGeofenceClientSide()) {
                setPendingPunchAction({ action, entryId, projId });
                setGeoConfirmOpen(true);
                return;
            }
        }

        setIsLoading(true);
        try {
            // Al cerrar se usa el destino de la jornada abierta (null = Base), nunca el autodetectado por GPS.
            // Al iniciar, el destino sale de la geovalla (fuera de toda geovalla = Base).
            const targetProjId = action === 'OUT' ? (projId ?? null) : (projId || selectedProjectId);
            const body = {
                operatorId: currentUser.id,
                action,
                entryId: action === 'OUT' ? entryId : undefined,
                projectId: targetProjId || null,
                deviceId,
                latitude: location?.lat ?? null,
                longitude: location?.lng ?? null,
                qrToken: (validationMode === 'qr' ? scannedToken : null) || null,
                timestamp: new Date().toISOString(),
                validationMethod: validationMode,
                forceConfirmed: isForced
            };

            const res = await safeApiRequest('/api/time-entries/punch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });

            if (!res.ok) {
                const err = await res.json();
                if (res.status === 403 && err.code === 'COMPLIANCE_BLOCKED') {
                    showToast(err.message || 'Bloqueo de Compliance QMS', "error");
                    if (err.reasons && err.reasons.length > 0) {
                        setTimeout(() => {
                            showToast("Requisitos de Calidad (QMS) pendientes:\n\n- " + err.reasons.join('\n- ') + "\n\nPor favor, dirígete a la pestaña 'Calidad' para completarlos.", 'error');
                        }, 500);
                    }
                    return;
                }
                if (res.status === 403 && err.code === 'CONFIRM_REQUIRED') {
                    setPendingPunchAction({ action, entryId, projId });
                    setUnassignedConfirmOpen(true);
                    setForceConfirmed(false);
                    return;
                }
                // La jornada ya no figura abierta en el servidor (p. ej. se cerró desde otro equipo).
                if (res.status === 404 && action === 'OUT') {
                    showToast("Esa jornada ya no figura abierta. Actualizamos la lista: si falta tu jornada, avisale a tu supervisor.", "info");
                    await loadData(currentUser.id);
                    return;
                }
                throw new Error(err.message || err.error || "Error al registrar");
            }

            const result = await res.json();

            showToast(
                action === 'IN' 
                    ? (result._outOfGeofence ? "Entrada registrada (fuera de geovalla — supervisor notificado)" : "Entrada registrada correctamente") 
                    : "Salida registrada correctamente", 
                result._outOfGeofence ? "info" : "success"
            );
            setScannedToken('');
            setSelectedProjectId('');
            eleccionManualRef.current = null;
            precisionAceptadaRef.current = false;
            setForceConfirmed(false);
            await loadData(currentUser.id);
        } catch (err: any) {
            showToast(err.message, "error");
        } finally {
            setIsLoading(false);
        }
    };

    const handleOnScanSuccess = async (decodedText: string) => {
        setIsScanning(false);
        setIsLoading(true);

        try {
            const res = await safeApiRequest(`/api/config/qr-lookup?token=${encodeURIComponent(decodedText)}`).then(r => r.json());
            
            if (res.type === 'UNKNOWN') {
                showToast("Mensaje: Código QR desconocido o no asignado a ningún proyecto.", "error");
                setScannedToken('');
                return;
            }

            if (res.status === 'EXPIRED') {
                showToast(`⚠️ Este Código QR ha caducado (reemplazado). Por favor usa el nuevo para ${res.name}.`, "error");
                // Do NOT return here, we still allow them to punch, but we warned them.
            }

            // SUCCESSFUL ACTIVE TOKEN
            setScannedToken(decodedText);
            setValidationMode('qr');
            
            if (res.type === 'BASE') {
                setSelectedProjectId('');
                if (res.status !== 'EXPIRED') showToast("Base Central Detectada: Validación por QR Activada", "success");
            } else if (res.type === 'PROJECT') {
                setSelectedProjectId(res.projectId || '');
                if (res.status !== 'EXPIRED') showToast(`Proyecto Detectado: ${res.name} (Validación QR)`, "success");
            }

        } catch (error) {
            console.error(error);
            showToast("Error al validar el código QR. Inténtalo de nuevo.", "error");
        } finally {
            setIsLoading(false);
        }
    };

    const selectedProject = projects.find(p => p.id === selectedProjectId);
    const needsQR = selectedProjectId ? selectedProject?.qrToken : systemSetting?.companyQrToken;

    const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

    return (
        <div className="max-w-md mx-auto space-y-6 pb-20 animate-in fade-in slide-in-from-bottom-2 duration-200">
            {/* Header Status */}
            <div className="bg-card text-card-foreground rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
                        <User className="w-6 h-6" />
                    </div>
                    <div>
                        <h2 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                            {currentUser?.nombreCompleto || 'Cargando...'}
                            <HelpContextual slug="fichado-gps-qr" />
                        </h2>
                        <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {formatTime(new Date())} — {formatDate(new Date())}
                        </p>
                    </div>
                </div>
            </div>

            {/* Location Status */}
            <div className={`rounded-3xl p-4 border flex items-center justify-between transition-colors ${location ? 'bg-emerald-50 border-emerald-100' : 'bg-amber-50 border-amber-100'}`}>
                <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${location ? 'bg-emerald-500 text-white' : 'bg-amber-500 text-white'}`}>
                        <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                        <p className={`text-[11px] font-semibold uppercase tracking-wider ${location ? 'text-emerald-600' : 'text-amber-600'}`}>
                            {location ? 'Ubicación Obtenida' : 'Buscando GPS...'}
                        </p>
                        <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                            {location ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)} · ±${Math.round(location.precision)} m` : locationError || 'Obteniendo coordenadas...'}
                        </p>
                        {precisionBaja && (
                            <p className="text-[11px] font-semibold text-amber-600">Precisión baja: esperá unos segundos a que mejore la señal.</p>
                        )}
                    </div>
                </div>
                <button 
                    onClick={refreshLocation} 
                    disabled={isRefreshingLocation}
                    className="p-2 hover:bg-white/50 rounded-xl transition-all"
                >
                    <RefreshCcw className={`w-5 h-5 text-slate-400 dark:text-slate-500 ${isRefreshingLocation ? 'animate-spin' : ''}`} />
                </button>
            </div>

            {/* Device Info */}
            <div className="px-4 py-2 bg-muted text-muted-foreground/50 rounded-2xl flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Smartphone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                    <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">ID de Dispositivo:</span>
                </div>
                <code className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{deviceId.slice(0, 8)}...</code>
            </div>

            {/* Active Entries (Clock OUT) */}
            {activeEntries.length > 0 && (
                <div className="space-y-4">
                    <h3 className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider px-2">Jornadas Activas</h3>
                    {activeEntries.map(entry => (
                        <div key={entry.id} className="bg-card text-card-foreground rounded-3xl p-6 shadow-lg border-2 border-primary ring-4 ring-primary/5">
                            <div className="flex justify-between items-start mb-6">
                                <div>
                                    <h4 className="font-bold text-slate-800 dark:text-slate-100 text-lg leading-tight">{entry.project?.nombre || 'Base / Empresa'}</h4>
                                    <div className="flex items-center gap-2 mt-1">
                                        <span className="px-2 py-0.5 bg-primary text-white text-[11px] font-semibold rounded-md uppercase tracking-wider">Activa</span>
                                        <p className="text-xs font-bold text-slate-400 dark:text-slate-500">Desde: {entry.fecha !== todayStr ? `${formatDate(entry.fecha)} ` : ''}{entry.horaIngreso}hs</p>
                                    </div>
                                </div>
                                <div className="p-3 bg-primary/10 rounded-2xl text-primary">
                                    <Clock className="w-6 h-6 animate-pulse" />
                                </div>
                            </div>
                            
                            <button 
                                onClick={() => handlePunch('OUT', entry.id, entry.projectId)}
                                disabled={isLoading}
                                className="w-full bg-rose-500 text-white py-4 rounded-2xl font-semibold text-xs hover:bg-rose-600 transition-all flex items-center justify-center gap-2"
                            >
                                <Square className="w-4 h-4 fill-current" />
                                Finalizar Jornada
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {/* Clock IN Form */}
            <div className="bg-card text-card-foreground rounded-3xl p-8 shadow-xl border border-slate-100 dark:border-slate-800 space-y-6">
                <div className="space-y-1">
                    <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 tracking-tight">Iniciar Nueva Jornada</h3>
                    <p className="text-xs font-medium text-slate-400 dark:text-slate-500">Selecciona el destino y método de validación.</p>
                </div>

                {/* Validation Mode Toggle */}
                <div className="grid grid-cols-2 bg-muted text-muted-foreground/50 p-1.5 rounded-2xl gap-1">
                    <button 
                        onClick={() => setValidationMode('gps')}
                        className={`py-2.5 rounded-2xl text-[11px] font-semibold uppercase tracking-wider transition-all flex items-center justify-center gap-2 ${validationMode === 'gps' ? 'bg-card text-primary shadow-sm' : 'text-slate-400 dark:text-slate-500'}`}
                    >
                        <MapPin className="w-3.5 h-3.5" /> GPS
                    </button>
                    <button 
                        onClick={() => setValidationMode('qr')}
                        className={`py-2.5 rounded-2xl text-[11px] font-semibold uppercase tracking-wider transition-all flex items-center justify-center gap-2 ${validationMode === 'qr' ? 'bg-card text-primary shadow-sm' : 'text-slate-400 dark:text-slate-500'}`}
                    >
                        <QrCode className="w-3.5 h-3.5" /> Código QR
                    </button>
                </div>

                <div className="space-y-4">
                    {/* Auto-detected Destination View */}
                    <div className="bg-background text-foreground p-4 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${selectedProjectId ? 'bg-indigo-500 text-white' : (validationMode === 'gps' && !location ? 'bg-slate-200 dark:bg-slate-700 text-slate-400' : 'bg-slate-800 text-white')}`}>
                                {validationMode === 'qr' && !scannedToken ? <AlertTriangle className="w-5 h-5" /> : <MapPin className="w-5 h-5" />}
                            </div>
                            <div>
                                <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                                    Destino Detectado ({validationMode === 'gps' ? 'GPS' : 'QR'})
                                </p>
                                <h4 className="font-bold text-slate-800 dark:text-slate-100 text-sm">
                                    {validationMode === 'qr' && !scannedToken ? 'Esperando escaneo...' 
                                     : (selectedProjectId ? (selectedProject ? selectedProject.nombre : 'Proyecto Desconocido') 
                                        : (validationMode === 'qr' && scannedToken ? 'Base / Empresa' : 
                                            (location ? (checkGeofenceClientSide() ? 'Base / Empresa' : 'Fuera de Zonas (Marca en Base)') : 'Buscando GPS...')))}
                                </h4>
                            </div>
                        </div>
                    </div>

                    {/* Geovallas superpuestas: el operador confirma o cambia el destino */}
                    {validationMode === 'gps' && candidatos.length > 1 && (
                        <div className="space-y-2">
                            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider px-1">
                                Estás dentro de {candidatos.length} zonas. Elegí el destino:
                            </p>
                            <div role="radiogroup" aria-label="Destino de la jornada" className="space-y-2">
                                {candidatos.map(c => {
                                    const activo = c.id === selectedProjectId;
                                    return (
                                        <button
                                            key={c.id || 'base'}
                                            type="button"
                                            role="radio"
                                            aria-checked={activo}
                                            onClick={() => { eleccionManualRef.current = c.id; setSelectedProjectId(c.id); }}
                                            className={`w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${activo ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-muted'}`}
                                        >
                                            <span className="text-sm font-semibold text-foreground truncate">{c.nombre}</span>
                                            <span className="flex items-center gap-2 shrink-0">
                                                {c.asignado && (
                                                    <span className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Asignado hoy</span>
                                                )}
                                                <span className="text-[11px] font-medium text-muted-foreground">{Math.round(c.distancia)} m</span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Validation UI based on mode */}
                    {validationMode === 'qr' ? (
                        <div className="bg-indigo-50 border-2 border-indigo-200 border-dashed rounded-3xl p-6 text-center space-y-3">
                            <div className="mx-auto w-12 h-12 bg-card text-card-foreground rounded-2xl flex items-center justify-center text-indigo-500 shadow-sm">
                                <QrCode className="w-6 h-6" />
                            </div>
                            <div>
                                <h4 className="font-bold text-indigo-900 text-sm">Escanea el Código QR</h4>
                                <p className="text-[11px] font-medium text-indigo-700/70">Apunta al código impreso en el sitio {selectedProjectId ? 'de la obra' : 'de la base'}.</p>
                            </div>
                            <div className="flex gap-2">
                                <div className="flex-1 bg-card border border-indigo-200 rounded-xl py-2 px-4 text-center font-mono text-xs text-slate-500 dark:text-slate-400 overflow-hidden truncate">
                                    {scannedToken || 'Esperando escaneo...'}
                                </div>
                                <button 
                                    type="button"
                                    onClick={() => setIsScanning(true)}
                                    className="px-4 bg-indigo-500 text-white rounded-xl transition-all flex items-center justify-center"
                                >
                                    <Camera className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="bg-background text-foreground border border-slate-200 dark:border-slate-700 rounded-3xl p-6 text-center space-y-2">
                            <div className={`mx-auto w-10 h-10 rounded-2xl flex items-center justify-center shadow-sm ${location ? 'bg-emerald-500 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-400 dark:text-slate-500'}`}>
                                <MapPin className="w-5 h-5" />
                            </div>
                            <div>
                                <h4 className="font-bold text-slate-800 dark:text-slate-100 text-sm">{location ? 'Ubicación Lista' : 'Esperando GPS'}</h4>
                                <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">Requerido para validar zona de trabajo.</p>
                            </div>
                        </div>
                    )}

                    {/* Submit IN */}
                    <button 
                        id="btn-fichar-entrada"
                        onClick={() => handlePunch('IN')}
                        disabled={isLoading}
                        className="w-full bg-emerald-500 disabled:opacity-50 text-white py-5 rounded-3xl font-semibold text-sm flex items-center justify-center gap-3 hover:bg-emerald-600 transition-all mt-4"
                    >
                        <Play className="w-5 h-5 fill-current" />
                        Ingresar a {selectedProject ? 'Obra' : 'Base'}
                    </button>
                    
                    {!location && validationMode === 'gps' && (
                        <p className="text-[11px] text-center font-bold text-amber-600 animate-pulse">
                            Espera a obtener ubicación para fichar con precisión.
                        </p>
                    )}
                </div>
            </div>

            {/* Validation Tips */}
            <div className="bg-background text-foreground rounded-3xl p-6 border border-slate-200 dark:border-slate-700">
                <h4 className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-3 flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Tips de Validación
                </h4>
                <div className="grid grid-cols-2 gap-3">
                    <div className="bg-card text-card-foreground p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
                        <MapPin className="w-4 h-4 text-primary mb-1" />
                        <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-tight">Asegúrate de estar dentro del radio permitido.</p>
                    </div>
                    <div className="bg-card text-card-foreground p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
                        <Smartphone className="w-4 h-4 text-primary mb-1" />
                        <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-tight">Usa siempre tu dispositivo principal.</p>
                    </div>
                </div>
            </div>

            {isScanning && (
                <QRScannerModal 
                    onScan={handleOnScanSuccess} 
                    onClose={() => setIsScanning(false)} 
                />
            )}

            {/* Modal: Fuera de Geovalla */}
            <ConfirmDialog
                isOpen={geoConfirmOpen}
                title="Fuera de la Geovalla"
                message="Tu ubicación actual está fuera del radio permitido para este sitio. ¿Deseas fichar igualmente? Se notificará al supervisor para aprobación."
                confirmLabel="Fichar Igualmente"
                variant="warning"
                onConfirm={() => {
                    setGeoConfirmOpen(false);
                    setForceConfirmed(true);
                    if (pendingPunchAction) {
                        setTimeout(() => {
                            handlePunch(pendingPunchAction.action, pendingPunchAction.entryId, pendingPunchAction.projId, true);
                        }, 100);
                    }
                }}
                onCancel={() => {
                    setGeoConfirmOpen(false);
                    setPendingPunchAction(null);
                    setForceConfirmed(false);
                    precisionAceptadaRef.current = false;
                }}
            />

            {/* Modal: Ubicación imprecisa */}
            <ConfirmDialog
                isOpen={precisionConfirmOpen}
                title="Ubicación imprecisa"
                message={`El GPS todavía tiene un margen de ±${Math.round(location?.precision ?? 0)} m y el destino detectado puede no ser el correcto. Esperá unos segundos a que mejore la señal o fichá igualmente.`}
                confirmLabel="Fichar Igualmente"
                variant="warning"
                onConfirm={() => {
                    setPrecisionConfirmOpen(false);
                    precisionAceptadaRef.current = true;
                    if (pendingPunchAction) {
                        setTimeout(() => {
                            handlePunch(pendingPunchAction.action, pendingPunchAction.entryId, pendingPunchAction.projId);
                        }, 100);
                    }
                }}
                onCancel={() => {
                    setPrecisionConfirmOpen(false);
                    setPendingPunchAction(null);
                    precisionAceptadaRef.current = false;
                }}
            />

            {/* Modal: Proyecto no asignado */}
            <ConfirmDialog
                isOpen={unassignedConfirmOpen}
                title="Proyecto No Asignado"
                message="Según la planificación de hoy, no estás asignado a este proyecto. ¿Confirmas que deseas fichar aquí? Se notificará al supervisor."
                confirmLabel="Confirmar Fichada"
                variant="warning"
                onConfirm={() => {
                    setUnassignedConfirmOpen(false);
                    setForceConfirmed(true);
                    if (pendingPunchAction) {
                        setTimeout(() => {
                            handlePunch(pendingPunchAction.action, pendingPunchAction.entryId, pendingPunchAction.projId, true);
                        }, 100);
                    }
                }}
                onCancel={() => {
                    setUnassignedConfirmOpen(false);
                    setPendingPunchAction(null);
                    setForceConfirmed(false);
                    precisionAceptadaRef.current = false;
                }}
            />
        </div>
    );
}

function QRScannerModal({ onScan, onClose }: { onScan: (token: string) => void, onClose: () => void }) {
    useEffect(() => {
        const html5QrCode = new Html5Qrcode("reader");
        const config = { fps: 10, qrbox: { width: 250, height: 250 } };

        html5QrCode.start(
            { facingMode: "environment" }, 
            config, 
            (decodedText) => {
                onScan(decodedText);
                html5QrCode.stop();
            },
            () => {}
        ).catch(err => {
            console.error(err);
            showToast("Error al iniciar cámara. Verifica los permisos.", "error");
            onClose();
        });

        return () => {
            if (html5QrCode.isScanning) {
                html5QrCode.stop().catch(console.error);
            }
        };
    }, []);

    return (
        <div className="fixed inset-0 z-[200] bg-slate-950/50 flex flex-col items-center justify-center p-6 animate-in fade-in duration-200">
            <div className="w-full max-w-sm bg-card text-card-foreground rounded-3xl overflow-hidden shadow-2xl space-y-4">
                <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        <Camera className="w-5 h-5 text-primary" /> Escaneando QR
                    </h3>
                    <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full text-slate-400 dark:text-slate-500">
                        <X className="w-6 h-6" />
                    </button>
                </div>
                
                <div className="relative aspect-square bg-slate-900">
                    <div id="reader" className="w-full h-full"></div>
                    {/* Floating guide */}
                    <div className="absolute inset-0 border-[40px] border-slate-900/40 pointer-events-none flex items-center justify-center">
                        <div className="w-full h-full border-2 border-primary/50 rounded-2xl shadow-[0_0_0_999px_rgba(15,23,42,0.6)]"></div>
                    </div>
                </div>

                <div className="p-6 text-center">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Apunta la cámara al código QR impreso</p>
                </div>
            </div>
            
            <button 
                onClick={onClose}
                className="mt-8 px-8 py-3 bg-white/10 hover:bg-white/20 text-white rounded-full font-semibold text-[12px] transition-all"
            >
                Cancelar Escaneo
            </button>
        </div>
    );
}
