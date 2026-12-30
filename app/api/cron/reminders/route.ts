import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sendPushNotification } from '@/lib/onesignal';
import { format } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { getSessionFromRequest } from '@/lib/auth';
import { getAccesoDeUsuario } from '@/lib/permisosServer';
import { avisarVacacionesProximas } from '@/lib/vacaciones';
import { avisarPlanesVencidos } from '@/lib/okr/planesServidor';
import { esDiaHabil, feriadoEn, restarDiasHabiles } from '@/lib/feriados';
import { cargarFeriados, sincronizarFeriados } from '@/lib/feriadosServidor';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const url = new URL(req.url);
        const isManual = url.searchParams.get('manual') === 'true';

        if (isManual) {
            // Ejecución manual desde Configuración. /api/cron no pasa por el middleware:
            // se lee la cookie, y rol y estado salen de la base (no del token).
            const session = await getSessionFromRequest(req);
            const acceso = await getAccesoDeUsuario(session?.id);
            if (!acceso.activo) return new Response('Unauthorized', { status: 401 });
            if (!acceso.puede('config.administrar')) return new Response('Forbidden', { status: 403 });
        } else {
            const cronSecret = process.env.CRON_SECRET;
            const authHeader = req.headers.get('authorization');
            if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
                console.error(cronSecret ? 'Unauthorized cron access attempt' : 'cron/reminders: CRON_SECRET no está configurado');
                return new Response('Unauthorized', { status: 401 });
            }
        }

        console.log(isManual ? "MANUAL CRON RUN" : "CRON RUN", new Date().toISOString());

        // Feriados: se actualizan una vez por semana (lib/feriadosServidor.ts). Si falla, siguen valiendo los guardados.
        const feriados = await sincronizarFeriados().catch((e) => {
            console.error('[FERIADOS] actualización', e);
            return null;
        });
        await cargarFeriados();

        // Aviso de vacaciones a los supervisores: independiente del recordatorio de horas. Sale desde las 08:00
        // (Argentina) o en la ejecución manual; cada período se avisa una sola vez (VacacionPeriodo.avisadoAt).
        let vacaciones: Awaited<ReturnType<typeof avisarVacacionesProximas>> | null = null;
        let planesVencidos: Awaited<ReturnType<typeof avisarPlanesVencidos>> | null = null;
        const horaArgentina = format(toZonedTime(new Date(), 'America/Argentina/Buenos_Aires'), 'HH:mm');
        if (isManual || horaArgentina >= '08:00') {
            vacaciones = await avisarVacacionesProximas().catch((e) => {
                console.error('[VACACIONES] aviso', e);
                return null;
            });
            // Planes de acción de indicadores vencidos: un aviso por plan al responsable (Activity PLAN_ACCION_VENCIDO).
            planesVencidos = await avisarPlanesVencidos().catch((e) => {
                console.error('[PLANES] aviso de vencidos', e);
                return null;
            });
        }

        const setting = await prisma.systemSetting.findUnique({ where: { id: 'default' } });
        
        if (!setting || !setting.dailyReminderEnabled) {
            return NextResponse.json({ message: 'Recordatorios diarios desactivados', vacaciones, planesVencidos, feriados });
        }

        const timeZone = 'America/Argentina/Buenos_Aires';
        const nowZoned = toZonedTime(new Date(), timeZone);
        const currentHHmm = format(nowZoned, 'HH:mm');
        const todayStr = format(nowZoned, 'yyyy-MM-dd'); // YYYY-MM-DD

        // La dispara cron-job.org cada pocos minutos (P38): sale la primera vez que se llega a la hora
        // configurada; la clave del día evita repetirla. La ejecución manual no mira la hora.
        if (!isManual) {
            // Solo días hábiles. La ejecución manual sale cualquier día.
            if (!esDiaHabil(todayStr)) {
                const feriado = feriadoEn(todayStr);
                return NextResponse.json({ message: `Hoy no es día hábil${feriado ? ` (${feriado.nombre})` : ''}: no se envía el recordatorio`, feriados });
            }
            if (!setting.dailyReminderTime) {
                return NextResponse.json({ message: 'Sin hora configurada para el recordatorio diario', feriados });
            }
            if (currentHHmm < setting.dailyReminderTime) {
                return NextResponse.json({ message: `Todavía no: el recordatorio sale a las ${setting.dailyReminderTime}`, feriados });
            }
        }

        const idempotencyKey = `daily-reminder-${todayStr}`;
        const alreadySent = await prisma.idempotencyKey.findUnique({ where: { key: idempotencyKey } });
        
        if (alreadySent && !isManual) {
            return NextResponse.json({ message: 'El recordatorio diario ya se envió hoy' });
        }

        if (!alreadySent) {
            // Lock with idempotency key only if it's the first time
            await prisma.idempotencyKey.create({
                data: { key: idempotencyKey, response: {} }
            });
        }

        // 1. Fetch active operators (operador/supervisor only) not on vacation
        // Admins and implementacion roles are excluded from reminders
        const activeOperators = await prisma.operator.findMany({
            where: {
                activo: true,
                enVacaciones: false,
                role: { in: ['operador', 'supervisor'] }
            }
        });

        const noHoursOperators = [];
        const fiveDaysAbsentOperators = [];

        const absentThreshold = setting.daysWithoutHoursThreshold || 5;
        // El umbral va en días hábiles: un fin de semana largo no cuenta como ausencia
        const absentAgoStr = restarDiasHabiles(todayStr, absentThreshold);

        for (const op of activeOperators) {
            // Check if there are time entries today
            const entriesToday = await prisma.timeEntry.findMany({
                where: { operatorId: op.id, fecha: todayStr }
            });

            if (entriesToday.length === 0) {
                // Determine if they haven't logged ANY hours in the last N days
                const recentEntries = await prisma.timeEntry.findFirst({
                    where: { 
                        operatorId: op.id, 
                        fecha: { gte: absentAgoStr } 
                    }
                });

                if (!recentEntries) {
                    fiveDaysAbsentOperators.push(op);
                } else {
                    noHoursOperators.push(op); // Only send daily reminder if they aren't completely absent? Actually let's send both.
                }
            }
        }

        // Send notifications to operators who haven't logged hours today (and are not MIA for threshold days)
        for (const op of noHoursOperators) {
            await prisma.activity.create({
                data: {
                    type: 'DAILY_REMINDER',
                    priority: 'LOW',
                    category: 'System',
                    title: 'Recordatorio Diario de Horas',
                    message: 'Aún no has registrado tus horas de hoy. Por favor no olvides cargarlas en tu Timesheet.',
                    entityType: 'general',
                    entityId: 'system',
                    recipients: { create: [{ operatorId: op.id }] }
                }
            });
            await sendPushNotification({
                userIds: [op.id],
                title: 'Recordatorio Diario de Horas',
                message: 'Aún no has registrado tus horas de hoy. Por favor no olvides cargarlas.',
                data: { type: 'DAILY_REMINDER' }
            });
        }

        // Send alerts to supervisors for operators absent >= threshold days
        if (fiveDaysAbsentOperators.length > 0) {
            const opNames = fiveDaysAbsentOperators.map(o => o.nombreCompleto).join(', ');
            const supers = await prisma.operator.findMany({ where: { role: { in: ['admin', 'supervisor'] }, activo: true } });
            await prisma.activity.create({
                data: {
                    type: 'ABSENT_ALERT',
                    priority: 'HIGH',
                    category: 'System',
                    title: 'Alerta de Ausentismo Prolongado',
                    message: `Los siguientes operadores no han registrado carga horaria en los últimos ${absentThreshold} días hábiles o más: ${opNames}`,
                    entityType: 'general',
                    entityId: 'system',
                    recipients: { create: supers.map(s => ({ operatorId: s.id })) }
                }
            });
            await sendPushNotification({
                forSupervisors: true,
                title: 'Alerta de Ausentismo',
                message: `Operadores sin registrar horas (> ${absentThreshold} días hábiles): ${opNames}`,
                data: { type: 'ABSENT_ALERT' }
            });
        }

        console.log("Reminders found:", noHoursOperators.length);
        console.log("Absent alerts found:", fiveDaysAbsentOperators.length);

        return NextResponse.json({ 
            success: true, 
            reminded: noHoursOperators.length, 
            absentAlerts: fiveDaysAbsentOperators.length,
            timeFired: currentHHmm,
            feriados
        });

    } catch (e: any) {
        console.error('Error executing cron reminders:', e);
        return NextResponse.json({ error: e.message || 'Error occurred' }, { status: 500 });
    }
}
