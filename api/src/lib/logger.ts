import pino from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["api-token"]',
      'req.body.password',
      'req.body.old_password',
      'req.body.new_password',
      'req.body.confirm_password',
      'req.body.client_secret',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.access_token',
    ],
    censor: '[REDACTADO]',
  },
  ...(env.NODE_ENV === 'development'
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
            ignore: 'pid,hostname',
          },
        },
      }
    : {}),
});
