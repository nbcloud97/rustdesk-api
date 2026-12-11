import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { RustDeskApiError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseRustDesk } from '../../lib/validate.js';
import { rustAuth } from '../../middlewares/auth.js';
import {
  checkGuid,
  composeGuid,
  formatAddressBookForRustDesk,
  formatTagForRustDesk,
  getUserMaxRule,
  platformFromOs,
  RULE_FULL_CONTROL,
  RULE_READ,
  RULE_READ_WRITE,
  RULE_TYPE_GROUP,
  RULE_TYPE_PERSONAL,
  toDbCollectionId,
} from './address-book.service.js';

const legacyUpAbSchema = z.object({
  data: z.string(),
});

const legacyDataSchema = z.object({
  peers: z
    .array(
      z.object({
        id: z.string().min(1),
        username: z.string().optional().default(''),
        password: z.string().optional().default(''),
        hostname: z.string().optional().default(''),
        alias: z.string().optional().default(''),
        platform: z.string().optional().default(''),
        tags: z.array(z.string()).optional().default([]),
        hash: z.string().optional().default(''),
        forceAlwaysRelay: z.boolean().optional().default(false),
        rdpPort: z.string().optional().default(''),
        rdpUsername: z.string().optional().default(''),
        online: z.boolean().optional().default(false),
        loginName: z.string().optional().default(''),
        sameServer: z.boolean().optional().default(false),
      }),
    )
    .optional()
    .default([]),
  tags: z.array(z.string()).optional().default([]),
  tag_colors: z.string().optional().default('{}'),
});

const peerAddSchema = z.object({
  id: z.string().trim().min(1),
  username: z.string().optional().default(''),
  password: z.string().optional().default(''),
  hostname: z.string().optional().default(''),
  alias: z.string().optional().default(''),
  platform: z.string().optional().default(''),
  tags: z.array(z.string()).optional().default([]),
  hash: z.string().optional().default(''),
  forceAlwaysRelay: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
  rdpPort: z.string().optional().default(''),
  rdpUsername: z.string().optional().default(''),
  loginName: z.string().optional().default(''),
  sameServer: z.boolean().optional().default(false),
});

const peerUpdateSchema = z.object({
  id: z.string().trim().min(1),
  password: z.string().optional(),
  hash: z.string().optional(),
  alias: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const tagAddSchema = z.object({
  name: z.string().trim().min(1).max(100),
  color: z.coerce.number().int().nonnegative().default(4278190080),
});

const tagRenameSchema = z.object({
  old: z.string().trim().min(1),
  new: z.string().trim().min(1).max(100),
});

const tagColorSchema = z.object({
  name: z.string().trim().min(1),
  color: z.coerce.number().int().nonnegative(),
});

async function requireGuidPermission(
  currentUser: NonNullable<Parameters<typeof checkGuid>[0]>,
  guid: string,
  minRule: number,
) {
  const parsed = await checkGuid(currentUser, guid);
  if (!parsed) {
    throw new RustDeskApiError(400, 'GUID de libreta inválido');
  }
  const maxRule = await getUserMaxRule(currentUser, parsed.uid, parsed.cid);
  if (maxRule < minRule) {
    throw new RustDeskApiError(400, 'Permiso denegado');
  }
  return parsed;
}

export async function addressBookRustDeskRoutes(app: FastifyInstance) {
  app.register(async (abScope) => {
    abScope.addHook('preHandler', rustAuth);

    // ==========================================================================
    // LEGACY /api/ab
    // ==========================================================================
    abScope.get('/api/ab', async (request) => {
      const user = request.currentUser!;
      const [peers, tags] = await Promise.all([
        prisma.addressBook.findMany({
          where: { userId: user.id, collectionId: null },
          take: 1000,
          orderBy: { rowId: 'asc' },
        }),
        prisma.tag.findMany({
          where: { userId: user.id, collectionId: null },
          orderBy: { name: 'asc' },
        }),
      ]);

      const tagColors: Record<string, number> = {};
      for (const t of tags) {
        tagColors[t.name] = Number(t.color);
      }

      const payload = {
        peers: peers.map(formatAddressBookForRustDesk),
        tags: tags.map((t) => t.name),
        tag_colors: JSON.stringify(tagColors),
      };

      return { data: JSON.stringify(payload) };
    });

    abScope.post('/api/ab', async (request) => {
      const user = request.currentUser!;
      const body = parseRustDesk(legacyUpAbSchema, request.body);

      let rawObj: unknown;
      try {
        rawObj = JSON.parse(body.data);
      } catch {
        throw new RustDeskApiError(400, 'JSON inválido en campo data');
      }

      const parsedData = parseRustDesk(legacyDataSchema, rawObj);

      let tagColorsMap: Record<string, number> = {};
      if (parsedData.tag_colors) {
        try {
          tagColorsMap = JSON.parse(parsedData.tag_colors) as Record<string, number>;
        } catch {
          tagColorsMap = {};
        }
      }

      await prisma.$transaction(async (tx) => {
        const existingPeers = await tx.addressBook.findMany({
          where: { userId: user.id, collectionId: null },
        });
        const existingByPeerId = new Map(existingPeers.map((p) => [p.peerId, p]));
        const incomingIds = new Set(parsedData.peers.map((p) => p.id));

        // Eliminar los que ya no vienen
        const toDelete = existingPeers.filter((p) => !incomingIds.has(p.peerId)).map((p) => p.rowId);
        if (toDelete.length > 0) {
          await tx.addressBook.deleteMany({ where: { rowId: { in: toDelete } } });
        }

        // Crear o actualizar
        for (const p of parsedData.peers) {
          let platform = p.platform;
          let username = p.username;
          let hostname = p.hostname;

          if (!platform || !username || !hostname) {
            const peerInfo = await tx.peer.findFirst({ where: { peerId: p.id } });
            if (peerInfo) {
              if (!platform) platform = platformFromOs(peerInfo.os);
              if (!username) username = peerInfo.username;
              if (!hostname) hostname = peerInfo.hostname;
            }
          }

          const existing = existingByPeerId.get(p.id);
          if (existing) {
            await tx.addressBook.update({
              where: { rowId: existing.rowId },
              data: {
                username,
                password: p.password,
                hostname,
                alias: p.alias,
                platform,
                tags: p.tags,
                hash: p.hash,
                forceAlwaysRelay: p.forceAlwaysRelay,
                rdpPort: p.rdpPort,
                rdpUsername: p.rdpUsername,
                online: p.online,
                loginName: p.loginName,
                sameServer: p.sameServer,
              },
            });
          } else {
            await tx.addressBook.create({
              data: {
                peerId: p.id,
                userId: user.id,
                collectionId: null,
                username,
                password: p.password,
                hostname,
                alias: p.alias,
                platform,
                tags: p.tags,
                hash: p.hash,
                forceAlwaysRelay: p.forceAlwaysRelay,
                rdpPort: p.rdpPort,
                rdpUsername: p.rdpUsername,
                online: p.online,
                loginName: p.loginName,
                sameServer: p.sameServer,
              },
            });
          }
        }

        // Sincronizar tags personales
        const existingTags = await tx.tag.findMany({
          where: { userId: user.id, collectionId: null },
        });
        const existingTagsMap = new Map(existingTags.map((t) => [t.name, t]));
        const incomingTagNames = new Set(parsedData.tags);

        const tagsToDelete = existingTags
          .filter((t) => !incomingTagNames.has(t.name))
          .map((t) => t.id);
        if (tagsToDelete.length > 0) {
          await tx.tag.deleteMany({ where: { id: { in: tagsToDelete } } });
        }

        for (const tagName of parsedData.tags) {
          const color = BigInt(tagColorsMap[tagName] ?? 4278190080);
          const ex = existingTagsMap.get(tagName);
          if (ex) {
            if (ex.color !== color) {
              await tx.tag.update({ where: { id: ex.id }, data: { color } });
            }
          } else {
            await tx.tag.create({
              data: { name: tagName, color, userId: user.id, collectionId: null },
            });
          }
        }
      });

      return null;
    });

    // ==========================================================================
    // LIBRETAS PERSONALES Y COMPARTIDAS (/api/ab/*)
    // ==========================================================================
    abScope.post('/api/ab/personal', async (request) => {
      if (!env.RUSTDESK_PERSONAL_AB) return null;
      const u = request.currentUser!;
      return {
        guid: composeGuid(u.groupId, u.id, 0),
        name: u.username,
        rule: RULE_FULL_CONTROL,
      };
    });

    abScope.post('/api/ab/settings', async () => {
      return { max_peer_one_ab: 0 };
    });

    abScope.post('/api/ab/shared/profiles', async (request) => {
      const u = request.currentUser!;

      const [ownCollections, rules] = await Promise.all([
        prisma.addressBookCollection.findMany({ where: { userId: u.id } }),
        prisma.addressBookCollectionRule.findMany({
          where: {
            rule: { gt: 0 },
            OR: [
              { type: RULE_TYPE_PERSONAL, toId: u.id },
              { type: RULE_TYPE_GROUP, toId: u.groupId },
            ],
          },
          include: {
            collection: {
              include: { user: { select: { id: true, username: true, groupId: true } } },
            },
          },
        }),
      ]);

      const profilesMap = new Map<
        number,
        { guid: string; name: string; owner: string; note: string; rule: number }
      >();

      for (const col of ownCollections) {
        profilesMap.set(col.id, {
          guid: composeGuid(u.groupId, u.id, col.id),
          name: col.name,
          owner: u.username,
          note: '',
          rule: RULE_FULL_CONTROL,
        });
      }

      for (const r of rules) {
        const col = r.collection;
        if (!col) continue;
        const current = profilesMap.get(col.id);
        if (current) {
          if (r.rule > current.rule) current.rule = r.rule;
        } else {
          profilesMap.set(col.id, {
            guid: composeGuid(col.user.groupId, col.userId, col.id),
            name: col.name,
            owner: col.user.username,
            note: '',
            rule: r.rule,
          });
        }
      }

      return {
        total: profilesMap.size,
        data: Array.from(profilesMap.values()),
      };
    });

    abScope.post('/api/ab/peers', async (request) => {
      const { ab } = parseRustDesk(z.object({ ab: z.string().min(1) }), request.query);
      const parsed = await requireGuidPermission(request.currentUser!, ab, RULE_READ);

      const list = await prisma.addressBook.findMany({
        where: { userId: parsed.uid, collectionId: toDbCollectionId(parsed.cid) },
        take: 1000,
        orderBy: { rowId: 'asc' },
      });

      return {
        total: list.length,
        data: list.map(formatAddressBookForRustDesk),
        licensed_devices: 99999,
      };
    });

    abScope.post('/api/ab/peer/add/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_READ_WRITE);
      const body = parseRustDesk(peerAddSchema, request.body);

      const dbCid = toDbCollectionId(parsed.cid);
      const exists = await prisma.addressBook.findFirst({
        where: { userId: parsed.uid, collectionId: dbCid, peerId: body.id },
      });
      if (exists) {
        throw new RustDeskApiError(400, 'El equipo ya existe en esta libreta');
      }

      let platform = body.platform;
      let username = body.username;
      let hostname = body.hostname;
      if (!platform || !username || !hostname) {
        const peer = await prisma.peer.findFirst({ where: { peerId: body.id } });
        if (peer) {
          if (!platform) platform = platformFromOs(peer.os);
          if (!username) username = peer.username;
          if (!hostname) hostname = peer.hostname;
        }
      }

      await prisma.addressBook.create({
        data: {
          peerId: body.id,
          userId: parsed.uid,
          collectionId: dbCid,
          username,
          password: body.password,
          hostname,
          alias: body.alias,
          platform,
          tags: body.tags,
          hash: body.hash,
          forceAlwaysRelay: body.forceAlwaysRelay,
          rdpPort: body.rdpPort,
          rdpUsername: body.rdpUsername,
          loginName: body.loginName,
          sameServer: body.sameServer,
        },
      });

      return '';
    });

    abScope.delete('/api/ab/peer/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_FULL_CONTROL);
      const peerIds = parseRustDesk(z.array(z.string().min(1)).min(1), request.body);

      await prisma.addressBook.deleteMany({
        where: {
          userId: parsed.uid,
          collectionId: toDbCollectionId(parsed.cid),
          peerId: { in: peerIds },
        },
      });

      return '';
    });

    abScope.put('/api/ab/peer/update/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_READ_WRITE);
      const body = parseRustDesk(peerUpdateSchema, request.body);

      const existing = await prisma.addressBook.findFirst({
        where: {
          userId: parsed.uid,
          collectionId: toDbCollectionId(parsed.cid),
          peerId: body.id,
        },
      });
      if (!existing) {
        throw new RustDeskApiError(400, 'Equipo no encontrado en la libreta');
      }

      await prisma.addressBook.update({
        where: { rowId: existing.rowId },
        data: {
          ...(body.password !== undefined ? { password: body.password } : {}),
          ...(body.hash !== undefined ? { hash: body.hash } : {}),
          ...(body.alias !== undefined ? { alias: body.alias } : {}),
          ...(body.tags !== undefined ? { tags: body.tags } : {}),
        },
      });

      return '';
    });

    abScope.post('/api/ab/tags/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_READ);

      const tags = await prisma.tag.findMany({
        where: { userId: parsed.uid, collectionId: toDbCollectionId(parsed.cid) },
        orderBy: { name: 'asc' },
      });

      return tags.map(formatTagForRustDesk);
    });

    abScope.post('/api/ab/tag/add/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_READ_WRITE);
      const body = parseRustDesk(tagAddSchema, request.body);

      const dbCid = toDbCollectionId(parsed.cid);
      const exists = await prisma.tag.findFirst({
        where: { userId: parsed.uid, collectionId: dbCid, name: body.name },
      });
      if (exists) {
        throw new RustDeskApiError(400, 'La etiqueta ya existe');
      }

      await prisma.tag.create({
        data: {
          name: body.name,
          color: BigInt(body.color),
          userId: parsed.uid,
          collectionId: dbCid,
        },
      });

      return '';
    });

    abScope.put('/api/ab/tag/rename/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_READ_WRITE);
      const body = parseRustDesk(tagRenameSchema, request.body);

      const dbCid = toDbCollectionId(parsed.cid);
      const oldTag = await prisma.tag.findFirst({
        where: { userId: parsed.uid, collectionId: dbCid, name: body.old },
      });
      if (!oldTag) {
        throw new RustDeskApiError(400, 'La etiqueta original no existe');
      }

      const conflict = await prisma.tag.findFirst({
        where: { userId: parsed.uid, collectionId: dbCid, name: body.new },
      });
      if (conflict) {
        throw new RustDeskApiError(400, 'Ya existe una etiqueta con ese nombre');
      }

      await prisma.tag.update({
        where: { id: oldTag.id },
        data: { name: body.new },
      });

      return '';
    });

    abScope.put('/api/ab/tag/update/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_READ_WRITE);
      const body = parseRustDesk(tagColorSchema, request.body);

      const tag = await prisma.tag.findFirst({
        where: { userId: parsed.uid, collectionId: toDbCollectionId(parsed.cid), name: body.name },
      });
      if (!tag) {
        throw new RustDeskApiError(400, 'Etiqueta no encontrada');
      }

      await prisma.tag.update({
        where: { id: tag.id },
        data: { color: BigInt(body.color) },
      });

      return '';
    });

    abScope.delete('/api/ab/tag/:guid', async (request) => {
      const { guid } = parseRustDesk(z.object({ guid: z.string().min(1) }), request.params);
      const parsed = await requireGuidPermission(request.currentUser!, guid, RULE_FULL_CONTROL);
      const names = parseRustDesk(z.array(z.string().min(1)).min(1), request.body);

      await prisma.tag.deleteMany({
        where: {
          userId: parsed.uid,
          collectionId: toDbCollectionId(parsed.cid),
          name: { in: names },
        },
      });

      return '';
    });
  });
}
