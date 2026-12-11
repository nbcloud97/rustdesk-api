import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAdminAudit } from '../../lib/audit-helper.js';
import { AdminApiError, adminOk, RustDeskApiError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin, parseRustDesk } from '../../lib/validate.js';
import { adminAuth, requireAdmin } from '../../middlewares/auth.js';
import {
  createLoginSession,
  formatAdminLoginPayload,
  formatUserPayload,
} from '../auth/auth.service.js';
import {
  beginOauthFlow,
  deleteOauthCache,
  exchangeOauthCallback,
  findOrRegisterOauthUser,
  getOauthCache,
  setOauthCache,
} from './oauth.service.js';

const oidcAuthSchema = z.object({
  op: z.string().trim().min(1),
  id: z.string().optional().default(''),
  uuid: z.string().optional().default(''),
  deviceInfo: z
    .object({
      name: z.string().optional().default(''),
      os: z.string().optional().default(''),
      type: z.string().optional().default('app'),
    })
    .optional(),
});

const oidcQuerySchema = z.object({
  code: z.string().min(1),
  id: z.string().optional().default(''),
  uuid: z.string().optional().default(''),
});

const oauthProviderSchema = z.object({
  id: z.coerce.number().int().min(1).optional(),
  op: z.string().trim().min(1, 'El identificador op es obligatorio').max(64),
  oauth_type: z.enum(['github', 'google', 'oidc', 'linuxdo', 'webauth']),
  client_id: z.string().trim().min(1, 'client_id es obligatorio'),
  client_secret: z.string().trim().optional().default(''),
  auto_register: z.boolean().default(true),
  scopes: z.string().optional().default('openid,profile,email'),
  issuer: z.string().optional().default(''),
  pkce_enable: z.boolean().default(true),
  pkce_method: z.enum(['S256', 'plain']).default('S256'),
});

function renderOauthHtml(title: string, message: string, ok: boolean): string {
  const color = ok ? '#16a34a' : '#dc2626';
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f9fafb; color: #111827; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 32px; max-width: 420px; text-align: center; }
    h1 { font-size: 1.25rem; margin: 0 0 12px; color: ${color}; }
    p { font-size: 0.95rem; color: #4b5563; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
}

export async function oauthRoutes(app: FastifyInstance) {
  // ============================================================================
  // RUTAS OIDC CLIENTE RUSTDESK (/api/oidc/* y /api/oauth/*)
  // ============================================================================
  app.post('/api/oidc/auth', async (request) => {
    const body = parseRustDesk(oidcAuthSchema, request.body);
    try {
      const flow = await beginOauthFlow(body.op);
      setOauthCache(flow.state, {
        op: body.op,
        action: 'login',
        verifier: flow.verifier,
        nonce: flow.nonce,
        deviceId: body.id,
        deviceUuid: body.uuid,
        deviceType: body.deviceInfo?.type ?? 'app',
        platform: body.deviceInfo?.os ?? '',
        userId: 0,
      });
      return { code: flow.state, url: flow.url };
    } catch (err) {
      throw new RustDeskApiError(400, (err as Error).message);
    }
  });

  app.get('/api/oidc/auth-query', async (request) => {
    const q = parseRustDesk(oidcQuerySchema, request.query);
    const cached = getOauthCache(q.code);
    if (!cached) {
      throw new RustDeskApiError(400, 'La autorización OAuth ha expirado');
    }
    if (cached.userId === 0) {
      return {
        message: 'Autorización en curso, completa el inicio de sesión en el navegador',
        error: 'No authed oidc is found',
      };
    }

    const user = await prisma.user.findUnique({ where: { id: cached.userId } });
    if (!user || user.status !== 1) {
      deleteOauthCache(q.code);
      throw new RustDeskApiError(400, 'Usuario no válido o deshabilitado');
    }

    deleteOauthCache(q.code);
    const { rawToken } = await createLoginSession({
      user,
      client: cached.deviceType || 'app',
      deviceId: q.id || cached.deviceId,
      uuid: q.uuid || cached.deviceUuid,
      platform: cached.platform,
      ip: request.ip,
      type: 'oauth',
    });

    return {
      type: 'access_token',
      access_token: rawToken,
      user: formatUserPayload(user),
    };
  });

  const handleCallback = async (request: { query: unknown }, reply: { code: (n: number) => { type: (t: string) => { send: (s: string) => unknown } } }) => {
    const query = request.query as { state?: string; code?: string };
    const state = query.state ?? '';
    const code = query.code ?? '';

    if (!state || !code) {
      return reply
        .code(400)
        .type('text/html; charset=utf-8')
        .send(renderOauthHtml('Error de autorización', 'Faltan parámetros state o code.', false));
    }

    const cached = getOauthCache(state);
    if (!cached) {
      return reply
        .code(400)
        .type('text/html; charset=utf-8')
        .send(renderOauthHtml('Sesión expirada', 'La solicitud de inicio de sesión ha caducado.', false));
    }

    try {
      const profile = await exchangeOauthCallback(cached.op, code, cached.verifier);

      if (cached.action === 'bind') {
        const provider = await prisma.oauthProvider.findUnique({ where: { op: cached.op } });
        const conflict = await prisma.userThird.findUnique({
          where: { op_openId: { op: cached.op, openId: profile.openId } },
        });
        if (conflict && conflict.userId !== cached.userId) {
          return reply
            .code(400)
            .type('text/html; charset=utf-8')
            .send(renderOauthHtml('Cuenta ya vinculada', 'Esta cuenta externa ya está asociada a otro usuario.', false));
        }
        if (!conflict && provider) {
          await prisma.userThird.create({
            data: {
              userId: cached.userId,
              openId: profile.openId,
              name: profile.name,
              email: profile.email.toLowerCase(),
              avatarUrl: profile.avatarUrl,
              oauthType: provider.oauthType,
              op: cached.op,
            },
          });
        }
        deleteOauthCache(state);
        return reply
          .code(200)
          .type('text/html; charset=utf-8')
          .send(renderOauthHtml('Vinculación completada', 'Ya puedes cerrar esta ventana y volver al panel.', true));
      }

      const user = await findOrRegisterOauthUser(cached.op, profile);
      if (!user) {
        setOauthCache(state, { ...cached, oauthUser: profile });
        return reply
          .code(403)
          .type('text/html; charset=utf-8')
          .send(
            renderOauthHtml(
              'Usuario no registrado',
              'El auto-registro OAuth está deshabilitado. Contacta con un administrador.',
              false,
            ),
          );
      }

      setOauthCache(state, { ...cached, userId: user.id, oauthUser: profile });
      return reply
        .code(200)
        .type('text/html; charset=utf-8')
        .send(
          renderOauthHtml(
            'Inicio de sesión completado',
            'Autenticación correcta. Ya puedes cerrar esta pestaña y volver a RustDesk.',
            true,
          ),
        );
    } catch (err) {
      return reply
        .code(400)
        .type('text/html; charset=utf-8')
        .send(renderOauthHtml('Error de autenticación', (err as Error).message, false));
    }
  };

  app.get('/api/oauth/callback', handleCallback);
  app.get('/api/oauth/login', handleCallback);
  app.get('/api/oidc/callback', handleCallback);
  app.get('/api/oidc/login', handleCallback);

  // ============================================================================
  // RUTAS OAUTH PARA PANEL WEB (/api/admin/*)
  // ============================================================================
  app.post('/api/admin/oidc/auth', async (request, reply) => {
    const body = parseAdmin(oidcAuthSchema, request.body);
    try {
      const flow = await beginOauthFlow(body.op);
      setOauthCache(flow.state, {
        op: body.op,
        action: 'login',
        verifier: flow.verifier,
        nonce: flow.nonce,
        deviceId: body.id,
        deviceUuid: body.uuid,
        deviceType: 'webadmin',
        platform: body.deviceInfo?.os ?? 'web',
        userId: 0,
      });
      return adminOk(reply, { code: flow.state, url: flow.url });
    } catch (err) {
      throw new AdminApiError(101, (err as Error).message);
    }
  });

  app.get('/api/admin/oidc/auth-query', async (request, reply) => {
    const q = parseAdmin(oidcQuerySchema, request.query);
    const cached = getOauthCache(q.code);
    if (!cached) throw new AdminApiError(101, 'La autorización OAuth ha expirado');
    if (cached.userId === 0) {
      return adminOk(reply, { pending: true }, 'Esperando confirmación en el navegador');
    }

    const user = await prisma.user.findUnique({ where: { id: cached.userId } });
    if (!user || user.status !== 1) {
      deleteOauthCache(q.code);
      throw new AdminApiError(101, 'Usuario no válido o deshabilitado');
    }

    deleteOauthCache(q.code);
    const { rawToken } = await createLoginSession({
      user,
      client: 'webadmin',
      platform: cached.platform,
      ip: request.ip,
      type: 'oauth',
    });

    return adminOk(reply, formatAdminLoginPayload(user, rawToken), 'Sesión iniciada con éxito');
  });

  // Vinculación personal (adminAuth)
  app.register(async (userScope) => {
    userScope.addHook('preHandler', adminAuth);

    userScope.post('/api/admin/user/myOauth', async (request, reply) => {
      const [providers, thirds] = await Promise.all([
        prisma.oauthProvider.findMany({ orderBy: { id: 'asc' } }),
        prisma.userThird.findMany({ where: { userId: request.currentUser!.id } }),
      ]);
      const boundSet = new Set(thirds.map((t) => t.op));
      return adminOk(
        reply,
        providers.map((p) => ({ op: p.op, status: boundSet.has(p.op) ? 1 : 0 })),
      );
    });

    userScope.post('/api/admin/oauth/bind', async (request, reply) => {
      const { op } = parseAdmin(z.object({ op: z.string().min(1) }), request.body);
      const already = await prisma.userThird.findFirst({
        where: { userId: request.currentUser!.id, op },
      });
      if (already) throw new AdminApiError(101, 'Ya tienes vinculado este proveedor');

      const flow = await beginOauthFlow(op);
      setOauthCache(flow.state, {
        op,
        action: 'bind',
        verifier: flow.verifier,
        nonce: flow.nonce,
        deviceId: '',
        deviceUuid: '',
        deviceType: 'webadmin',
        platform: 'web',
        userId: request.currentUser!.id,
      });
      return adminOk(reply, { code: flow.state, url: flow.url });
    });

    userScope.post('/api/admin/oauth/unbind', async (request, reply) => {
      const { op } = parseAdmin(z.object({ op: z.string().min(1) }), request.body);
      await prisma.userThird.deleteMany({
        where: { userId: request.currentUser!.id, op },
      });
      return adminOk(reply, null, 'Proveedor desvinculado correctamente');
    });

    userScope.get('/api/admin/oauth/info', async (request, reply) => {
      const { code } = parseAdmin(z.object({ code: z.string().min(1) }), request.query);
      const cached = getOauthCache(code);
      if (!cached) throw new AdminApiError(101, 'Código expirado o inexistente');
      return adminOk(reply, { op: cached.op, action: cached.action, bound: cached.userId > 0 });
    });
  });

  // Gestión de proveedores OAuth (adminAuth + requireAdmin)
  app.register(async (adminScope) => {
    adminScope.addHook('preHandler', adminAuth);
    adminScope.addHook('preHandler', requireAdmin);

    adminScope.get('/api/admin/oauth/list', async (_request, reply) => {
      const list = await prisma.oauthProvider.findMany({
        select: {
          id: true,
          op: true,
          oauthType: true,
          clientId: true,
          autoRegister: true,
          scopes: true,
          issuer: true,
          pkceEnable: true,
          pkceMethod: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { id: 'asc' },
      });
      return adminOk(reply, { total: list.length, list });
    });

    adminScope.get('/api/admin/oauth/detail/:id', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.params);
      const item = await prisma.oauthProvider.findUnique({
        where: { id },
        select: {
          id: true,
          op: true,
          oauthType: true,
          clientId: true,
          autoRegister: true,
          scopes: true,
          issuer: true,
          pkceEnable: true,
          pkceMethod: true,
        },
      });
      if (!item) throw new AdminApiError(101, 'Proveedor OAuth no encontrado');
      return adminOk(reply, item);
    });

    adminScope.post('/api/admin/oauth/create', async (request, reply) => {
      const body = parseAdmin(oauthProviderSchema, request.body);
      if (!body.client_secret) {
        throw new AdminApiError(101, 'client_secret es obligatorio');
      }
      const exists = await prisma.oauthProvider.findUnique({ where: { op: body.op } });
      if (exists) throw new AdminApiError(101, 'Ya existe un proveedor con ese identificador op');

      const created = await prisma.oauthProvider.create({
        data: {
          op: body.op,
          oauthType: body.oauth_type,
          clientId: body.client_id,
          clientSecret: body.client_secret,
          autoRegister: body.auto_register,
          scopes: body.scopes,
          issuer: body.issuer,
          pkceEnable: body.pkce_enable,
          pkceMethod: body.pkce_method,
        },
        select: { id: true, op: true, oauthType: true, clientId: true },
      });

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_CREATE_OAUTH_PROVIDER',
        targetType: 'OauthProvider',
        targetId: created.id,
        ip: request.ip,
      });

      return adminOk(reply, created, 'Proveedor OAuth creado correctamente');
    });

    adminScope.post('/api/admin/oauth/update', async (request, reply) => {
      const body = parseAdmin(
        oauthProviderSchema.extend({ id: z.coerce.number().int().min(1) }),
        request.body,
      );
      const updated = await prisma.oauthProvider.update({
        where: { id: body.id },
        data: {
          op: body.op,
          oauthType: body.oauth_type,
          clientId: body.client_id,
          ...(body.client_secret ? { clientSecret: body.client_secret } : {}),
          autoRegister: body.auto_register,
          scopes: body.scopes,
          issuer: body.issuer,
          pkceEnable: body.pkce_enable,
          pkceMethod: body.pkce_method,
        },
        select: { id: true, op: true, oauthType: true, clientId: true },
      });
      return adminOk(reply, updated, 'Proveedor OAuth actualizado correctamente');
    });

    adminScope.post('/api/admin/oauth/delete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      await prisma.oauthProvider.delete({ where: { id } });
      return adminOk(reply, null, 'Proveedor OAuth eliminado correctamente');
    });
  });
}
