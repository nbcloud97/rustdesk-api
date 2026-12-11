import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { buildApp } from './app.js';

async function start() {
  const app = await buildApp();

  const shutdown = async (signal: string) => {
    app.log.info(`Señal ${signal} recibida. Cerrando servidor...`);
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await app.listen({ host: env.HOST, port: env.PORT });
    app.log.info(`Servidor escuchando en http://${env.HOST}:${env.PORT}`);
    if (env.SHOW_SWAGGER) {
      app.log.info(`Documentación Swagger disponible en http://${env.HOST}:${env.PORT}/docs`);
    }
  } catch (err) {
    app.log.error(err, 'No se pudo iniciar el servidor');
    await prisma.$disconnect();
    process.exit(1);
  }
}

start();
