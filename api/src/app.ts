import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import { corsOriginsList, env } from './config/env.js';
import { AdminApiError, RustDeskApiError } from './lib/errors.js';
import { logger } from './lib/logger.js';
import { ipBanGuard } from './middlewares/auth.js';
import { addressBookAdminRoutes } from './modules/address-book/address-book-admin.routes.js';
import { addressBookRustDeskRoutes } from './modules/address-book/address-book.routes.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { groupsRoutes } from './modules/groups/groups.routes.js';
import { oauthRoutes } from './modules/oauth/oauth.routes.js';
import { peersRoutes } from './modules/peers/peers.routes.js';
import { serverCmdRoutes } from './modules/server-cmd/server-cmd.routes.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { webclientRoutes } from './modules/webclient/webclient.routes.js';

export async function buildApp() {
  const app = Fastify({
    loggerInstance: logger,
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1048576, // 1 MiB máximo por petición
  });

  // Permitir body vacío cuando el cliente RustDesk envía Content-Type: application/json sin cuerpo
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const raw = typeof body === 'string' ? body.trim() : '';
    if (!raw) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  // Seguridad HTTP
  await app.register(helmet, {
    contentSecurityPolicy: env.SHOW_SWAGGER ? false : undefined,
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      // Permitir clientes nativos sin cabecera Origin (RustDesk desktop/mobile) o orígenes en lista blanca
      if (!origin || corsOriginsList.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('Origen no permitido por CORS'), false);
    },
    allowedHeaders: ['Content-Type', 'Authorization', 'api-token'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: true,
  });

  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    errorResponseBuilder: () => ({
      code: 429,
      message: 'Demasiadas peticiones. Inténtalo de nuevo en unos momentos.',
      data: null,
    }),
  });

  if (env.SHOW_SWAGGER) {
    await app.register(swagger, {
      openapi: {
        info: {
          title: 'RustDesk API & Panel de Administración',
          description:
            'API REST compatible con clientes oficiales de RustDesk y panel de gestión propio (100% en español).',
          version: env.APP_VERSION,
        },
        components: {
          securitySchemes: {
            RustDeskBearer: {
              type: 'http',
              scheme: 'bearer',
            },
            AdminApiToken: {
              type: 'apiKey',
              in: 'header',
              name: 'api-token',
            },
          },
        },
      },
    });

    await app.register(swaggerUi, {
      routePrefix: '/docs',
      uiConfig: {
        docExpansion: 'list',
        deepLinking: true,
      },
    });
  }

  // Bloqueo global por IP tras demasiados intentos fallidos
  app.addHook('onRequest', ipBanGuard);

  // Manejador centralizado de errores
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof RustDeskApiError) {
      return reply.code(error.statusCode).send({ error: error.message });
    }

    if (error instanceof AdminApiError) {
      return reply.code(error.httpStatus).send({
        code: error.code,
        message: error.message,
        data: null,
      });
    }

    request.log.error({ err: error }, 'Error interno no controlado');

    if (request.url.startsWith('/api/admin')) {
      return reply.code(500).send({
        code: 500,
        message: 'Error interno del servidor',
        data: null,
      });
    }

    return reply.code(500).send({ error: 'Error interno del servidor' });
  });

  // Registro de módulos
  await app.register(authRoutes);
  await app.register(usersRoutes);
  await app.register(peersRoutes);
  await app.register(groupsRoutes);
  await app.register(addressBookRustDeskRoutes);
  await app.register(addressBookAdminRoutes);
  await app.register(auditRoutes);
  await app.register(oauthRoutes);
  await app.register(webclientRoutes);
  await app.register(serverCmdRoutes);

  return app;
}
