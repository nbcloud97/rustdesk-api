import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminOk } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin } from '../../lib/validate.js';
import { adminAuth, requireAdmin } from '../../middlewares/auth.js';

const auditConnSchema = z.object({
  action: z.string().optional().default(''),
  conn_id: z.coerce.number().int(),
  id: z.string().min(1),
  peer: z.array(z.string()).optional().default([]),
  ip: z.string().optional().default(''),
  session_id: z.union([z.string(), z.number()]).optional().default(''),
  type: z.coerce.number().int().optional().default(0),
  uuid: z.string().optional().default(''),
});

const auditFileSchema = z.object({
  id: z.string().min(1),
  peer_id: z.string().optional().default(''),
  path: z.string().optional().default(''),
  is_file: z.boolean().optional().default(true),
  type: z.coerce.number().int().optional().default(0),
  uuid: z.string().optional().default(''),
  info: z.string().optional().default('{}'),
});

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(20),
  peer_id: z.string().trim().optional().default(''),
  from_peer: z.string().trim().optional().default(''),
});

const loginLogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(20),
  user_id: z.coerce.number().int().optional(),
});

const idSchema = z.object({ id: z.coerce.number().int().min(1) });
const idsSchema = z.object({ ids: z.array(z.coerce.number().int().min(1)).min(1) });

export async function auditRoutes(app: FastifyInstance) {
  // ============================================================================
  // RUTAS DE TELEMETRÍA RUSTDESK (/api/audit/*)
  // ============================================================================
  app.post('/api/audit/conn', async (request, reply) => {
    const parsed = auditConnSchema.safeParse(request.body);
    if (!parsed.success) {
      return adminOk(reply, '');
    }
    const f = parsed.data;
    const fromPeer = f.peer[0] ?? '';
    const fromName = f.peer[1] ?? '';
    const sessionId = String(f.session_id ?? '');

    if (f.action === 'new') {
      await prisma.auditConn.create({
        data: {
          action: f.action,
          connId: BigInt(f.conn_id),
          peerId: f.id,
          fromPeer,
          fromName,
          ip: f.ip || request.ip,
          sessionId,
          type: f.type,
          uuid: f.uuid,
        },
      });
    } else if (f.action === 'close') {
      await prisma.auditConn.updateMany({
        where: { peerId: f.id, connId: BigInt(f.conn_id) },
        data: { action: 'close', closeTime: new Date() },
      });
    } else {
      await prisma.auditConn.updateMany({
        where: { peerId: f.id, connId: BigInt(f.conn_id) },
        data: { fromPeer, fromName, sessionId, type: f.type },
      });
    }

    return adminOk(reply, '');
  });

  app.post('/api/audit/file', async (request, reply) => {
    const parsed = auditFileSchema.safeParse(request.body);
    if (!parsed.success) {
      return adminOk(reply, '');
    }
    const f = parsed.data;

    let infoObj: { ip?: string; name?: string; num?: number } = {};
    try {
      infoObj = JSON.parse(f.info) as { ip?: string; name?: string; num?: number };
    } catch {
      infoObj = {};
    }

    await prisma.auditFile.create({
      data: {
        peerId: f.id,
        fromPeer: f.peer_id,
        fromName: infoObj.name ?? '',
        ip: infoObj.ip ?? request.ip,
        num: Number(infoObj.num ?? 0),
        info: f.info,
        isFile: f.is_file,
        path: f.path,
        type: f.type,
        uuid: f.uuid,
      },
    });

    return adminOk(reply, '');
  });

  // ============================================================================
  // RUTAS PERSONALES (/api/admin/my/login_log/* y /api/admin/my/share_record/*)
  // ============================================================================
  app.register(async (myScope) => {
    myScope.addHook('preHandler', adminAuth);

    myScope.get('/api/admin/my/login_log/list', async (request, reply) => {
      const q = parseAdmin(loginLogQuerySchema, request.query);
      const where = { userId: request.currentUser!.id, isDeleted: false };
      const [total, list] = await Promise.all([
        prisma.loginLog.count({ where }),
        prisma.loginLog.findMany({
          where,
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    myScope.post('/api/admin/my/login_log/delete', async (request, reply) => {
      const { id } = parseAdmin(idSchema, request.body);
      await prisma.loginLog.updateMany({
        where: { id, userId: request.currentUser!.id },
        data: { isDeleted: true },
      });
      return adminOk(reply, null, 'Registro eliminado correctamente');
    });

    myScope.post('/api/admin/my/login_log/batchDelete', async (request, reply) => {
      const { ids } = parseAdmin(idsSchema, request.body);
      await prisma.loginLog.updateMany({
        where: { id: { in: ids }, userId: request.currentUser!.id },
        data: { isDeleted: true },
      });
      return adminOk(reply, null, 'Registros eliminados correctamente');
    });

    myScope.get('/api/admin/my/share_record/list', async (request, reply) => {
      const q = parseAdmin(loginLogQuerySchema, request.query);
      const where = { userId: request.currentUser!.id };
      const [total, list] = await Promise.all([
        prisma.shareRecord.count({ where }),
        prisma.shareRecord.findMany({
          where,
          select: {
            id: true,
            userId: true,
            peerId: true,
            passwordType: true,
            expiresAt: true,
            createdAt: true,
          },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    myScope.post('/api/admin/my/share_record/delete', async (request, reply) => {
      const { id } = parseAdmin(idSchema, request.body);
      await prisma.shareRecord.deleteMany({
        where: { id, userId: request.currentUser!.id },
      });
      return adminOk(reply, null, 'Enlace compartido eliminado correctamente');
    });

    myScope.post('/api/admin/my/share_record/batchDelete', async (request, reply) => {
      const { ids } = parseAdmin(idsSchema, request.body);
      await prisma.shareRecord.deleteMany({
        where: { id: { in: ids }, userId: request.currentUser!.id },
      });
      return adminOk(reply, null, 'Enlaces compartidos eliminados correctamente');
    });
  });

  // ============================================================================
  // RUTAS DE ADMINISTRADOR (adminAuth + requireAdmin)
  // ============================================================================
  app.register(async (adminScope) => {
    adminScope.addHook('preHandler', adminAuth);
    adminScope.addHook('preHandler', requireAdmin);

    adminScope.get('/api/admin/audit_conn/list', async (request, reply) => {
      const q = parseAdmin(auditQuerySchema, request.query);
      const where: Record<string, unknown> = {};
      if (q.peer_id) where.peerId = { contains: q.peer_id };
      if (q.from_peer) where.fromPeer = { contains: q.from_peer };

      const [total, rawList] = await Promise.all([
        prisma.auditConn.count({ where }),
        prisma.auditConn.findMany({
          where,
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);

      const list = rawList.map((item) => ({
        ...item,
        connId: Number(item.connId),
      }));

      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.post('/api/admin/audit_conn/delete', async (request, reply) => {
      const { id } = parseAdmin(idSchema, request.body);
      await prisma.auditConn.deleteMany({ where: { id } });
      return adminOk(reply, null, 'Registro de auditoría eliminado');
    });

    adminScope.post('/api/admin/audit_conn/batchDelete', async (request, reply) => {
      const { ids } = parseAdmin(idsSchema, request.body);
      await prisma.auditConn.deleteMany({ where: { id: { in: ids } } });
      return adminOk(reply, null, 'Registros de auditoría eliminados');
    });

    adminScope.get('/api/admin/audit_file/list', async (request, reply) => {
      const q = parseAdmin(auditQuerySchema, request.query);
      const where: Record<string, unknown> = {};
      if (q.peer_id) where.peerId = { contains: q.peer_id };
      if (q.from_peer) where.fromPeer = { contains: q.from_peer };

      const [total, list] = await Promise.all([
        prisma.auditFile.count({ where }),
        prisma.auditFile.findMany({
          where,
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);

      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.post('/api/admin/audit_file/delete', async (request, reply) => {
      const { id } = parseAdmin(idSchema, request.body);
      await prisma.auditFile.deleteMany({ where: { id } });
      return adminOk(reply, null, 'Registro de transferencia eliminado');
    });

    adminScope.post('/api/admin/audit_file/batchDelete', async (request, reply) => {
      const { ids } = parseAdmin(idsSchema, request.body);
      await prisma.auditFile.deleteMany({ where: { id: { in: ids } } });
      return adminOk(reply, null, 'Registros de transferencia eliminados');
    });

    adminScope.get('/api/admin/login_log/list', async (request, reply) => {
      const q = parseAdmin(loginLogQuerySchema, request.query);
      const where = q.user_id ? { userId: q.user_id } : {};
      const [total, list] = await Promise.all([
        prisma.loginLog.count({ where }),
        prisma.loginLog.findMany({
          where,
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.post('/api/admin/login_log/delete', async (request, reply) => {
      const { id } = parseAdmin(idSchema, request.body);
      await prisma.loginLog.deleteMany({ where: { id } });
      return adminOk(reply, null, 'Registro de acceso eliminado');
    });

    adminScope.post('/api/admin/login_log/batchDelete', async (request, reply) => {
      const { ids } = parseAdmin(idsSchema, request.body);
      await prisma.loginLog.deleteMany({ where: { id: { in: ids } } });
      return adminOk(reply, null, 'Registros de acceso eliminados');
    });

    adminScope.get('/api/admin/share_record/list', async (request, reply) => {
      const q = parseAdmin(loginLogQuerySchema, request.query);
      const where = q.user_id ? { userId: q.user_id } : {};
      const [total, list] = await Promise.all([
        prisma.shareRecord.count({ where }),
        prisma.shareRecord.findMany({
          where,
          select: {
            id: true,
            userId: true,
            peerId: true,
            passwordType: true,
            expiresAt: true,
            createdAt: true,
          },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.post('/api/admin/share_record/delete', async (request, reply) => {
      const { id } = parseAdmin(idSchema, request.body);
      await prisma.shareRecord.deleteMany({ where: { id } });
      return adminOk(reply, null, 'Enlace compartido eliminado');
    });

    adminScope.post('/api/admin/share_record/batchDelete', async (request, reply) => {
      const { ids } = parseAdmin(idsSchema, request.body);
      await prisma.shareRecord.deleteMany({ where: { id: { in: ids } } });
      return adminOk(reply, null, 'Enlaces compartidos eliminados');
    });

    // Auditoría de acciones administrativas
    adminScope.get('/api/admin/audit_admin/list', async (request, reply) => {
      const q = parseAdmin(loginLogQuerySchema, request.query);
      const [total, list] = await Promise.all([
        prisma.adminAuditLog.count(),
        prisma.adminAuditLog.findMany({
          include: { actor: { select: { id: true, username: true } } },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });
  });
}
