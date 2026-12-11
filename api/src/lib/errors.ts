import type { FastifyReply } from 'fastify';

/**
 * Error para endpoints compatibles con el cliente oficial de RustDesk (/api/*),
 * que esperan HTTP 400/401 con {"error": "..."}.
 */
export class RustDeskApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'RustDeskApiError';
  }
}

/**
 * Error para endpoints del panel administrativo (/api/admin/*),
 * que esperan HTTP 200 (o el código HTTP adecuado) con {code, message, data: null}.
 */
export class AdminApiError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly httpStatus = 200,
  ) {
    super(message);
    this.name = 'AdminApiError';
  }
}

export function adminOk<T>(reply: FastifyReply, data: T, message = 'Operación realizada con éxito') {
  return reply.code(200).send({
    code: 0,
    message,
    data,
  });
}

export function adminFail(reply: FastifyReply, code: number, message: string, httpStatus = 200) {
  return reply.code(httpStatus).send({
    code,
    message,
    data: null,
  });
}
