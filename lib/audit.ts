import { prisma } from './prisma';

/**
 * Registra una acción en la base de datos de auditoría.
 */
export async function logAudit(params: {
    userId?: string;
    userName?: string;
    userEmail?: string;
    action: 'CREATE' | 'UPDATE' | 'DELETE' | 'APPROVE' | 'REJECT' | 'RESPONSE_CREATE' | 'CONVERT';
    entity: string;
    entityId?: string;
    oldValue?: any;
    newValue?: any;
    metadata?: any;
}) {
    try {
        await prisma.auditLog.create({
            data: {
                userId: params.userId,
                userName: params.userName,
                userEmail: params.userEmail,
                action: params.action,
                entity: params.entity,
                entityId: params.entityId,
                oldValue: params.oldValue ? params.oldValue : null,
                newValue: params.newValue ? params.newValue : null,
                metadata: params.metadata ? params.metadata : null,
            }
        });
    } catch (e) {
        console.error('[AuditLog] Failed to write log:', e);
    }
}

/** Varias entradas de auditoría en una sola consulta (cargas en lote). No falla la operación si no se puede. */
export async function logAuditLote(entradas: Parameters<typeof logAudit>[0][]) {
    if (entradas.length === 0) return;
    try {
        await prisma.auditLog.createMany({
            data: entradas.map(p => ({
                userId: p.userId,
                userName: p.userName,
                userEmail: p.userEmail,
                action: p.action,
                entity: p.entity,
                entityId: p.entityId,
                oldValue: p.oldValue ? p.oldValue : undefined,
                newValue: p.newValue ? p.newValue : undefined,
                metadata: p.metadata ? p.metadata : undefined,
            })),
        });
    } catch (e) {
        console.error('[AuditLog] Failed to write batch:', e);
    }
}
