import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAdminAudit } from '../../lib/audit-helper.js';
import { hashPassword } from '../../lib/crypto.js';
import { AdminApiError, adminOk } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin } from '../../lib/validate.js';
import { adminAuth, requireAdmin } from '../../middlewares/auth.js';
import { changeUserPassword } from '../auth/auth.service.js';

const userListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(20),
  username: z.string().trim().optional().default(''),
});

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, 'El usuario debe tener al menos 2 caracteres')
    .max(32)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Solo se permiten letras, números, guiones y puntos'),
  email: z.string().trim().email('Correo inválido').optional().or(z.literal('')),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(64),
  nickname: z.string().trim().max(100).optional().default(''),
  avatar: z.string().trim().max(255).optional().default(''),
  group_id: z.coerce.number().int().min(1).default(1),
  is_admin: z.boolean().default(false),
  status: z.coerce.number().int().min(1).max(2).default(1),
  remark: z.string().trim().max(255).optional().default(''),
});

const updateUserSchema = z.object({
  id: z.coerce.number().int().min(1),
  username: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[a-zA-Z0-9_.-]+$/)
    .optional(),
  email: z.string().trim().email('Correo inválido').optional().or(z.literal('')),
  nickname: z.string().trim().max(100).optional(),
  avatar: z.string().trim().max(255).optional(),
  group_id: z.coerce.number().int().min(1).optional(),
  is_admin: z.boolean().optional(),
  status: z.coerce.number().int().min(1).max(2).optional(),
  remark: z.string().trim().max(255).optional(),
});

const idBodySchema = z.object({
  id: z.coerce.number().int().min(1),
});

const changePwdSchema = z.object({
  id: z.coerce.number().int().min(1),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(64),
});

const tokenListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(20),
  user_id: z.coerce.number().int().optional(),
});

const batchIdsSchema = z.object({
  ids: z.array(z.coerce.number().int().min(1)).min(1),
});

const userSelectSafe = {
  id: true,
  username: true,
  email: true,
  nickname: true,
  avatar: true,
  groupId: true,
  isAdmin: true,
  status: true,
  remark: true,
  createdAt: true,
  updatedAt: true,
};

export async function usersRoutes(app: FastifyInstance) {
  // Ruta para selectores en el panel: protegida según rol
  app.post('/api/admin/user/groupUsers', { preHandler: [adminAuth] }, async (request, reply) => {
    const current = request.currentUser!;
    if (current.isAdmin) {
      const [groups, users] = await Promise.all([
        prisma.group.findMany({ orderBy: { id: 'asc' } }),
        prisma.user.findMany({ select: userSelectSafe, orderBy: { id: 'asc' } }),
      ]);
      return adminOk(reply, { groups, users });
    }

    const [groups, users] = await Promise.all([
      prisma.group.findMany({ where: { id: current.groupId } }),
      prisma.user.findMany({
        where: { groupId: current.groupId },
        select: { id: true, username: true, nickname: true, groupId: true },
      }),
    ]);
    return adminOk(reply, { groups, users });
  });

  // Rutas exclusivas de administrador
  app.register(async (adminScope) => {
    adminScope.addHook('preHandler', adminAuth);
    adminScope.addHook('preHandler', requireAdmin);

    adminScope.get('/api/admin/user/list', async (request, reply) => {
      const q = parseAdmin(userListQuerySchema, request.query);
      const where = q.username
        ? { username: { contains: q.username.toLowerCase(), mode: 'insensitive' as const } }
        : {};

      const [total, list] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          select: userSelectSafe,
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);

      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.get('/api/admin/user/detail/:id', async (request, reply) => {
      const params = parseAdmin(idBodySchema, request.params);
      const user = await prisma.user.findUnique({
        where: { id: params.id },
        select: userSelectSafe,
      });
      if (!user) throw new AdminApiError(101, 'Usuario no encontrado');
      return adminOk(reply, user);
    });

    adminScope.post('/api/admin/user/create', async (request, reply) => {
      const body = parseAdmin(createUserSchema, request.body);
      const username = body.username.toLowerCase();

      const existing = await prisma.user.findUnique({ where: { username } });
      if (existing) throw new AdminApiError(101, 'El nombre de usuario ya existe');

      if (body.email) {
        const existingEmail = await prisma.user.findUnique({ where: { email: body.email } });
        if (existingEmail) throw new AdminApiError(101, 'El correo electrónico ya está en uso');
      }

      const group = await prisma.group.findUnique({ where: { id: body.group_id } });
      if (!group) throw new AdminApiError(101, 'El grupo seleccionado no existe');

      const passwordHash = await hashPassword(body.password);
      const created = await prisma.user.create({
        data: {
          username,
          email: body.email || null,
          passwordHash,
          nickname: body.nickname || username,
          avatar: body.avatar,
          groupId: body.group_id,
          isAdmin: body.is_admin,
          status: body.status,
          remark: body.remark,
        },
        select: userSelectSafe,
      });

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_CREATE_USER',
        targetType: 'User',
        targetId: created.id,
        details: { username: created.username, isAdmin: created.isAdmin },
        ip: request.ip,
      });

      return adminOk(reply, created, 'Usuario creado correctamente');
    });

    adminScope.post('/api/admin/user/update', async (request, reply) => {
      const body = parseAdmin(updateUserSchema, request.body);
      const target = await prisma.user.findUnique({ where: { id: body.id } });
      if (!target) throw new AdminApiError(101, 'Usuario no encontrado');

      // Protección del último administrador
      if (target.isAdmin) {
        const demoting = body.is_admin === false;
        const disabling = body.status === 2;
        if (demoting || disabling) {
          const adminCount = await prisma.user.count({ where: { isAdmin: true, status: 1 } });
          if (adminCount <= 1) {
            throw new AdminApiError(
              101,
              'No se puede degradar ni deshabilitar al único administrador activo del sistema',
            );
          }
        }
      }

      const updated = await prisma.user.update({
        where: { id: body.id },
        data: {
          ...(body.username ? { username: body.username.toLowerCase() } : {}),
          ...(body.email !== undefined ? { email: body.email || null } : {}),
          ...(body.nickname !== undefined ? { nickname: body.nickname } : {}),
          ...(body.avatar !== undefined ? { avatar: body.avatar } : {}),
          ...(body.group_id !== undefined ? { groupId: body.group_id } : {}),
          ...(body.is_admin !== undefined ? { isAdmin: body.is_admin } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.remark !== undefined ? { remark: body.remark } : {}),
        },
        select: userSelectSafe,
      });

      // Si se deshabilita el usuario, revocar sus tokens inmediatamente
      if (body.status === 2) {
        await prisma.userToken.deleteMany({ where: { userId: body.id } });
      }

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_UPDATE_USER',
        targetType: 'User',
        targetId: updated.id,
        ip: request.ip,
      });

      return adminOk(reply, updated, 'Usuario actualizado correctamente');
    });

    adminScope.post('/api/admin/user/delete', async (request, reply) => {
      const body = parseAdmin(idBodySchema, request.body);
      const target = await prisma.user.findUnique({ where: { id: body.id } });
      if (!target) throw new AdminApiError(101, 'Usuario no encontrado');

      if (target.isAdmin) {
        const adminCount = await prisma.user.count({ where: { isAdmin: true } });
        if (adminCount <= 1) {
          throw new AdminApiError(101, 'No se puede eliminar al último administrador del sistema');
        }
      }

      await prisma.user.delete({ where: { id: body.id } });

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_DELETE_USER',
        targetType: 'User',
        targetId: body.id,
        details: { username: target.username },
        ip: request.ip,
      });

      return adminOk(reply, null, 'Usuario eliminado correctamente');
    });

    adminScope.post('/api/admin/user/changePwd', async (request, reply) => {
      const body = parseAdmin(changePwdSchema, request.body);
      const target = await prisma.user.findUnique({ where: { id: body.id } });
      if (!target) throw new AdminApiError(101, 'Usuario no encontrado');

      await changeUserPassword(body.id, body.password);

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_RESET_USER_PASSWORD',
        targetType: 'User',
        targetId: body.id,
        ip: request.ip,
      });

      return adminOk(reply, null, 'Contraseña restablecida y sesiones revocadas');
    });

    // Gestión de tokens activos
    adminScope.get('/api/admin/user_token/list', async (request, reply) => {
      const q = parseAdmin(tokenListQuerySchema, request.query);
      const where = q.user_id ? { userId: q.user_id } : {};

      const [total, list] = await Promise.all([
        prisma.userToken.count({ where }),
        prisma.userToken.findMany({
          where,
          select: {
            id: true,
            userId: true,
            deviceUuid: true,
            deviceId: true,
            clientType: true,
            ip: true,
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

    adminScope.post('/api/admin/user_token/delete', async (request, reply) => {
      const body = parseAdmin(idBodySchema, request.body);
      await prisma.userToken.deleteMany({ where: { id: body.id } });
      return adminOk(reply, null, 'Sesión revocada correctamente');
    });

    adminScope.post('/api/admin/user_token/batchDelete', async (request, reply) => {
      const body = parseAdmin(batchIdsSchema, request.body);
      await prisma.userToken.deleteMany({ where: { id: { in: body.ids } } });
      return adminOk(reply, null, 'Sesiones revocadas correctamente');
    });
  });
}
