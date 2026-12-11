import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

export interface AdminAuditParams {
  actorUserId?: number | null;
  action: string;
  targetType: string;
  targetId?: string | number;
  details?: Prisma.InputJsonValue;
  ip?: string;
}

export async function recordAdminAudit(params: AdminAuditParams): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        actorUserId: params.actorUserId ?? null,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId !== undefined ? String(params.targetId) : '',
        details: params.details,
        ip: params.ip ?? '',
      },
    });
  } catch {
    // No interrumpir el flujo principal si falla el log de auditoría administrativa
  }
}
