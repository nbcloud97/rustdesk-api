import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { generateOpaqueToken, hashToken } from '../../lib/crypto.js';
import { AdminApiError, adminFail, adminOk } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin } from '../../lib/validate.js';
import { adminAuth, rustAuth } from '../../middlewares/auth.js';

const shareByWebClientSchema = z.object({
  id: z.string().trim().min(1, 'El ID del equipo es obligatorio'),
  password_type: z.enum(['once', 'fixed']),
  password: z.string().min(1, 'La contraseña temporal es obligatoria').max(128),
  expire: z.coerce.number().int().min(0).default(3600),
});

const sharedPeerSchema = z.object({
  share_token: z.string().trim().min(1),
});

export async function webclientRoutes(app: FastifyInstance) {
  if (env.RUSTDESK_WEB_CLIENT) {
    app.post('/api/server-config', { preHandler: [rustAuth] }, async (request, reply) => {
      const entries = await prisma.addressBook.findMany({
        where: { userId: request.currentUser!.id, collectionId: null },
        take: 100,
      });

      const tm = (Date.now() - 24 * 3600 * 1000) * 1_000_000;
      const peers: Record<string, unknown> = {};
      for (const ab of entries) {
        peers[ab.peerId] = {
          'view-style': 'shrink',
          tm,
          info: {
            username: ab.username,
            hostname: ab.hostname,
            platform: ab.platform,
            hash: ab.hash,
          },
        };
      }

      return adminOk(reply, {
        id_server: env.RUSTDESK_ID_SERVER,
        key: env.RUSTDESK_KEY,
        peers,
      });
    });

    app.post('/api/server-config-v2', { preHandler: [rustAuth] }, async (_request, reply) => {
      return adminOk(reply, {
        id_server: env.RUSTDESK_ID_SERVER,
        key: env.RUSTDESK_KEY,
      });
    });

    app.post('/api/shared-peer', async (request, reply) => {
      const parsed = sharedPeerSchema.safeParse(request.body);
      if (!parsed.success) {
        return adminFail(reply, 101, 'Token de compartición inválido');
      }

      const tokenHash = hashToken(parsed.data.share_token);
      const record = await prisma.shareRecord.findUnique({
        where: { shareTokenHash: tokenHash },
      });
      if (!record) {
        return adminFail(reply, 101, 'El enlace compartido no existe');
      }

      if (record.expiresAt && record.expiresAt < new Date()) {
        return adminFail(reply, 101, 'El enlace compartido ha expirado');
      }

      const ab = await prisma.addressBook.findFirst({
        where: { userId: record.userId, peerId: record.peerId },
      });
      if (!ab) {
        return adminFail(reply, 101, 'El equipo compartido ya no está disponible');
      }

      return adminOk(reply, {
        id_server: env.RUSTDESK_ID_SERVER,
        key: env.RUSTDESK_KEY,
        peer: {
          'view-style': 'shrink',
          tm: (Date.now() - 24 * 3600 * 1000) * 1_000_000,
          tmppwd: record.password,
          info: {
            id: ab.peerId,
            username: ab.username,
            hostname: ab.hostname,
            platform: ab.platform,
            hash: ab.hash,
          },
        },
      });
    });
  }

  app.post(
    '/api/admin/address_book/shareByWebClient',
    { preHandler: [adminAuth] },
    async (request, reply) => {
      const body = parseAdmin(shareByWebClientSchema, request.body);
      const uid = request.currentUser!.id;

      const ab = await prisma.addressBook.findFirst({
        where: { userId: uid, peerId: body.id },
      });
      if (!ab) {
        throw new AdminApiError(101, 'El equipo no existe en tu libreta de direcciones');
      }

      const shareToken = generateOpaqueToken(24);
      const shareTokenHash = hashToken(shareToken);
      const expiresAt = body.expire > 0 ? new Date(Date.now() + body.expire * 1000) : null;

      await prisma.shareRecord.create({
        data: {
          userId: uid,
          peerId: body.id,
          shareTokenHash,
          passwordType: body.password_type,
          password: body.password,
          expiresAt,
        },
      });

      return adminOk(reply, { share_token: shareToken }, 'Enlace de compartición generado');
    },
  );
}
