import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AdminApiError, adminOk } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin } from '../../lib/validate.js';
import { adminAuth, requireAdmin } from '../../middlewares/auth.js';

const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(20),
});

const idParamSchema = z.object({ id: z.coerce.number().int().min(1) });

const groupFormSchema = z.object({
  id: z.coerce.number().int().min(1).optional(),
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(100),
  type: z.coerce.number().int().min(1).max(2).default(1),
});

const deviceGroupFormSchema = z.object({
  id: z.coerce.number().int().min(1).optional(),
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(100),
});

export async function groupsRoutes(app: FastifyInstance) {
  app.register(async (adminScope) => {
    adminScope.addHook('preHandler', adminAuth);
    adminScope.addHook('preHandler', requireAdmin);

    // --- Grupos de Usuarios ---
    adminScope.get('/api/admin/group/list', async (request, reply) => {
      const q = parseAdmin(pageQuerySchema, request.query);
      const [total, list] = await Promise.all([
        prisma.group.count(),
        prisma.group.findMany({
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'asc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.get('/api/admin/group/detail/:id', async (request, reply) => {
      const { id } = parseAdmin(idParamSchema, request.params);
      const group = await prisma.group.findUnique({ where: { id } });
      if (!group) throw new AdminApiError(101, 'Grupo no encontrado');
      return adminOk(reply, group);
    });

    adminScope.post('/api/admin/group/create', async (request, reply) => {
      const body = parseAdmin(groupFormSchema, request.body);
      const created = await prisma.group.create({
        data: { name: body.name, type: body.type },
      });
      return adminOk(reply, created, 'Grupo creado correctamente');
    });

    adminScope.post('/api/admin/group/update', async (request, reply) => {
      const body = parseAdmin(groupFormSchema.extend({ id: z.coerce.number().int().min(1) }), request.body);
      const updated = await prisma.group.update({
        where: { id: body.id },
        data: { name: body.name, type: body.type },
      });
      return adminOk(reply, updated, 'Grupo actualizado correctamente');
    });

    adminScope.post('/api/admin/group/delete', async (request, reply) => {
      const { id } = parseAdmin(idParamSchema, request.body);
      const usersInGroup = await prisma.user.count({ where: { groupId: id } });
      if (usersInGroup > 0) {
        throw new AdminApiError(101, 'No se puede eliminar un grupo que tiene usuarios asignados');
      }
      await prisma.group.delete({ where: { id } });
      return adminOk(reply, null, 'Grupo eliminado correctamente');
    });

    // --- Grupos de Dispositivos ---
    adminScope.get('/api/admin/device_group/list', async (request, reply) => {
      const q = parseAdmin(pageQuerySchema, request.query);
      const [total, list] = await Promise.all([
        prisma.deviceGroup.count(),
        prisma.deviceGroup.findMany({
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'asc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.get('/api/admin/device_group/detail/:id', async (request, reply) => {
      const { id } = parseAdmin(idParamSchema, request.params);
      const dg = await prisma.deviceGroup.findUnique({ where: { id } });
      if (!dg) throw new AdminApiError(101, 'Grupo de dispositivos no encontrado');
      return adminOk(reply, dg);
    });

    adminScope.post('/api/admin/device_group/create', async (request, reply) => {
      const body = parseAdmin(deviceGroupFormSchema, request.body);
      const created = await prisma.deviceGroup.create({ data: { name: body.name } });
      return adminOk(reply, created, 'Grupo de dispositivos creado correctamente');
    });

    adminScope.post('/api/admin/device_group/update', async (request, reply) => {
      const body = parseAdmin(
        deviceGroupFormSchema.extend({ id: z.coerce.number().int().min(1) }),
        request.body,
      );
      const updated = await prisma.deviceGroup.update({
        where: { id: body.id },
        data: { name: body.name },
      });
      return adminOk(reply, updated, 'Grupo de dispositivos actualizado correctamente');
    });

    adminScope.post('/api/admin/device_group/delete', async (request, reply) => {
      const { id } = parseAdmin(idParamSchema, request.body);
      await prisma.deviceGroup.delete({ where: { id } });
      return adminOk(reply, null, 'Grupo de dispositivos eliminado correctamente');
    });
  });
}
