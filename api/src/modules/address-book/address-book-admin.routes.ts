import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AdminApiError, adminOk } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin } from '../../lib/validate.js';
import { adminAuth, requireAdmin } from '../../middlewares/auth.js';
import {
  formatAddressBookForRustDesk,
  formatTagForRustDesk,
  platformFromOs,
  RULE_TYPE_GROUP,
  RULE_TYPE_PERSONAL,
  toDbCollectionId,
} from './address-book.service.js';

const abQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(20),
  user_id: z.coerce.number().int().optional(),
  collection_id: z.coerce.number().int().optional(),
  id: z.string().trim().optional().default(''),
  username: z.string().trim().optional().default(''),
  hostname: z.string().trim().optional().default(''),
});

const abFormSchema = z.object({
  row_id: z.coerce.number().int().min(1).optional(),
  id: z.string().trim().min(1, 'El ID del equipo es obligatorio'),
  username: z.string().optional().default(''),
  password: z.string().optional().default(''),
  hostname: z.string().optional().default(''),
  alias: z.string().optional().default(''),
  platform: z.string().optional().default(''),
  tags: z.array(z.string()).optional().default([]),
  hash: z.string().optional().default(''),
  user_id: z.coerce.number().int().min(1).optional(),
  collection_id: z.coerce.number().int().min(0).default(0),
  forceAlwaysRelay: z.boolean().optional().default(false),
  rdpPort: z.string().optional().default(''),
  rdpUsername: z.string().optional().default(''),
});

const batchCreateFromPeersSchema = z.object({
  user_id: z.coerce.number().int().min(1).optional(),
  collection_id: z.coerce.number().int().min(0).default(0),
  peer_ids: z.array(z.coerce.number().int().min(1)).min(1),
  tags: z.array(z.string()).optional().default([]),
});

const batchUpdateTagsSchema = z.object({
  row_ids: z.array(z.coerce.number().int().min(1)).min(1),
  tags: z.array(z.string()),
});

const tagQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
  user_id: z.coerce.number().int().optional(),
  collection_id: z.coerce.number().int().optional(),
});

const tagFormSchema = z.object({
  id: z.coerce.number().int().min(1).optional(),
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(100),
  color: z.coerce.number().int().nonnegative().default(4278190080),
  user_id: z.coerce.number().int().min(1).optional(),
  collection_id: z.coerce.number().int().min(0).default(0),
});

const collectionFormSchema = z.object({
  id: z.coerce.number().int().min(1).optional(),
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(128),
  user_id: z.coerce.number().int().min(1).optional(),
});

const ruleFormSchema = z.object({
  id: z.coerce.number().int().min(1).optional(),
  user_id: z.coerce.number().int().min(1).optional(),
  collection_id: z.coerce.number().int().min(1),
  rule: z.coerce.number().int().min(1).max(3),
  type: z.coerce.number().int().min(1).max(2),
  to_id: z.coerce.number().int().min(1),
});

async function validateCollectionOwnership(userId: number, collectionId: number) {
  if (collectionId === 0) return;
  const col = await prisma.addressBookCollection.findUnique({ where: { id: collectionId } });
  if (!col || col.userId !== userId) {
    throw new AdminApiError(101, 'La colección no existe o no pertenece al usuario');
  }
}

async function validateRuleInput(ownerId: number, data: z.infer<typeof ruleFormSchema>) {
  await validateCollectionOwnership(ownerId, data.collection_id);
  if (data.type === RULE_TYPE_PERSONAL) {
    if (data.to_id === ownerId) {
      throw new AdminApiError(101, 'No puedes compartir una colección contigo mismo');
    }
    const targetUser = await prisma.user.findUnique({ where: { id: data.to_id } });
    if (!targetUser) throw new AdminApiError(101, 'El usuario destino no existe');
  } else if (data.type === RULE_TYPE_GROUP) {
    const targetGroup = await prisma.group.findUnique({ where: { id: data.to_id } });
    if (!targetGroup) throw new AdminApiError(101, 'El grupo destino no existe');
  }
}

export async function addressBookAdminRoutes(app: FastifyInstance) {
  // ============================================================================
  // RUTAS PERSONALES (/api/admin/my/*)
  // ============================================================================
  app.register(async (myScope) => {
    myScope.addHook('preHandler', adminAuth);

    // --- AddressBook personal ---
    myScope.get('/api/admin/my/address_book/list', async (request, reply) => {
      const q = parseAdmin(abQuerySchema, request.query);
      const uid = request.currentUser!.id;
      const where: Record<string, unknown> = { userId: uid };
      if (q.collection_id !== undefined) where.collectionId = toDbCollectionId(q.collection_id);
      if (q.id) where.peerId = { contains: q.id };
      if (q.username) where.username = { contains: q.username, mode: 'insensitive' };
      if (q.hostname) where.hostname = { contains: q.hostname, mode: 'insensitive' };

      const [total, list] = await Promise.all([
        prisma.addressBook.count({ where }),
        prisma.addressBook.findMany({
          where,
          include: { collection: { select: { id: true, name: true } } },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { rowId: 'desc' },
        }),
      ]);

      return adminOk(reply, {
        page: q.page,
        page_size: q.page_size,
        total,
        list: list.map((item) => ({
          ...formatAddressBookForRustDesk(item),
          collection: item.collection,
        })),
      });
    });

    myScope.post('/api/admin/my/address_book/create', async (request, reply) => {
      const body = parseAdmin(abFormSchema, request.body);
      const uid = request.currentUser!.id;
      await validateCollectionOwnership(uid, body.collection_id);

      const dbCid = toDbCollectionId(body.collection_id);
      const exists = await prisma.addressBook.findFirst({
        where: { userId: uid, collectionId: dbCid, peerId: body.id },
      });
      if (exists) throw new AdminApiError(101, 'El equipo ya existe en esta libreta');

      const created = await prisma.addressBook.create({
        data: {
          peerId: body.id,
          userId: uid,
          collectionId: dbCid,
          username: body.username,
          password: body.password,
          hostname: body.hostname,
          alias: body.alias,
          platform: body.platform,
          tags: body.tags,
          hash: body.hash,
          forceAlwaysRelay: body.forceAlwaysRelay,
          rdpPort: body.rdpPort,
          rdpUsername: body.rdpUsername,
        },
      });
      return adminOk(reply, formatAddressBookForRustDesk(created), 'Registro creado correctamente');
    });

    myScope.post('/api/admin/my/address_book/update', async (request, reply) => {
      const body = parseAdmin(
        abFormSchema.extend({ row_id: z.coerce.number().int().min(1) }),
        request.body,
      );
      const uid = request.currentUser!.id;
      const existing = await prisma.addressBook.findUnique({ where: { rowId: body.row_id } });
      if (!existing || existing.userId !== uid) {
        throw new AdminApiError(101, 'Registro no encontrado');
      }
      await validateCollectionOwnership(uid, body.collection_id);

      const updated = await prisma.addressBook.update({
        where: { rowId: body.row_id },
        data: {
          peerId: body.id,
          collectionId: toDbCollectionId(body.collection_id),
          username: body.username,
          password: body.password,
          hostname: body.hostname,
          alias: body.alias,
          platform: body.platform,
          tags: body.tags,
          hash: body.hash,
          forceAlwaysRelay: body.forceAlwaysRelay,
          rdpPort: body.rdpPort,
          rdpUsername: body.rdpUsername,
        },
      });
      return adminOk(reply, formatAddressBookForRustDesk(updated), 'Registro actualizado correctamente');
    });

    myScope.post('/api/admin/my/address_book/delete', async (request, reply) => {
      const { row_id } = parseAdmin(
        z.object({ row_id: z.coerce.number().int().min(1) }),
        request.body,
      );
      const uid = request.currentUser!.id;
      const deleted = await prisma.addressBook.deleteMany({
        where: { rowId: row_id, userId: uid },
      });
      if (deleted.count === 0) throw new AdminApiError(101, 'Registro no encontrado');
      return adminOk(reply, null, 'Registro eliminado correctamente');
    });

    myScope.post('/api/admin/my/address_book/batchCreateFromPeers', async (request, reply) => {
      const body = parseAdmin(batchCreateFromPeersSchema, request.body);
      const uid = request.currentUser!.id;
      await validateCollectionOwnership(uid, body.collection_id);
      const dbCid = toDbCollectionId(body.collection_id);

      const peers = await prisma.peer.findMany({
        where: { rowId: { in: body.peer_ids }, userId: uid },
      });

      let added = 0;
      for (const p of peers) {
        const exists = await prisma.addressBook.findFirst({
          where: { userId: uid, collectionId: dbCid, peerId: p.peerId },
        });
        if (!exists) {
          await prisma.addressBook.create({
            data: {
              peerId: p.peerId,
              userId: uid,
              collectionId: dbCid,
              username: p.username,
              hostname: p.hostname,
              alias: p.alias,
              platform: platformFromOs(p.os),
              tags: body.tags,
            },
          });
          added++;
        }
      }
      return adminOk(reply, { added }, `Se añadieron ${added} equipos a la libreta`);
    });

    myScope.post('/api/admin/my/address_book/batchUpdateTags', async (request, reply) => {
      const body = parseAdmin(batchUpdateTagsSchema, request.body);
      await prisma.addressBook.updateMany({
        where: { rowId: { in: body.row_ids }, userId: request.currentUser!.id },
        data: { tags: body.tags },
      });
      return adminOk(reply, null, 'Etiquetas actualizadas correctamente');
    });

    // --- Tags personales ---
    myScope.get('/api/admin/my/tag/list', async (request, reply) => {
      const q = parseAdmin(tagQuerySchema, request.query);
      const where: Record<string, unknown> = { userId: request.currentUser!.id };
      if (q.collection_id !== undefined) where.collectionId = toDbCollectionId(q.collection_id);

      const [total, list] = await Promise.all([
        prisma.tag.count({ where }),
        prisma.tag.findMany({
          where,
          include: { collection: { select: { id: true, name: true } } },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);

      return adminOk(reply, {
        page: q.page,
        page_size: q.page_size,
        total,
        list: list.map((t) => ({ ...formatTagForRustDesk(t), collection: t.collection })),
      });
    });

    myScope.post('/api/admin/my/tag/create', async (request, reply) => {
      const body = parseAdmin(tagFormSchema, request.body);
      const uid = request.currentUser!.id;
      await validateCollectionOwnership(uid, body.collection_id);

      const created = await prisma.tag.create({
        data: {
          name: body.name,
          color: BigInt(body.color),
          userId: uid,
          collectionId: toDbCollectionId(body.collection_id),
        },
      });
      return adminOk(reply, formatTagForRustDesk(created), 'Etiqueta creada correctamente');
    });

    myScope.post('/api/admin/my/tag/update', async (request, reply) => {
      const body = parseAdmin(
        tagFormSchema.extend({ id: z.coerce.number().int().min(1) }),
        request.body,
      );
      const uid = request.currentUser!.id;
      const existing = await prisma.tag.findUnique({ where: { id: body.id } });
      if (!existing || existing.userId !== uid) throw new AdminApiError(101, 'Etiqueta no encontrada');
      await validateCollectionOwnership(uid, body.collection_id);

      const updated = await prisma.tag.update({
        where: { id: body.id },
        data: {
          name: body.name,
          color: BigInt(body.color),
          collectionId: toDbCollectionId(body.collection_id),
        },
      });
      return adminOk(reply, formatTagForRustDesk(updated), 'Etiqueta actualizada correctamente');
    });

    myScope.post('/api/admin/my/tag/delete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      const deleted = await prisma.tag.deleteMany({
        where: { id, userId: request.currentUser!.id },
      });
      if (deleted.count === 0) throw new AdminApiError(101, 'Etiqueta no encontrada');
      return adminOk(reply, null, 'Etiqueta eliminada correctamente');
    });

    // --- Colecciones personales ---
    myScope.get('/api/admin/my/address_book_collection/list', async (request, reply) => {
      const q = parseAdmin(tagQuerySchema, request.query);
      const where = { userId: request.currentUser!.id };
      const [total, list] = await Promise.all([
        prisma.addressBookCollection.count({ where }),
        prisma.addressBookCollection.findMany({
          where,
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    myScope.post('/api/admin/my/address_book_collection/create', async (request, reply) => {
      const body = parseAdmin(collectionFormSchema, request.body);
      const created = await prisma.addressBookCollection.create({
        data: { name: body.name, userId: request.currentUser!.id },
      });
      return adminOk(reply, created, 'Colección creada correctamente');
    });

    myScope.post('/api/admin/my/address_book_collection/update', async (request, reply) => {
      const body = parseAdmin(
        collectionFormSchema.extend({ id: z.coerce.number().int().min(1) }),
        request.body,
      );
      const existing = await prisma.addressBookCollection.findUnique({ where: { id: body.id } });
      if (!existing || existing.userId !== request.currentUser!.id) {
        throw new AdminApiError(101, 'Colección no encontrada');
      }
      const updated = await prisma.addressBookCollection.update({
        where: { id: body.id },
        data: { name: body.name },
      });
      return adminOk(reply, updated, 'Colección actualizada correctamente');
    });

    myScope.post('/api/admin/my/address_book_collection/delete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      const deleted = await prisma.addressBookCollection.deleteMany({
        where: { id, userId: request.currentUser!.id },
      });
      if (deleted.count === 0) throw new AdminApiError(101, 'Colección no encontrada');
      return adminOk(reply, null, 'Colección eliminada correctamente');
    });

    // --- Reglas de colecciones personales ---
    myScope.get('/api/admin/my/address_book_collection_rule/list', async (request, reply) => {
      const q = parseAdmin(tagQuerySchema, request.query);
      const where = { userId: request.currentUser!.id };
      const [total, list] = await Promise.all([
        prisma.addressBookCollectionRule.count({ where }),
        prisma.addressBookCollectionRule.findMany({
          where,
          include: { collection: { select: { id: true, name: true } } },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    myScope.post('/api/admin/my/address_book_collection_rule/create', async (request, reply) => {
      const body = parseAdmin(ruleFormSchema, request.body);
      const uid = request.currentUser!.id;
      await validateRuleInput(uid, body);

      const created = await prisma.addressBookCollectionRule.create({
        data: {
          userId: uid,
          collectionId: body.collection_id,
          rule: body.rule,
          type: body.type,
          toId: body.to_id,
        },
      });
      return adminOk(reply, created, 'Regla de compartición creada correctamente');
    });

    myScope.post('/api/admin/my/address_book_collection_rule/update', async (request, reply) => {
      const body = parseAdmin(
        ruleFormSchema.extend({ id: z.coerce.number().int().min(1) }),
        request.body,
      );
      const uid = request.currentUser!.id;
      const existing = await prisma.addressBookCollectionRule.findUnique({ where: { id: body.id } });
      if (!existing || existing.userId !== uid) throw new AdminApiError(101, 'Regla no encontrada');
      await validateRuleInput(uid, body);

      const updated = await prisma.addressBookCollectionRule.update({
        where: { id: body.id },
        data: {
          collectionId: body.collection_id,
          rule: body.rule,
          type: body.type,
          toId: body.to_id,
        },
      });
      return adminOk(reply, updated, 'Regla actualizada correctamente');
    });

    myScope.post('/api/admin/my/address_book_collection_rule/delete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      const deleted = await prisma.addressBookCollectionRule.deleteMany({
        where: { id, userId: request.currentUser!.id },
      });
      if (deleted.count === 0) throw new AdminApiError(101, 'Regla no encontrada');
      return adminOk(reply, null, 'Regla eliminada correctamente');
    });
  });

  // ============================================================================
  // RUTAS GLOBALES DE ADMINISTRACIÓN (adminAuth + requireAdmin)
  // ============================================================================
  app.register(async (adminScope) => {
    adminScope.addHook('preHandler', adminAuth);
    adminScope.addHook('preHandler', requireAdmin);

    adminScope.get('/api/admin/address_book/list', async (request, reply) => {
      const q = parseAdmin(abQuerySchema, request.query);
      const where: Record<string, unknown> = {};
      if (q.user_id) where.userId = q.user_id;
      if (q.collection_id !== undefined) where.collectionId = toDbCollectionId(q.collection_id);
      if (q.id) where.peerId = { contains: q.id };

      const [total, list] = await Promise.all([
        prisma.addressBook.count({ where }),
        prisma.addressBook.findMany({
          where,
          include: { collection: { select: { id: true, name: true } } },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { rowId: 'desc' },
        }),
      ]);

      return adminOk(reply, {
        page: q.page,
        page_size: q.page_size,
        total,
        list: list.map((item) => ({
          ...formatAddressBookForRustDesk(item),
          collection: item.collection,
        })),
      });
    });

    adminScope.post('/api/admin/address_book/delete', async (request, reply) => {
      const { row_id } = parseAdmin(
        z.object({ row_id: z.coerce.number().int().min(1) }),
        request.body,
      );
      await prisma.addressBook.delete({ where: { rowId: row_id } });
      return adminOk(reply, null, 'Registro eliminado correctamente');
    });

    adminScope.get('/api/admin/tag/list', async (request, reply) => {
      const q = parseAdmin(tagQuerySchema, request.query);
      const where: Record<string, unknown> = {};
      if (q.user_id) where.userId = q.user_id;
      if (q.collection_id !== undefined) where.collectionId = toDbCollectionId(q.collection_id);

      const [total, list] = await Promise.all([
        prisma.tag.count({ where }),
        prisma.tag.findMany({
          where,
          include: { collection: { select: { id: true, name: true } } },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);

      return adminOk(reply, {
        page: q.page,
        page_size: q.page_size,
        total,
        list: list.map((t) => ({ ...formatTagForRustDesk(t), collection: t.collection })),
      });
    });

    adminScope.post('/api/admin/tag/delete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      await prisma.tag.delete({ where: { id } });
      return adminOk(reply, null, 'Etiqueta eliminada correctamente');
    });

    adminScope.get('/api/admin/address_book_collection/list', async (request, reply) => {
      const q = parseAdmin(tagQuerySchema, request.query);
      const where = q.user_id ? { userId: q.user_id } : {};
      const [total, list] = await Promise.all([
        prisma.addressBookCollection.count({ where }),
        prisma.addressBookCollection.findMany({
          where,
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.post('/api/admin/address_book_collection/delete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      await prisma.addressBookCollection.delete({ where: { id } });
      return adminOk(reply, null, 'Colección eliminada correctamente');
    });

    adminScope.get('/api/admin/address_book_collection_rule/list', async (request, reply) => {
      const q = parseAdmin(tagQuerySchema, request.query);
      const where = q.user_id ? { userId: q.user_id } : {};
      const [total, list] = await Promise.all([
        prisma.addressBookCollectionRule.count({ where }),
        prisma.addressBookCollectionRule.findMany({
          where,
          include: { collection: { select: { id: true, name: true } } },
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
          orderBy: { id: 'desc' },
        }),
      ]);
      return adminOk(reply, { page: q.page, page_size: q.page_size, total, list });
    });

    adminScope.post('/api/admin/address_book_collection_rule/delete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      await prisma.addressBookCollectionRule.delete({ where: { id } });
      return adminOk(reply, null, 'Regla eliminada correctamente');
    });
  });
}
