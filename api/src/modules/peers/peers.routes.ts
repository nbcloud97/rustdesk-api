import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { recordAdminAudit } from '../../lib/audit-helper.js';
import { AdminApiError, adminOk } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin } from '../../lib/validate.js';
import { adminAuth, requireAdmin, rustAuth } from '../../middlewares/auth.js';
import { formatUserPayload } from '../auth/auth.service.js';

const START_TIME = new Date().toISOString().replace('T', ' ').slice(0, 19);

const heartbeatSchema = z.object({
  id: z.string().trim().min(1),
  uuid: z.string().trim().optional().default(''),
  ver: z.coerce.number().optional(),
});

const sysinfoSchema = z.object({
  id: z.string().trim().min(1),
  uuid: z.string().trim().optional().default(''),
  cpu: z.string().optional().default(''),
  hostname: z.string().optional().default(''),
  memory: z.string().optional().default(''),
  os: z.string().optional().default(''),
  username: z.string().optional().default(''),
  version: z.string().optional().default(''),
});

const groupUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});

const peerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(20),
  id: z.string().trim().optional().default(''),
  hostname: z.string().trim().optional().default(''),
  username: z.string().trim().optional().default(''),
  ip: z.string().trim().optional().default(''),
  alias: z.string().trim().optional().default(''),
  time_ago: z.coerce.number().int().optional(),
});

const peerCreateSchema = z.object({
  id: z.string().trim().min(1),
  uuid: z.string().trim().optional().default(''),
  cpu: z.string().optional().default(''),
  hostname: z.string().optional().default(''),
  memory: z.string().optional().default(''),
  os: z.string().optional().default(''),
  username: z.string().optional().default(''),
  version: z.string().optional().default(''),
  alias: z.string().optional().default(''),
  group_id: z.coerce.number().int().nullable().optional(),
});

const peerUpdateSchema = peerCreateSchema.partial().extend({
  row_id: z.coerce.number().int().min(1),
});

const rowIdSchema = z.object({
  row_id: z.coerce.number().int().min(1),
});

const batchRowIdsSchema = z.object({
  row_ids: z.array(z.coerce.number().int().min(1)).min(1),
});

const simpleDataSchema = z.object({
  ids: z.array(z.string().trim()).max(200),
});

function buildPeerWhere(q: z.infer<typeof peerListQuerySchema>, userId?: number) {
  const where: Record<string, unknown> = {};
  if (userId !== undefined) where.userId = userId;
  if (q.id) where.peerId = { contains: q.id };
  if (q.hostname) where.hostname = { contains: q.hostname, mode: 'insensitive' };
  if (q.username) where.username = { contains: q.username, mode: 'insensitive' };
  if (q.ip) where.lastOnlineIp = { contains: q.ip };
  if (q.alias) where.alias = { contains: q.alias, mode: 'insensitive' };

  if (q.time_ago !== undefined && q.time_ago !== 0) {
    const threshold = new Date(Date.now() - Math.abs(q.time_ago) * 1000);
    if (q.time_ago > 0) {
      where.lastOnlineTime = { lt: threshold };
    } else {
      where.lastOnlineTime = { gte: threshold };
    }
  }
  return where;
}

export async function peersRoutes(app: FastifyInstance) {
  // ============================================================================
  // TELEMETRÍA Y SALUD RUSTDESK (/api/*)
  // ============================================================================

  app.get('/api/', async (_request, reply) => {
    return adminOk(reply, 'RustDesk API operativa');
  });

  app.get('/api/version', async (_request, reply) => {
    return adminOk(reply, env.APP_VERSION);
  });

  app.post('/api/heartbeat', async (request) => {
    const parsed = heartbeatSchema.safeParse(request.body);
    if (!parsed.success || !parsed.data.uuid) {
      return {};
    }

    const peer = await prisma.peer.findFirst({ where: { peerId: parsed.data.id } });
    if (!peer) return {};

    const now = Date.now();
    const lastMs = peer.lastOnlineTime ? peer.lastOnlineTime.getTime() : 0;
    if (now - lastMs >= 30_000) {
      await prisma.peer.update({
        where: { rowId: peer.rowId },
        data: {
          lastOnlineTime: new Date(now),
          lastOnlineIp: request.ip,
        },
      });
    }
    return {};
  });

  app.post('/api/sysinfo', async (request, reply) => {
    const parsed = sysinfoSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Datos de sysinfo inválidos' });
    }
    const f = parsed.data;
    const existing = await prisma.peer.findFirst({ where: { peerId: f.id } });

    let resolvedUserId = existing?.userId ?? null;
    if (!resolvedUserId && f.uuid) {
      const latestLogin = await prisma.loginLog.findFirst({
        where: { uuid: f.uuid, deviceId: f.id },
        orderBy: { id: 'desc' },
      });
      if (latestLogin) resolvedUserId = latestLogin.userId;
    }

    if (!existing) {
      await prisma.peer.create({
        data: {
          peerId: f.id,
          uuid: f.uuid,
          cpu: f.cpu,
          hostname: f.hostname,
          memory: f.memory,
          os: f.os,
          username: f.username,
          version: f.version,
          userId: resolvedUserId,
          lastOnlineTime: new Date(),
          lastOnlineIp: request.ip,
        },
      });
    } else {
      await prisma.peer.update({
        where: { rowId: existing.rowId },
        data: {
          uuid: f.uuid || existing.uuid,
          cpu: f.cpu,
          hostname: f.hostname,
          memory: f.memory,
          os: f.os,
          username: f.username,
          version: f.version,
          userId: resolvedUserId,
          lastOnlineTime: new Date(),
          lastOnlineIp: request.ip,
        },
      });
    }

    return reply.code(200).type('text/plain').send('SYSINFO_UPDATED');
  });

  app.post('/api/sysinfo_ver', async (_request, reply) => {
    return reply.code(200).type('text/plain').send(`${env.APP_VERSION}\n${START_TIME}`);
  });

  // ============================================================================
  // CONSULTAS DE GRUPO PARA CLIENTE RUSTDESK (con rustAuth)
  // ============================================================================

  app.get('/api/users', { preHandler: [rustAuth] }, async (request) => {
    const q = parseAdmin(groupUsersQuerySchema, request.query);
    const u = request.currentUser!;
    const group = await prisma.group.findUnique({ where: { id: u.groupId } });

    if (!u.isAdmin && group?.type !== 2) {
      return { total: 1, data: [formatUserPayload(u)] };
    }

    const [total, users] = await Promise.all([
      prisma.user.count({ where: { groupId: u.groupId } }),
      prisma.user.findMany({
        where: { groupId: u.groupId },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        orderBy: { id: 'asc' },
      }),
    ]);

    return { total, data: users.map(formatUserPayload) };
  });

  app.get('/api/peers', { preHandler: [rustAuth] }, async (request) => {
    const q = parseAdmin(groupUsersQuerySchema, request.query);
    const u = request.currentUser!;
    const group = await prisma.group.findUnique({ where: { id: u.groupId } });

    let where: Record<string, unknown> = { userId: u.id };
    if (u.isAdmin || group?.type === 2) {
      const groupUsers = await prisma.user.findMany({
        where: { groupId: u.groupId },
        select: { id: true },
      });
      where = { userId: { in: groupUsers.map((gu) => gu.id) } };
    }

    const [total, peers] = await Promise.all([
      prisma.peer.count({ where }),
      prisma.peer.findMany({
        where,
        include: { user: true, deviceGroup: true },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        orderBy: { rowId: 'desc' },
      }),
    ]);

    const data = peers.map((p) => ({
      id: p.peerId,
      info: {
        device_name: p.hostname,
        os: p.os,
        username: p.username,
      },
      status: p.user?.status ?? 1,
      user: p.user?.username ?? '',
      user_name: p.user?.username ?? '',
      note: p.alias,
      device_group_name: p.deviceGroup?.name ?? '',
    }));

    return { total, data };
  });

  app.get('/api/device-group/accessible', { preHandler: [rustAuth] }, async (request, reply) => {
    const u = request.currentUser!;
    if (!u.isAdmin) {
      return reply.code(400).send({ error: 'Permiso denegado' });
    }
    const groups = await prisma.deviceGroup.findMany({ take: 999, orderBy: { id: 'asc' } });
    return { total: groups.length, data: groups };
  });

  // ============================================================================
  // PANEL PERSONAL Y ADMIN (/api/admin/*)
  // ============================================================================

  app.get('/api/admin/my/peer/list', { preHandler: [adminAuth] }, async (request, reply) => {
    const q = parseAdmin(peerListQuerySchema, request.query);
    const where = buildPeerWhere(q, request.currentUser!.id);

    const [total, list] = await Promise.all([
      prisma.peer.count({ where }),
      prisma.peer.findMany({
        where,
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
        orderBy: { rowId: 'desc' },
      }),
    ]);

    return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
  });

  app.post('/api/admin/peer/simpleData', { preHandler: [adminAuth] }, async (request, reply) => {
    const body = parseAdmin(simpleDataSchema, request.body);
    const current = request.currentUser!;
    const peers = await prisma.peer.findMany({
      where: {
        peerId: { in: body.ids },
        ...(current.isAdmin ? {} : { userId: current.id }),
      },
      select: { peerId: true, version: true },
    });
    return adminOk(
      reply,
      peers.map((p) => ({ id: p.peerId, version: p.version })),
    );
  });

  app.register(async (adminScope) => {
    adminScope.addHook('preHandler', adminAuth);
    adminScope.addHook('preHandler', requireAdmin);

    adminScope.get('/api/admin/peer/list', async (request, reply) => {
      const q = parseAdmin(peerListQuerySchema, request.query);
      const where = buildPeerWhere(q);

      const [total, list] = await Promise.all([
        prisma.peer.count({ where }),
        prisma.peer.findMany({
          where,
          include: {
            user: { select: { id: true, username: true } },
            deviceGroup: { select: { id: true, name: true } },
          },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { rowId: 'desc' },
        }),
      ]);

      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.get('/api/admin/peer/detail/:id', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.params);
      const peer = await prisma.peer.findUnique({ where: { rowId: id } });
      if (!peer) throw new AdminApiError(101, 'Equipo no encontrado');
      return adminOk(reply, peer);
    });

    adminScope.post('/api/admin/peer/create', async (request, reply) => {
      const body = parseAdmin(peerCreateSchema, request.body);
      const peer = await prisma.peer.create({
        data: {
          peerId: body.id,
          uuid: body.uuid,
          cpu: body.cpu,
          hostname: body.hostname,
          memory: body.memory,
          os: body.os,
          username: body.username,
          version: body.version,
          alias: body.alias,
          groupId: body.group_id ?? null,
        },
      });
      return adminOk(reply, peer, 'Equipo creado correctamente');
    });

    adminScope.post('/api/admin/peer/update', async (request, reply) => {
      const body = parseAdmin(peerUpdateSchema, request.body);
      const existing = await prisma.peer.findUnique({ where: { rowId: body.row_id } });
      if (!existing) throw new AdminApiError(101, 'Equipo no encontrado');

      const updated = await prisma.peer.update({
        where: { rowId: body.row_id },
        data: {
          ...(body.id !== undefined ? { peerId: body.id } : {}),
          ...(body.uuid !== undefined ? { uuid: body.uuid } : {}),
          ...(body.hostname !== undefined ? { hostname: body.hostname } : {}),
          ...(body.alias !== undefined ? { alias: body.alias } : {}),
          ...(body.group_id !== undefined ? { groupId: body.group_id } : {}),
        },
      });
      return adminOk(reply, updated, 'Equipo actualizado correctamente');
    });

    adminScope.post('/api/admin/peer/delete', async (request, reply) => {
      const body = parseAdmin(rowIdSchema, request.body);
      const existing = await prisma.peer.findUnique({ where: { rowId: body.row_id } });
      if (!existing) throw new AdminApiError(101, 'Equipo no encontrado');

      await prisma.$transaction(async (tx) => {
        await tx.peer.delete({ where: { rowId: body.row_id } });
        if (existing.uuid) {
          await tx.userToken.deleteMany({ where: { deviceUuid: existing.uuid } });
        }
      });

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_DELETE_PEER',
        targetType: 'Peer',
        targetId: body.row_id,
        ip: request.ip,
      });

      return adminOk(reply, null, 'Equipo eliminado correctamente');
    });

    adminScope.post('/api/admin/peer/batchDelete', async (request, reply) => {
      const body = parseAdmin(batchRowIdsSchema, request.body);
      const peers = await prisma.peer.findMany({
        where: { rowId: { in: body.row_ids } },
        select: { uuid: true },
      });
      const uuids = peers.map((p) => p.uuid).filter(Boolean);

      await prisma.$transaction(async (tx) => {
        await tx.peer.deleteMany({ where: { rowId: { in: body.row_ids } } });
        if (uuids.length > 0) {
          await tx.userToken.deleteMany({ where: { deviceUuid: { in: uuids } } });
        }
      });

      return adminOk(reply, null, 'Equipos eliminados correctamente');
    });
  });
}
