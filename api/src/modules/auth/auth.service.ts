import type { User } from '@prisma/client';
import { env } from '../../config/env.js';
import { generateOpaqueToken, hashPassword, hashToken, verifyPassword } from '../../lib/crypto.js';
import { prisma } from '../../lib/prisma.js';
import { authenticateLdap } from '../ldap/ldap.service.js';

export function formatUserPayload(user: User) {
  return {
    name: user.username,
    email: user.email ?? '',
    note: user.remark ?? '',
    is_admin: user.isAdmin,
    status: user.status,
    info: {
      email: user.email ?? '',
      name: user.username,
      note: user.remark ?? '',
    },
  };
}

export function formatAdminLoginPayload(user: User, token: string) {
  return {
    username: user.username,
    email: user.email ?? '',
    avatar: user.avatar ?? '',
    token,
    route_names: user.isAdmin ? ['*'] : ['my'],
    nickname: user.nickname || user.username,
    is_admin: user.isAdmin,
  };
}

export async function createLoginSession(params: {
  user: User;
  client: string;
  deviceId?: string;
  uuid?: string;
  platform?: string;
  ip: string;
  type?: string;
}) {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.TOKEN_EXPIRE_HOURS * 3600 * 1000);

  const userToken = await prisma.userToken.create({
    data: {
      userId: params.user.id,
      tokenHash,
      deviceUuid: params.uuid ?? '',
      deviceId: params.deviceId ?? '',
      clientType: params.client,
      ip: params.ip,
      expiresAt,
    },
  });

  await prisma.loginLog.create({
    data: {
      userId: params.user.id,
      client: params.client,
      deviceId: params.deviceId ?? '',
      uuid: params.uuid ?? '',
      ip: params.ip,
      type: params.type ?? 'account',
      platform: params.platform ?? '',
      userTokenId: userToken.id,
    },
  });

  // Vincular dispositivo si viene uuid
  if (params.uuid) {
    await prisma.peer.updateMany({
      where: { uuid: params.uuid },
      data: { userId: params.user.id },
    });
  }

  return { rawToken, userToken };
}

export async function revokeSession(userId: number, rawToken: string) {
  const tokenHash = hashToken(rawToken);
  const existing = await prisma.userToken.findUnique({ where: { tokenHash } });
  if (!existing || existing.userId !== userId) return;

  await prisma.userToken.delete({ where: { id: existing.id } });

  if (existing.deviceUuid) {
    await prisma.peer.updateMany({
      where: { uuid: existing.deviceUuid, userId },
      data: { userId: null },
    });
  }
}

export async function authenticateUser(username: string, password: string): Promise<{
  user: User | null;
  reason?: string;
}> {
  if (env.LDAP_ENABLE) {
    const ldapUser = await authenticateLdap(username, password);
    if (ldapUser) {
      if (ldapUser.status !== 1) {
        return { user: null, reason: 'El usuario está deshabilitado' };
      }
      return { user: ldapUser };
    }
  }

  const normalized = username.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { username: normalized } });
  if (!user) {
    return { user: null, reason: 'Usuario o contraseña incorrectos' };
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    return { user: null, reason: 'Cuenta bloqueada temporalmente por demasiados intentos fallidos' };
  }

  if (user.status !== 1) {
    return { user: null, reason: 'El usuario está deshabilitado' };
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    const newFailed = user.failedLoginCount + 1;
    const shouldLock = newFailed >= 5;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: newFailed,
        lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
      },
    });
    return { user: null, reason: 'Usuario o contraseña incorrectos' };
  }

  if (user.failedLoginCount > 0 || user.lockedUntil) {
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
  }

  return { user };
}

export async function changeUserPassword(userId: number, newPassword: string): Promise<void> {
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
    }),
    // Revocar todas las sesiones activas por seguridad
    prisma.userToken.deleteMany({
      where: { userId },
    }),
  ]);
}
