import type { FastifyReply, FastifyRequest } from 'fastify';
import type { User } from '@prisma/client';
import { env } from '../config/env.js';
import { hashToken } from '../lib/crypto.js';
import { AdminApiError, RustDeskApiError } from '../lib/errors.js';
import { loginLimiter } from '../lib/login-limiter.js';
import { prisma } from '../lib/prisma.js';

declare module 'fastify' {
  interface FastifyRequest {
    currentUser?: User;
    rawToken?: string;
    tokenRecordId?: number;
  }
}

async function resolveSession(rawToken: string) {
  const tokenHash = hashToken(rawToken);
  const tokenRecord = await prisma.userToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
    return null;
  }

  // Renovación automática si queda menos de 1/3 del tiempo de expiración
  const totalMs = env.TOKEN_EXPIRE_HOURS * 3600 * 1000;
  const remainingMs = tokenRecord.expiresAt.getTime() - Date.now();
  if (remainingMs < totalMs / 3) {
    const newExpiresAt = new Date(Date.now() + totalMs);
    await prisma.userToken
      .update({
        where: { id: tokenRecord.id },
        data: { expiresAt: newExpiresAt },
      })
      .catch(() => {});
  }

  return tokenRecord;
}

export async function ipBanGuard(request: FastifyRequest, reply: FastifyReply) {
  if (loginLimiter.isBanned(request.ip)) {
    return reply.code(423).send({
      code: 423,
      message: 'Demasiados intentos fallidos. Tu IP ha sido bloqueada temporalmente.',
      data: null,
    });
  }
}

export async function rustAuth(request: FastifyRequest) {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ') || authHeader.length <= 7) {
    throw new RustDeskApiError(401, 'Unauthorized');
  }

  const rawToken = authHeader.slice(7).trim();
  const session = await resolveSession(rawToken);

  if (!session || session.user.status !== 1) {
    throw new RustDeskApiError(401, 'Unauthorized');
  }

  request.currentUser = session.user;
  request.rawToken = rawToken;
  request.tokenRecordId = session.id;
}

export async function adminAuth(request: FastifyRequest) {
  const apiTokenHeader = request.headers['api-token'];
  const authHeader = request.headers.authorization;

  let rawToken = '';
  if (typeof apiTokenHeader === 'string' && apiTokenHeader.trim()) {
    rawToken = apiTokenHeader.trim();
  } else if (authHeader && authHeader.startsWith('Bearer ') && authHeader.length > 7) {
    rawToken = authHeader.slice(7).trim();
  }

  if (!rawToken) {
    throw new AdminApiError(403, 'Debes iniciar sesión para continuar');
  }

  const session = await resolveSession(rawToken);
  if (!session) {
    throw new AdminApiError(403, 'Sesión expirada o inválida. Inicia sesión de nuevo');
  }

  if (session.user.status !== 1) {
    throw new AdminApiError(401, 'Usuario deshabilitado', 401);
  }

  request.currentUser = session.user;
  request.rawToken = rawToken;
  request.tokenRecordId = session.id;
}

export async function requireAdmin(request: FastifyRequest) {
  if (!request.currentUser || !request.currentUser.isAdmin) {
    throw new AdminApiError(403, 'Acceso denegado: se requieren permisos de administrador');
  }
}
