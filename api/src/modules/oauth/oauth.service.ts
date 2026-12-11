import crypto from 'node:crypto';
import type { OauthProvider } from '@prisma/client';
import { env } from '../../config/env.js';
import { cache } from '../../lib/cache.js';
import { generateOpaqueToken, hashPassword } from '../../lib/crypto.js';
import { prisma } from '../../lib/prisma.js';

export interface OauthUserProfile {
  openId: string;
  name: string;
  email: string;
  avatarUrl: string;
}

export interface OauthCacheItem {
  op: string;
  action: 'login' | 'bind';
  verifier: string;
  nonce: string;
  deviceId: string;
  deviceUuid: string;
  deviceType: string;
  platform: string;
  userId: number;
  oauthUser?: OauthUserProfile;
}

interface OidcMetadata {
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
}

const OAUTH_CACHE_TTL = 300; // 5 minutos

function oauthCacheKey(state: string): string {
  return `oauth:state:${state}`;
}

export function getOauthCache(state: string): OauthCacheItem | null {
  return cache.get<OauthCacheItem>(oauthCacheKey(state));
}

export function setOauthCache(state: string, item: OauthCacheItem, ttl = OAUTH_CACHE_TTL): void {
  cache.set(oauthCacheKey(state), item, ttl);
}

export function deleteOauthCache(state: string): void {
  cache.delete(oauthCacheKey(state));
}

export function computePkceChallenge(verifier: string, method: string): string {
  if (method === 'plain') return verifier;
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

async function resolveEndpoints(provider: OauthProvider): Promise<OidcMetadata> {
  if (provider.oauthType === 'github') {
    return {
      authorization_endpoint: 'https://github.com/login/oauth/authorize',
      token_endpoint: 'https://github.com/login/oauth/access_token',
      userinfo_endpoint: 'https://api.github.com/user',
    };
  }
  if (provider.oauthType === 'linuxdo') {
    return {
      authorization_endpoint: 'https://connect.linux.do/oauth2/authorize',
      token_endpoint: 'https://connect.linux.do/oauth2/token',
      userinfo_endpoint: 'https://connect.linux.do/api/user',
    };
  }

  const issuer =
    provider.oauthType === 'google' ? 'https://accounts.google.com' : provider.issuer.replace(/\/$/, '');
  if (!issuer) {
    throw new Error('El proveedor OIDC no tiene Issuer configurado');
  }

  const res = await fetch(`${issuer}/.well-known/openid-configuration`);
  if (!res.ok) {
    throw new Error(`No se pudo obtener la configuración OIDC de ${issuer}`);
  }
  return (await res.json()) as OidcMetadata;
}

export async function beginOauthFlow(op: string): Promise<{
  provider: OauthProvider;
  state: string;
  verifier: string;
  nonce: string;
  url: string;
}> {
  const provider = await prisma.oauthProvider.findUnique({ where: { op } });
  if (!provider) {
    throw new Error(`Proveedor OAuth '${op}' no encontrado`);
  }

  const state = generateOpaqueToken(24);
  const nonce = generateOpaqueToken(16);
  const verifier = provider.pkceEnable ? generateOpaqueToken(32) : '';

  if (provider.oauthType === 'webauth') {
    return {
      provider,
      state,
      verifier,
      nonce,
      url: `${env.RUSTDESK_API_SERVER.replace(/\/$/, '')}/_admin/#/oauth/${state}`,
    };
  }

  const endpoints = await resolveEndpoints(provider);
  const redirectUri = `${env.RUSTDESK_API_SERVER.replace(/\/$/, '')}/api/oidc/callback`;
  const scopes = provider.scopes
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');

  const params = new URLSearchParams({
    client_id: provider.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes || 'openid profile email',
    state,
    nonce,
  });

  if (provider.pkceEnable && verifier) {
    const method = provider.pkceMethod === 'plain' ? 'plain' : 'S256';
    params.set('code_challenge', computePkceChallenge(verifier, method));
    params.set('code_challenge_method', method);
  }

  return {
    provider,
    state,
    verifier,
    nonce,
    url: `${endpoints.authorization_endpoint}?${params.toString()}`,
  };
}

export async function exchangeOauthCallback(
  op: string,
  code: string,
  verifier: string,
): Promise<OauthUserProfile> {
  const provider = await prisma.oauthProvider.findUnique({ where: { op } });
  if (!provider) {
    throw new Error('Proveedor OAuth no encontrado');
  }

  const endpoints = await resolveEndpoints(provider);
  const redirectUri = `${env.RUSTDESK_API_SERVER.replace(/\/$/, '')}/api/oidc/callback`;

  const tokenParams = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: provider.clientId,
    client_secret: provider.clientSecret,
  });
  if (provider.pkceEnable && verifier) {
    tokenParams.set('code_verifier', verifier);
  }

  const tokenRes = await fetch(endpoints.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: tokenParams.toString(),
  });

  if (!tokenRes.ok) {
    throw new Error('Error al intercambiar el código OAuth por el token de acceso');
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('El proveedor OAuth no devolvió access_token');
  }

  const userRes = await fetch(endpoints.userinfo_endpoint, {
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: 'application/json',
      'User-Agent': 'RustDesk-API-Server',
    },
  });

  if (!userRes.ok) {
    throw new Error('No se pudo obtener la información del usuario OAuth');
  }

  const raw = (await userRes.json()) as Record<string, unknown>;

  if (provider.oauthType === 'github') {
    let email = typeof raw.email === 'string' ? raw.email : '';
    if (!email) {
      const emailsRes = await fetch('https://api.github.com/user/emails', {
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          Accept: 'application/json',
          'User-Agent': 'RustDesk-API-Server',
        },
      });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as Array<{
          email: string;
          primary: boolean;
          verified: boolean;
        }>;
        const primary = emails.find((e) => e.primary && e.verified);
        if (primary) email = primary.email;
      }
    }
    return {
      openId: String(raw.id ?? ''),
      name: String(raw.name || raw.login || ''),
      email,
      avatarUrl: String(raw.avatar_url ?? ''),
    };
  }

  return {
    openId: String(raw.sub ?? raw.id ?? ''),
    name: String(raw.name || raw.preferred_username || raw.username || ''),
    email: String(raw.email ?? ''),
    avatarUrl: String(raw.picture ?? raw.avatar_url ?? ''),
  };
}

export async function findOrRegisterOauthUser(op: string, profile: OauthUserProfile) {
  const existingLink = await prisma.userThird.findUnique({
    where: { op_openId: { op, openId: profile.openId } },
    include: { user: true },
  });
  if (existingLink) {
    return existingLink.user;
  }

  const provider = await prisma.oauthProvider.findUnique({ where: { op } });
  if (!provider || !provider.autoRegister) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    // Si hay email verificado y coincide con un usuario existente, vincular
    if (profile.email) {
      const byEmail = await tx.user.findUnique({
        where: { email: profile.email.toLowerCase() },
      });
      if (byEmail) {
        await tx.userThird.create({
          data: {
            userId: byEmail.id,
            openId: profile.openId,
            name: profile.name,
            email: profile.email.toLowerCase(),
            avatarUrl: profile.avatarUrl,
            oauthType: provider.oauthType,
            op,
          },
        });
        return byEmail;
      }
    }

    // Generar username único
    const base = (profile.name || `user_${profile.openId}`).toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 24) || 'oauth_user';
    let username = base;
    let suffix = 1;
    while (await tx.user.findUnique({ where: { username } })) {
      username = `${base.slice(0, 20)}_${suffix++}`;
    }

    const randomSecret = await hashPassword(generateOpaqueToken(32));
    const user = await tx.user.create({
      data: {
        username,
        email: profile.email ? profile.email.toLowerCase() : null,
        passwordHash: randomSecret,
        nickname: profile.name || username,
        avatar: profile.avatarUrl,
        groupId: 1,
        isAdmin: false,
        status: 1,
      },
    });

    await tx.userThird.create({
      data: {
        userId: user.id,
        openId: profile.openId,
        name: profile.name,
        email: profile.email ? profile.email.toLowerCase() : '',
        avatarUrl: profile.avatarUrl,
        oauthType: provider.oauthType,
        op,
      },
    });

    return user;
  });
}
