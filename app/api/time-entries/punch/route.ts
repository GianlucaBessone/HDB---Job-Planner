import { NextResponse } from 'next/server';
import { errorParaUsuario } from '@/lib/erroresServidor';
import { prisma } from '@/lib/prisma';
import { getDistanceInMeters } from '@/lib/geo';
import { filterOperatorProjects } from '@/lib/projectSelectHelper';
import { format, differenceInMinutes, parseISO } from 'date-fns';
import { sendPushNotification } from '@/lib/onesignal';
import { logAudit } from '@/lib/audit';
import { exigirAcceso } from '@/lib/permisosServer';

function calculateHours(start: string, end: string, daysElapsed: number = 0): number {
    if (!start || !end) return 0;
    const [h1, m1] = start.split(':').map(Number);
    const [h2, m2] = end.split(':').map(Number);

    const startMinsTotal = h1 * 60 + m1;
    const roundedStartMins = Math.ceil(startMinsTotal / 30) * 30;

    let endMinsTotal = h2 * 60 + m2 + Math.max(0, daysElapsed) * 24 * 60;
    if (endMinsTotal < startMinsTotal) endMinsTotal += 24 * 60;
    const roundedEndMins = Math.floor(endMinsTotal / 30) * 30;

    const diffHours = (roundedEndMins - roundedStartMins) / 60;
    return Math.max(0, Math.round(diffHours * 100) / 100);
}

// Días calendario entre dos fechas YYYY-MM-DD (b - a)
function daysBetween(a: string, b: string): number {
    const da = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
    const db = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
    if (isNaN(da) || isNaN(db)) return 0;
    return Math.round((db - da) / 86400000);
}

export async function POST(req: Request) {
    try {
        // Cada uno ficha por sí mismo: el operario es el usuario de la sesión.
        const acceso = await exigirAcceso(req);
        if (acceso instanceof NextResponse) return acceso;

        const body = await req.json();
        // Una fichada que pide otro operario (p. ej. una pendiente sin conexión que se envía
        // con otra sesión abierta en el equipo) se rechaza en vez de asignarse a quien está logueado.
        if (body.operatorId && body.operatorId !== acceso.userId) {
            return NextResponse.json({ error: 'La fichada pertenece a otro usuario. Iniciá sesión con ese usuario para enviarla.' }, { status: 403 });
        }
        const operatorId = acceso.userId;
        const { action, entryId, deviceId, latitude, longitude, qrToken, isOfflinePending, timestamp, forceConfirmed } = body;
        let projectId: string | null = body.projectId || null;

        if (!operatorId || !action || !deviceId) {
            return NextResponse.json({ error: 'Faltan campos obligatorios' }, { status: 400 });
        }

        // Al cerrar, la jornada a cerrar manda: se busca por id (o la última abierta del operador
        // en ese destino) sin restringir la fecha, para permitir cerrar turnos que cruzan la medianoche.
        let openEntry: Awaited<ReturnType<typeof prisma.fichada.findFirst>> = null;
        if (action === 'OUT') {
            if (entryId) {
                openEntry = await prisma.fichada.findFirst({
                    where: { id: entryId, operatorId, horaEgreso: null }
                });
            } else {
                openEntry = await prisma.fichada.findFirst({
                    where: { operatorId, projectId, horaEgreso: null },
                    orderBy: { createdAt: 'desc' }
                });
            }
            if (!openEntry) {
                return NextResponse.json({ error: 'No se encontró una jornada activa.' }, { status: 404 });
            }
            projectId = openEntry.projectId;
        }

        const operator = await prisma.operator.findUnique({ where: { id: operatorId } });
        if (!operator) return NextResponse.json({ error: 'Operador no encontrado' }, { status: 404 });

        let validationFlags: string[] = [];
        let isSuspicious = false;
        let score = 0;

        if (isOfflinePending) {
            validationFlags.push('OFFLINE_PENDING');
            score += 2;
        }

        // 1. Device Validation
        if (operator.primaryDeviceId) {
            if (operator.primaryDeviceId !== deviceId) {
                validationFlags.push('DEVICE_MISMATCH');
                isSuspicious = true;
                score += 2;
            }
        } else {
            await prisma.operator.update({
                where: { id: operatorId },
                data: { primaryDeviceId: deviceId }
            });
        }

        const shared = await prisma.operator.findFirst({
            where: { primaryDeviceId: deviceId, id: { not: operatorId } }
        });
        if (shared) {
            validationFlags.push('DEVICE_SHARED');
            isSuspicious = true;
            score += 2;
        }

        let qrValidated = false;
        if (qrToken) score += 1;

        // 2. Geofence & QR Logic
        type Zona = { lat: number; lng: number; radius: number };
        const toZona = (lat: number | null | undefined, lng: number | null | undefined, radius: number | null | undefined): Zona | null =>
            lat != null && lng != null && radius != null ? { lat, lng, radius } : null;

        const sys = await prisma.systemSetting.findUnique({ where: { id: 'default' } });
        const zonaBase = toZona(sys?.companyGeofenceLat, sys?.companyGeofenceLng, sys?.companyGeofenceRadius);

        let zonaDestino: Zona | null = zonaBase;
        if (projectId) {
            const project = await prisma.project.findUnique({ where: { id: projectId }});
            if (!project) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

            if (qrToken && project.qrToken === qrToken) {
                qrValidated = true;
            } else if (qrToken) {
                validationFlags.push('QR_INVALID');
                isSuspicious = true;
            }

            // Un proyecto sin geovalla propia se valida contra la de la base.
            zonaDestino = toZona(project.geofenceLat, project.geofenceLng, project.geofenceRadius) ?? zonaBase;
        }

        // Zonas válidas para fichar:
        // - Ingreso: solo la del destino.
        // - Egreso: la del destino o la base. Si la jornada empezó en la base, también la de cualquier
        //   proyecto vigente (el operador sale de la base y termina el día en una obra).
        //   Proyecto A → proyecto B sigue marcando fuera de rango.
        const zonasValidas: Zona[] = zonaDestino ? [zonaDestino] : [];
        if (action === 'OUT') {
            if (zonaBase) zonasValidas.push(zonaBase);
            if (!projectId) {
                // Mismos proyectos que el operador ve al fichar (filterOperatorProjects).
                const proyectos = await prisma.project.findMany({
                    where: { geofenceLat: { not: null }, geofenceLng: { not: null }, geofenceRadius: { not: null } },
                    select: { estado: true, updatedAt: true, geofenceLat: true, geofenceLng: true, geofenceRadius: true }
                });
                for (const p of filterOperatorProjects(proyectos)) {
                    const z = toZona(p.geofenceLat, p.geofenceLng, p.geofenceRadius);
                    if (z) zonasValidas.push(z);
                }
            }
        }

        let outOfGeofence = false;
        if (typeof latitude === 'number' && typeof longitude === 'number' && zonasValidas.length > 0) {
            outOfGeofence = !zonasValidas.some(z => getDistanceInMeters(latitude, longitude, z.lat, z.lng) <= z.radius);
        }

        if (outOfGeofence) {
            validationFlags.push('OUT_OF_GEOFENCE');
            isSuspicious = true;
            score += 2;
        }

        // El cliente manda null cuando no tiene GPS. Un QR válido ya acredita el lugar.
        if ((typeof latitude !== 'number' || typeof longitude !== 'number') && !qrValidated) {
            validationFlags.push('NO_LOCATION');
            isSuspicious = true;
        }

        // 3. Planning validation — check if operator is assigned to this project today
        const now = timestamp ? new Date(timestamp) : new Date();
        const argentinaNow = new Date(now.toLocaleString("en-US", { timeZone: "America/Argentina/Buenos_Aires" }));
        const dateStr = format(argentinaNow, 'yyyy-MM-dd');
        const timeStr = format(argentinaNow, 'HH:mm');

        let isUnassignedProject = false;
        if (projectId && action === 'IN') {
            // --- VALIDACIÓN QMS COMPLIANCE AL INICIAR TRABAJO ---
            try {
                const project = await prisma.project.findUnique({ where: { id: projectId } });
                if (project) {
                    const projectTags: string[] = project.tags ? (Array.isArray(project.tags) ? project.tags as string[] : JSON.parse(project.tags as string)) : [];
                    
                    // Buscar todos los documentos vigentes aplicables
                    const allVigentes = await prisma.controlledDocument.findMany({
                        where: { estado: 'vigente' }
                    });

                    const applicableDocs = allVigentes.filter(d => {
                        if (d.nivelCriticidad === 'alta' || d.nivelCriticidad === 'critica') return true;
                        const docTags: string[] = d.tags ? (Array.isArray(d.tags) ? d.tags as string[] : JSON.parse(d.tags as string)) : [];
                        return docTags.some(t => projectTags.includes(t));
                    });

                    const applicableDocIds = applicableDocs.map(d => d.id);
                    if (applicableDocIds.length > 0) {
                        const { validateTechnicianEligibility } = await import('../../qms/compliance-engine');
                        const eligibility = await validateTechnicianEligibility(operatorId, applicableDocIds);
                        
                        if (eligibility.eligible === 'no_apto') {
                            return NextResponse.json({
                                error: 'COMPLIANCE_BLOCKED',
                                code: 'COMPLIANCE_BLOCKED',
                                message: `No puedes iniciar jornada: No cumples con los requerimientos QMS obligatorios de este proyecto.`,
                                reasons: eligibility.reasons
                            }, { status: 403 });
                        }
                    }
                }
            } catch (qmsErr) {
                console.error('QMS Punch Validation error:', qmsErr);
            }

            try {
                const planning = await prisma.planning.findUnique({ where: { fecha: dateStr } });
                if (planning) {
                    const blocks = planning.blocks as any[];
                    const enPlanificacion = blocks.some((block: any) => {
                        const opIds = Array.isArray(block.operatorIds) ? block.operatorIds : (block.operatorIds ? JSON.parse(block.operatorIds) : []);
                        return block.projectId === projectId && opIds.includes(operatorId);
                    });
                    // El equipo asignado al proyecto (asistente de proyectos) también cuenta:
                    // esa asignación no escribe en Planificación y sin esto la fichada caía en
                    // Aprobaciones como "no asignado". Fechas YYYY-MM-DD: se comparan como texto.
                    const enEquipo = enPlanificacion || !!(await prisma.proyectoAsignacion.findFirst({
                        where: { projectId, operatorId, fechaDesde: { lte: dateStr }, fechaHasta: { gte: dateStr } },
                        select: { id: true },
                    }));
                    const isAssigned = enPlanificacion || enEquipo;
                    if (!isAssigned) {
                        // Check if project is marked as "Fijo" — any operator can punch in
                        const punchProject = await prisma.project.findUnique({ where: { id: projectId }, select: { proyectoFijo: true } });
                        if (punchProject?.proyectoFijo) {
                            // Allow without confirmation, but flag it so supervisor gets notified
                            validationFlags.push('UNASSIGNED_PROJECT');
                            isUnassignedProject = true;
                            score += 1;
                        } else if (!forceConfirmed) {
                            return NextResponse.json({ 
                                error: 'UNASSIGNED_PROJECT', 
                                code: 'CONFIRM_REQUIRED', 
                                message: 'No estás asignado a este proyecto hoy.' 
                            }, { status: 403 });
                        } else {
                            validationFlags.push('UNASSIGNED_PROJECT');
                            isUnassignedProject = true;
                            score += 1;
                        }
                    }
                }
            } catch (e) { /* No planning for today — allow */ }
        }

        // Check Overlaps
        const overlaps = await prisma.fichada.findFirst({
            where: {
                operatorId,
                fecha: dateStr,
                horaEgreso: null,
            }
        });
        if (overlaps && action === 'IN') {
            validationFlags.push('OVERLAP_DETECTED');
            isSuspicious = true;
            score += 3;
        }

        // Retro-charge (>48h)
        const diffHours = (new Date().getTime() - now.getTime()) / (1000 * 60 * 60);
        if (diffHours > 48) {
            validationFlags.push('RETROACTIVE_CHARGE');
            isSuspicious = true;
        }

        // Scoring Risk Level
        let riskLevel = 'OK';
        if (score >= 5) riskLevel = 'HIGH_RISK';
        else if (score >= 3) riskLevel = 'SOSPECHOSO';
        else if (score >= 1) riskLevel = 'REVISAR';

        // Approval Status logic
        let status = 'AUTO_APPROVED';
        if (action === 'IN') {
            if (outOfGeofence || validationFlags.includes('DEVICE_MISMATCH') || validationFlags.includes('OFFLINE_PENDING') || qrToken) {
                status = 'PENDING_APPROVAL';
            }
        } else {
            // OUT status logic: if out of geofence, mark as pending
            if (outOfGeofence) {
                status = 'PENDING_APPROVAL';
            }
        }

        const targetProjectId = projectId || null;
        const existing = action === 'OUT'
            ? openEntry
            : await prisma.fichada.findFirst({
                where: {
                    operatorId,
                    projectId: targetProjectId,
                    fecha: dateStr,
                    horaEgreso: null
                },
                orderBy: { createdAt: 'desc' }
            });

        let entry;
        if (action === 'IN') {
            if (existing) {
                return NextResponse.json({ error: 'Ya tienes una jornada iniciada hoy.' }, { status: 400 });
            }
            entry = await prisma.fichada.create({
                data: {
                    operatorId,
                    projectId: targetProjectId,
                    fecha: dateStr,
                    horaIngreso: timeStr,
                    deviceId,
                    latitude: latitude || null,
                    longitude: longitude || null,
                    qrValidated,
                    validationFlags: JSON.stringify(validationFlags),
                    isSuspicious,
                    isOfflinePending: isOfflinePending || false,
                    status,
                    score,
                    riskLevel
                }
            });
        } else {
            if (!existing) return NextResponse.json({ error: 'No se encontró una jornada activa.' }, { status: 404 });
            const horasTrabajadas = calculateHours(existing.horaIngreso || '00:00', timeStr, daysBetween(existing.fecha, dateStr));
            
            // Duration checks
            if (horasTrabajadas < 0.16) validationFlags.push('VERY_SHORT_SHIFT'); // < 10min
            if (horasTrabajadas > 12) validationFlags.push('EXCESSIVE_SHIFT'); // > 12h

            const existingFlagsRaw = (existing.validationFlags as string) || '[]';
            let parsedExistingFlags: string[] = [];
            try { parsedExistingFlags = JSON.parse(existingFlagsRaw); } catch (e) { }
            const uniqueFlags = Array.from(new Set([...parsedExistingFlags, ...validationFlags]));

            entry = await prisma.fichada.update({
                where: { id: existing.id },
                data: {
                    horaEgreso: timeStr,
                    horasTrabajadas,
                    deviceId,
                    // Keep entry location, store exit location separately
                    latitudeEgreso: latitude || null,
                    longitudeEgreso: longitude || null,
                    qrValidated: existing.qrValidated || qrValidated,
                    validationFlags: JSON.stringify(uniqueFlags),
                    isSuspicious: existing.isSuspicious || isSuspicious,
                    status: (existing.status === 'PENDING_APPROVAL' || status === 'PENDING_APPROVAL') ? 'PENDING_APPROVAL' : 'AUTO_APPROVED',
                    score: existing.score + score,
                    riskLevel: (existing.score + score >= 5) ? 'HIGH_RISK' : riskLevel
                }
            });

            // Notice: We intentionally DO NOT update project.horasConsumidas here.
            // "Fichado GPS/QR" presence tracking is completely decoupled from "Registro de Tiempo".
        }

        // Notification if Pending
        if (entry.status === 'PENDING_APPROVAL') {
            const flagLabels: Record<string, string> = {
                'OUT_OF_GEOFENCE': 'Fuera del radio GPS del proyecto',
                'DEVICE_MISMATCH': 'Dispositivo no reconocido',
                'DEVICE_SHARED': 'Dispositivo compartido con otro operador',
                'OFFLINE_PENDING': 'Fichado sin conexión',
                'OVERLAP_DETECTED': 'Superposición de jornadas',
                'RETROACTIVE_CHARGE': 'Carga retroactiva (más de 48 horas)',
                'VERY_SHORT_SHIFT': 'Jornada muy corta (menos de 10 min)',
                'EXCESSIVE_SHIFT': 'Jornada excesiva (más de 12 horas)',
                'QR_INVALID': 'Código QR inválido',
                'NO_LOCATION': 'Sin ubicación GPS',
                'UNASSIGNED_PROJECT': 'Proyecto no asignado en planificación',
                'PROYECTO_FIJO': 'Fichada en proyecto fijo (sin planificación)',
            };
            const humanFlags = validationFlags.map(f => flagLabels[f] || f);
            const projectName = projectId
                ? (await prisma.project.findUnique({ where: { id: projectId }, select: { nombre: true } }))?.nombre || 'Proyecto'
                : 'Base / Empresa';

            const notifTitle = `⚠️ Fichada con Alertas — ${operator.nombreCompleto}`;
            const notifMessage = `Destino: ${projectName}\nAlertas: ${humanFlags.join(' • ')}\nToca para revisar en Monitoreo.`;

            // 1. Fetch supervisors to notify
            const supervisors = await prisma.operator.findMany({
                where: { role: { in: ['admin', 'supervisor', 'qa'] }, activo: true },
                select: { id: true }
            });
            const recipientData = supervisors.map(s => ({ operatorId: s.id }));

            // 2. Store activity in DB
            await prisma.activity.create({
                data: {
                    type: 'SYSTEM', // FICHADA_ALERTA
                    priority: 'HIGH',
                    category: 'System',
                    title: notifTitle,
                    message: notifMessage,
                    entityType: 'timeEntry',
                    entityId: entry.id,
                    metadata: {
                        operatorName: operator.nombreCompleto,
                        projectName,
                        flags: validationFlags,
                        url: '/monitoreo-fichadas',
                        entryId: entry.id
                    },
                    recipients: { create: recipientData }
                }
            });

            // 2. Push notification to native app
            await sendPushNotification({
                forSupervisors: true,
                title: notifTitle,
                message: notifMessage,
                data: {
                    type: 'approval_required',
                    entryId: entry.id,
                    url: '/monitoreo-fichadas'
                }
            });
        }

        // Audit Log
        await logAudit({
            userName: operator.nombreCompleto,
            action: 'CREATE',
            entity: 'FICHADA',
            entityId: entry.id,
            newValue: entry,
            metadata: { deviceId, action, latitude, longitude }
        });

        return NextResponse.json({ ...entry, _flags: validationFlags, _isUnassignedProject: isUnassignedProject || false, _outOfGeofence: outOfGeofence }, { status: 201 });
    } catch (error) {
        console.error("Punch POST Error: ", error);
        const { error: mensaje, status } = errorParaUsuario(error, 'No se pudo registrar la fichada. Probá de nuevo.');
        return NextResponse.json({ error: mensaje }, { status });
    }
}
