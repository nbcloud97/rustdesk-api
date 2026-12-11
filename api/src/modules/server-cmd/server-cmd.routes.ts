import net from 'node:net';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { recordAdminAudit } from '../../lib/audit-helper.js';
import { AdminApiError, adminOk } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { parseAdmin } from '../../lib/validate.js';
import { adminAuth, requireAdmin } from '../../middlewares/auth.js';

const SYS_CMDS = [
  { id: -1, cmd: 'h', alias: 'Ayuda', option: '', explain: 'Muestra la ayuda del servidor', target: '21115', sys: true },
  { id: -2, cmd: 'rs', alias: 'Relays', option: '', explain: 'Lista los servidores relay activos', target: '21115', sys: true },
  { id: -3, cmd: 'ab', alias: 'Always-use-relay', option: '', explain: 'Consulta configuración de relay forzado', target: '21115', sys: true },
  { id: -4, cmd: 'b', alias: 'Lista negra', option: '', explain: 'Gestiona la lista negra de conexiones', target: '21117', sys: true },
];

const sendCmdSchema = z.object({
  cmd: z
    .string()
    .trim()
    .min(1, 'El comando es obligatorio')
    .max(64)
    .refine((v) => !/[\r\n]/.test(v), 'El comando contiene caracteres no permitidos'),
  option: z
    .string()
    .trim()
    .max(128)
    .optional()
    .default('')
    .refine((v) => !/[\r\n]/.test(v), 'La opción contiene caracteres no permitidos'),
  target: z.enum(['IdServer', 'RelayServer']),
});

const createCmdSchema = z.object({
  cmd: z.string().trim().min(1).max(128),
  alias: z.string().trim().max(128).optional().default(''),
  option: z.string().trim().max(255).optional().default(''),
  explain: z.string().trim().max(255).optional().default(''),
  target: z.enum(['21115', '21117']),
});

export function sendTcpCommand(host: string, port: number, fullCmd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    const chunks: Buffer[] = [];
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(Buffer.concat(chunks).toString('utf8').trim());
    };

    socket.setTimeout(2000);
    socket.on('timeout', () => finish(new Error('Tiempo de espera agotado al conectar con el servidor RustDesk')));
    socket.on('error', (err) => finish(err));
    socket.on('data', (chunk) => chunks.push(chunk));

    socket.connect(port, host, () => {
      socket.write(fullCmd);
      setTimeout(() => finish(), 150);
    });
  });
}

export async function serverCmdRoutes(app: FastifyInstance) {
  // Seguridad estricta: solo administradores pueden listar, crear o enviar comandos TCP a hbbs/hbbr
  app.register(async (adminScope) => {
    adminScope.addHook('preHandler', adminAuth);
    adminScope.addHook('preHandler', requireAdmin);

    adminScope.get('/api/admin/rustdesk/cmdList', async (_request, reply) => {
      const customCmds = await prisma.serverCmd.findMany({ orderBy: { id: 'asc' } });
      return adminOk(reply, {
        list: [...SYS_CMDS, ...customCmds.map((c) => ({ ...c, sys: false }))],
      });
    });

    adminScope.post('/api/admin/rustdesk/cmdCreate', async (request, reply) => {
      const body = parseAdmin(createCmdSchema, request.body);
      const created = await prisma.serverCmd.create({ data: body });

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_CREATE_SERVER_CMD',
        targetType: 'ServerCmd',
        targetId: created.id,
        ip: request.ip,
      });

      return adminOk(reply, created, 'Comando creado correctamente');
    });

    adminScope.post('/api/admin/rustdesk/cmdDelete', async (request, reply) => {
      const { id } = parseAdmin(z.object({ id: z.coerce.number().int().min(1) }), request.body);
      await prisma.serverCmd.delete({ where: { id } });

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_DELETE_SERVER_CMD',
        targetType: 'ServerCmd',
        targetId: id,
        ip: request.ip,
      });

      return adminOk(reply, null, 'Comando eliminado correctamente');
    });

    adminScope.post('/api/admin/rustdesk/sendCmd', async (request, reply) => {
      const body = parseAdmin(sendCmdSchema, request.body);
      const port =
        body.target === 'IdServer' ? env.RUSTDESK_ID_CMD_PORT : env.RUSTDESK_RELAY_CMD_PORT;
      const fullCmd = body.option ? `${body.cmd} ${body.option}` : body.cmd;

      await recordAdminAudit({
        actorUserId: request.currentUser!.id,
        action: 'ADMIN_SEND_SERVER_CMD',
        targetType: body.target,
        targetId: String(port),
        details: { cmd: fullCmd },
        ip: request.ip,
      });

      try {
        const output = await sendTcpCommand(env.RUSTDESK_CMD_HOST, port, fullCmd);
        return adminOk(reply, { output }, 'Comando enviado correctamente');
      } catch (err) {
        throw new AdminApiError(101, `No se pudo ejecutar el comando: ${(err as Error).message}`);
      }
    });
  });
}
