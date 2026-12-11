import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { generateOpaqueToken, hashPassword, hashToken, verifyPassword } from '../src/lib/crypto.js';
import { LoginLimiter } from '../src/lib/login-limiter.js';
import {
  composeGuid,
  parseGuid,
  platformFromOs,
} from '../src/modules/address-book/address-book.service.js';
import {
  computePkceChallenge,
  deleteOauthCache,
  getOauthCache,
  setOauthCache,
} from '../src/modules/oauth/oauth.service.js';

describe('Criptografía (Argon2id y Tokens)', () => {
  it('cifra y verifica contraseñas correctamente con Argon2id', async () => {
    const hash = await hashPassword('MiClaveSegura123!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'MiClaveSegura123!')).toBe(true);
    expect(await verifyPassword(hash, 'Incorrecta')).toBe(false);
  });

  it('genera tokens opacos únicos y hashes SHA-256 deterministas', () => {
    const t1 = generateOpaqueToken(32);
    const t2 = generateOpaqueToken(32);
    expect(t1).not.toBe(t2);
    expect(hashToken(t1)).toHaveLength(64);
    expect(hashToken(t1)).toBe(hashToken(t1));
  });
});

describe('LoginLimiter y Captcha', () => {
  it('gestiona intentos fallidos, captcha de un solo uso y limpieza', () => {
    const limiter = new LoginLimiter();
    const ip = '192.0.2.55';

    expect(limiter.isBanned(ip)).toBe(false);
    expect(limiter.requireCaptcha(ip)).toBe(false);

    limiter.recordFailedAttempt(ip);
    limiter.recordFailedAttempt(ip);
    const third = limiter.recordFailedAttempt(ip);
    expect(third.attempts).toBe(3);
    expect(third.needCaptcha).toBe(true);

    limiter.clearAttempts(ip);
    expect(limiter.requireCaptcha(ip)).toBe(false);
  });

  it('genera un captcha SVG en base64 válido y rechaza respuestas vacías', () => {
    const limiter = new LoginLimiter();
    const c = limiter.generateCaptcha();
    expect(c.id).toBeTruthy();
    expect(c.b64.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(limiter.verifyCaptcha(c.id, '')).toBe(false);
  });
});

describe('AddressBook helpers', () => {
  it('compone y parsea GUIDs correctamente', () => {
    const guid = composeGuid(1, 5, 12);
    expect(guid).toBe('1-5-12');
    expect(parseGuid(guid)).toEqual({ gid: 1, uid: 5, cid: 12 });
    expect(parseGuid('1-5')).toEqual({ gid: 1, uid: 5, cid: 0 });
    expect(parseGuid('invalido')).toBeNull();
    expect(parseGuid('0-5-1')).toBeNull();
  });

  it('mapea sistemas operativos a plataformas de RustDesk', () => {
    expect(platformFromOs('Windows 11 Pro')).toBe('Windows');
    expect(platformFromOs('Ubuntu 24.04 Linux')).toBe('Linux');
    expect(platformFromOs('macOS Sequoia')).toBe('Mac OS');
    expect(platformFromOs('Android 14')).toBe('Android');
    expect(platformFromOs('FreeBSD')).toBe('');
  });
});

describe('Contratos HTTP y Seguridad de Rutas', () => {
  it('responde salud, login-options y bloquea rutas protegidas sin token', async () => {
    vi.spyOn(prisma.oauthProvider, 'findMany').mockResolvedValue([]);
    const app = await buildApp();

    const health = await app.inject({ method: 'GET', url: '/api/' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ code: 0, data: 'RustDesk API operativa' });

    const opts = await app.inject({ method: 'GET', url: '/api/login-options' });
    expect(opts.statusCode).toBe(200);
    expect(opts.json()).toEqual(['common-oidc/[{"name":"webauth"}]', 'oidc/webauth']);

    const userInfo = await app.inject({ method: 'GET', url: '/api/user/info' });
    expect(userInfo.statusCode).toBe(401);
    expect(userInfo.json()).toEqual({ error: 'Unauthorized' });

    const adminLogout = await app.inject({ method: 'POST', url: '/api/admin/logout' });
    expect(adminLogout.statusCode).toBe(200);
    expect(adminLogout.json().code).toBe(403);

    const adminUsers = await app.inject({ method: 'GET', url: '/api/admin/user/list' });
    expect(adminUsers.statusCode).toBe(200);
    expect(adminUsers.json().code).toBe(403);

    const captcha = await app.inject({ method: 'GET', url: '/api/admin/captcha' });
    expect(captcha.statusCode).toBe(200);
    expect(captcha.json().code).toBe(0);
    expect(captcha.json().data.captcha.b64).toContain('data:image/svg+xml;base64,');

    // Fase 2: rutas protegidas de WebClient, OAuth y ServerCmd
    const serverConfig = await app.inject({ method: 'POST', url: '/api/server-config' });
    expect(serverConfig.statusCode).toBe(401);

    const sharedPeer = await app.inject({
      method: 'POST',
      url: '/api/shared-peer',
      payload: {},
    });
    expect(sharedPeer.statusCode).toBe(200);
    expect(sharedPeer.json().code).toBe(101);

    const rustdeskCmd = await app.inject({
      method: 'POST',
      url: '/api/admin/rustdesk/sendCmd',
      payload: { cmd: 'h', target: 'IdServer' },
    });
    expect(rustdeskCmd.statusCode).toBe(200);
    expect(rustdeskCmd.json().code).toBe(403);

    const oauthList = await app.inject({ method: 'GET', url: '/api/admin/oauth/list' });
    expect(oauthList.statusCode).toBe(200);
    expect(oauthList.json().code).toBe(403);

    // Body vacío con Content-Type: application/json (comportamiento del cliente RustDesk)
    const emptyJsonPost = await app.inject({
      method: 'POST',
      url: '/api/ab/personal',
      headers: { 'content-type': 'application/json' },
      payload: '',
    });
    expect(emptyJsonPost.statusCode).toBe(401);

    await app.close();
  });
});

describe('OAuth2 PKCE y caché de estados', () => {
  it('calcula desafíos PKCE S256 y plain correctamente', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    expect(computePkceChallenge(verifier, 'plain')).toBe(verifier);
    expect(computePkceChallenge(verifier, 'S256')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('almacena, recupera y elimina estados OAuth en caché', () => {
    setOauthCache('state-123', {
      op: 'github',
      action: 'login',
      verifier: 'v',
      nonce: 'n',
      deviceId: '111',
      deviceUuid: 'uuid',
      deviceType: 'app',
      platform: 'Windows',
      userId: 0,
    });

    expect(getOauthCache('state-123')?.op).toBe('github');
    deleteOauthCache('state-123');
    expect(getOauthCache('state-123')).toBeNull();
  });
});
