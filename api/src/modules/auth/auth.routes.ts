import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { recordAdminAudit } from '../../lib/audit-helper.js';
import { hashPassword, verifyPassword } from '../../lib/crypto.js';
import { AdminApiError, adminOk, RustDeskApiError } from '../../lib/errors.js';
import { loginLimiter } from '../../lib/login-limiter.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin, parseRustDesk } from '../../lib/validate.js';
import { adminAuth, rustAuth } from '../../middlewares/auth.js';
import {
  authenticateUser,
  changeUserPassword,
  createLoginSession,
  formatAdminLoginPayload,
  formatUserPayload,
  revokeSession,
} from './auth.service.js';

const rustLoginSchema = z.object({
  username: z.string().trim().min(2).max(32),
  password: z.string().min(4).max(64),
  id: z.string().optional().default(''),
  uuid: z.string().optional().default(''),
  autoLogin: z.boolean().optional(),
  type: z.string().optional(),
  deviceInfo: z
    .object({
      name: z.string().optional().default(''),
      os: z.string().optional().default(''),
      type: z.string().optional().default('app'),
    })
    .optional(),
});

const adminLoginSchema = z.object({
  username: z.string().trim().min(2, 'El usuario debe tener al menos 2 caracteres').max(32),
  password: z.string().min(4, 'La contraseña debe tener al menos 4 caracteres').max(64),
  platform: z.string().optional().default('web'),
  captcha: z.string().optional().default(''),
  captcha_id: z.string().optional().default(''),
});

const registerSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(2, 'El usuario debe tener al menos 2 caracteres')
      .max(32)
      .regex(/^[a-zA-Z0-9_.-]+$/, 'Solo se permiten letras, números, guiones y puntos'),
    email: z.string().trim().email('Correo electrónico inválido').optional().or(z.literal('')),
    password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(64),
    confirm_password: z.string(),
  })
  .refine((d) => d.password === d.confirm_password, {
    message: 'Las contraseñas no coinciden',
    path: ['confirm_password'],
  });

const changeCurPwdSchema = z.object({
  old_password: z.string().optional().default(''),
  new_password: z.string().min(8, 'La nueva contraseña debe tener al menos 8 caracteres').max(64),
});

export async function authRoutes(app: FastifyInstance) {
  // ============================================================================
  // RUTAS COMPATIBLES CON CLIENTE OFICIAL RUSTDESK (/api/*)
  // ============================================================================

  app.get('/api/login-options', async () => {
    const providers = await prisma.oauthProvider.findMany({
      select: { op: true },
      orderBy: { id: 'asc' },
    });
    const ops = providers.map((p) => p.op);
    if (env.RUSTDESK_WEB_SSO && !ops.includes('webauth')) {
      ops.push('webauth');
    }
    const commonOidc = `common-oidc/${JSON.stringify(ops.map((name) => ({ name })))}`;
    return [commonOidc, ...ops.map((op) => `oidc/${op}`)];
  });

  app.post(
    '/api/login',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (request) => {
      if (env.DISABLE_PWD_LOGIN) {
        throw new RustDeskApiError(400, 'El inicio de sesión con contraseña está deshabilitado');
      }

      const body = parseRustDesk(rustLoginSchema, request.body);
      const { user, reason } = await authenticateUser(body.username, body.password);

      if (!user) {
        loginLimiter.recordFailedAttempt(request.ip);
        throw new RustDeskApiError(400, reason ?? 'Credenciales inválidas');
      }

      loginLimiter.clearAttempts(request.ip);

      const hasReferer = Boolean(request.headers.referer);
      const clientType = hasReferer ? 'webclient' : body.deviceInfo?.type || 'app';

      const { rawToken } = await createLoginSession({
        user,
        client: clientType,
        deviceId: body.id,
        uuid: body.uuid,
        platform: body.deviceInfo?.os ?? '',
        ip: request.ip,
      });

      return {
        type: 'access_token',
        access_token: rawToken,
        user: formatUserPayload(user),
      };
    },
  );

  app.post('/api/logout', { preHandler: [rustAuth] }, async (request) => {
    if (request.currentUser && request.rawToken) {
      await revokeSession(request.currentUser.id, request.rawToken);
    }
    return null;
  });

  app.get('/api/user/info', { preHandler: [rustAuth] }, async (request) => {
    return formatUserPayload(request.currentUser!);
  });

  app.post('/api/currentUser', { preHandler: [rustAuth] }, async (request) => {
    return formatUserPayload(request.currentUser!);
  });

  // ============================================================================
  // RUTAS DEL PANEL ADMINISTRATIVO (/api/admin/*) - 100% EN ESPAÑOL
  // ============================================================================

  app.get('/api/admin/login-options', async (request, reply) => {
    const providers = await prisma.oauthProvider.findMany({
      select: { op: true },
      orderBy: { id: 'asc' },
    });
    return adminOk(reply, {
      ops: providers.map((p) => p.op),
      register: env.ALLOW_REGISTER,
      need_captcha: loginLimiter.requireCaptcha(request.ip),
      disable_pwd: env.DISABLE_PWD_LOGIN,
      auto_oidc: false,
    });
  });

  app.get(
    '/api/admin/captcha',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (_request, reply) => {
      const captcha = loginLimiter.generateCaptcha();
      return adminOk(reply, {
        captcha: {
          id: captcha.id,
          b64: captcha.b64,
        },
      });
    },
  );

  app.post(
    '/api/admin/login',
    {
      config: { rateLimit: { max: 15, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      if (env.DISABLE_PWD_LOGIN) {
        throw new AdminApiError(101, 'El inicio de sesión con contraseña está deshabilitado');
      }

      const body = parseAdmin(adminLoginSchema, request.body);

      if (loginLimiter.requireCaptcha(request.ip)) {
        if (!body.captcha || !body.captcha_id) {
          throw new AdminApiError(110, 'Por seguridad, completa el captcha para continuar');
        }
        if (!loginLimiter.verifyCaptcha(body.captcha_id, body.captcha)) {
          loginLimiter.recordFailedAttempt(request.ip);
          throw new AdminApiError(110, 'El código captcha es incorrecto o ha expirado');
        }
      }

      const { user, reason } = await authenticateUser(body.username, body.password);
      if (!user) {
        const res = loginLimiter.recordFailedAttempt(request.ip);
        const code = res.needCaptcha ? 110 : 101;
        throw new AdminApiError(code, reason ?? 'Usuario o contraseña incorrectos');
      }

      loginLimiter.clearAttempts(request.ip);

      const { rawToken } = await createLoginSession({
        user,
        client: 'webadmin',
        platform: body.platform,
        ip: request.ip,
      });

      return adminOk(reply, formatAdminLoginPayload(user, rawToken), 'Sesión iniciada correctamente');
    },
  );

  // Mejora de seguridad sobre Doc/: /api/admin/logout exige sesión válida
  app.post('/api/admin/logout', { preHandler: [adminAuth] }, async (request, reply) => {
    await revokeSession(request.currentUser!.id, request.rawToken!);
    return adminOk(reply, null, 'Sesión cerrada correctamente');
  });

  app.post(
    '/api/admin/user/register',
    {
      config: { rateLimit: { max: 10, timeWindow: '5 minutes' } },
    },
    async (request, reply) => {
      if (!env.ALLOW_REGISTER) {
        throw new AdminApiError(101, 'El registro público de usuarios está deshabilitado');
      }

      const body = parseAdmin(registerSchema, request.body);
      const username = body.username.toLowerCase();

      const existing = await prisma.user.findUnique({ where: { username } });
      if (existing) {
        throw new AdminApiError(101, 'El nombre de usuario ya está en uso');
      }

      if (body.email) {
        const existingEmail = await prisma.user.findUnique({ where: { email: body.email } });
        if (existingEmail) {
          throw new AdminApiError(101, 'El correo electrónico ya está registrado');
        }
      }

      const passwordHash = await hashPassword(body.password);
      const user = await prisma.user.create({
        data: {
          username,
          email: body.email || null,
          passwordHash,
          nickname: username,
          groupId: 1,
          isAdmin: false,
          status: env.REGISTER_DEFAULT_STATUS,
        },
      });

      await recordAdminAudit({
        actorUserId: user.id,
        action: 'USER_REGISTER',
        targetType: 'User',
        targetId: user.id,
        ip: request.ip,
      });

      if (user.status !== 1) {
        return adminOk(reply, null, 'Registro completado. Tu cuenta está pendiente de aprobación.');
      }

      const { rawToken } = await createLoginSession({
        user,
        client: 'webadmin',
        ip: request.ip,
      });

      return adminOk(reply, formatAdminLoginPayload(user, rawToken), 'Cuenta registrada con éxito');
    },
  );

  app.get('/api/admin/user/current', { preHandler: [adminAuth] }, async (request, reply) => {
    return adminOk(reply, formatAdminLoginPayload(request.currentUser!, request.rawToken!));
  });

  app.post('/api/admin/user/changeCurPwd', { preHandler: [adminAuth] }, async (request, reply) => {
    const body = parseAdmin(changeCurPwdSchema, request.body);
    const user = request.currentUser!;

    if (user.passwordHash) {
      const ok = await verifyPassword(user.passwordHash, body.old_password);
      if (!ok) {
        throw new AdminApiError(101, 'La contraseña actual es incorrecta');
      }
    }

    await changeUserPassword(user.id, body.new_password);
    await recordAdminAudit({
      actorUserId: user.id,
      action: 'USER_CHANGE_OWN_PASSWORD',
      targetType: 'User',
      targetId: user.id,
      ip: request.ip,
    });

    return adminOk(reply, null, 'Contraseña actualizada. Por seguridad debes iniciar sesión de nuevo.');
  });

  // Configuración pública y autenticada para el futuro panel web
  app.get('/api/admin/config/admin', async (_request, reply) => {
    return adminOk(reply, {
      title: 'Panel de Administración RustDesk',
      language: 'es-ES',
    });
  });

  app.get('/api/admin/config/server', { preHandler: [adminAuth] }, async (_request, reply) => {
    return adminOk(reply, {
      id_server: env.RUSTDESK_ID_SERVER,
      relay_server: env.RUSTDESK_RELAY_SERVER,
      api_server: env.RUSTDESK_API_SERVER,
      key: env.RUSTDESK_KEY,
    });
  });

  app.get('/api/admin/config/app', { preHandler: [adminAuth] }, async (_request, reply) => {
    return adminOk(reply, {
      web_client: 1,
      personal_ab: env.RUSTDESK_PERSONAL_AB,
      register: env.ALLOW_REGISTER,
    });
  });
}
