import { Client } from 'ldapts';
import type { User } from '@prisma/client';
import { env } from '../../config/env.js';
import { generateOpaqueToken, hashPassword } from '../../lib/crypto.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';

function escapeLdapFilter(value: string): string {
  return value.replace(/[\\*()\0]/g, (ch) => `\\${ch.charCodeAt(0).toString(16).padStart(2, '0')}`);
}

function extractAttr(entry: Record<string, unknown>, attrName: string): string {
  const val = entry[attrName];
  if (Array.isArray(val)) return String(val[0] ?? '');
  if (val !== undefined && val !== null) return String(val);
  return '';
}

function extractMemberOf(entry: Record<string, unknown>): string[] {
  const val = entry.memberOf;
  if (Array.isArray(val)) return val.map((v) => String(v).toLowerCase());
  if (typeof val === 'string') return [val.toLowerCase()];
  return [];
}

export async function authenticateLdap(username: string, password: string): Promise<User | null> {
  if (!env.LDAP_ENABLE || !env.LDAP_URL || !password) {
    return null;
  }

  const client = new Client({
    url: env.LDAP_URL,
    tlsOptions: env.LDAP_URL.startsWith('ldaps://')
      ? { rejectUnauthorized: env.LDAP_TLS_VERIFY }
      : undefined,
  });

  try {
    if (env.LDAP_BIND_DN) {
      await client.bind(env.LDAP_BIND_DN, env.LDAP_BIND_PASSWORD);
    }

    const searchBase = env.LDAP_USER_BASE_DN || env.LDAP_BASE_DN;
    const safeUser = escapeLdapFilter(username.trim());
    const userAttr = env.LDAP_USER_ATTR_USERNAME;
    const filter = `(&${env.LDAP_USER_FILTER}(${userAttr}=${safeUser}))`;

    const { searchEntries } = await client.search(searchBase, {
      scope: 'sub',
      filter,
      attributes: [
        userAttr,
        env.LDAP_USER_ATTR_EMAIL,
        env.LDAP_USER_ATTR_FIRST_NAME,
        env.LDAP_USER_ATTR_LAST_NAME,
        'memberOf',
        'userAccountControl',
      ],
    });

    if (searchEntries.length !== 1) {
      return null;
    }

    const entry = searchEntries[0] as Record<string, unknown> & { dn: string };
    const userDn = entry.dn;

    // Comprobar Active Directory ACCOUNTDISABLE (0x2) si existe userAccountControl
    const uacRaw = extractAttr(entry, 'userAccountControl');
    if (uacRaw) {
      const uac = Number(uacRaw);
      if (Number.isInteger(uac) && (uac & 0x2) !== 0) {
        return null;
      }
    }

    const memberOf = extractMemberOf(entry);
    const isAdmin = env.LDAP_ADMIN_GROUP
      ? memberOf.includes(env.LDAP_ADMIN_GROUP.toLowerCase())
      : false;

    if (!isAdmin && env.LDAP_ALLOW_GROUP) {
      const allowed = memberOf.includes(env.LDAP_ALLOW_GROUP.toLowerCase());
      if (!allowed) return null;
    }

    // Verificar contraseña haciendo bind con el DN del usuario
    const userClient = new Client({
      url: env.LDAP_URL,
      tlsOptions: env.LDAP_URL.startsWith('ldaps://')
        ? { rejectUnauthorized: env.LDAP_TLS_VERIFY }
        : undefined,
    });

    try {
      await userClient.bind(userDn, password);
    } finally {
      await userClient.unbind().catch(() => {});
    }

    const normalizedUsername = extractAttr(entry, userAttr).trim().toLowerCase() || username.trim().toLowerCase();
    const email = extractAttr(entry, env.LDAP_USER_ATTR_EMAIL).trim().toLowerCase();
    const firstName = extractAttr(entry, env.LDAP_USER_ATTR_FIRST_NAME).trim();
    const lastName = extractAttr(entry, env.LDAP_USER_ATTR_LAST_NAME).trim();
    const nickname = [firstName, lastName].filter(Boolean).join(' ') || normalizedUsername;

    const existing = await prisma.user.findUnique({ where: { username: normalizedUsername } });
    if (!existing) {
      const randomHash = await hashPassword(generateOpaqueToken(32));
      return prisma.user.create({
        data: {
          username: normalizedUsername,
          email: email || null,
          passwordHash: randomHash,
          nickname,
          groupId: 1,
          isAdmin,
          status: 1,
        },
      });
    }

    if (env.LDAP_USER_SYNC) {
      return prisma.user.update({
        where: { id: existing.id },
        data: {
          ...(email ? { email } : {}),
          nickname,
          isAdmin,
        },
      });
    }

    return existing;
  } catch (err) {
    logger.warn({ err }, 'Error en autenticación LDAP; se intentará fallback local si aplica');
    return null;
  } finally {
    await client.unbind().catch(() => {});
  }
}
