import type { Role, User } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { forbidden, unauthorized } from '../lib/errors.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: Role };
    user: { sub: string; role: Role };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    currentUser: User;
  }
}

export const authPlugin = fp(async (app) => {
  app.decorateRequest('currentUser', null as unknown as User);

  // O usuário é relido do banco a cada requisição: um token de conta excluída deixa de valer.
  async function authenticate(request: FastifyRequest) {
    try {
      await request.jwtVerify();
    } catch {
      throw unauthorized('Token inválido ou expirado.');
    }
    const user = await app.deps.prisma.user.findUnique({ where: { id: request.user.sub } });
    if (!user) throw unauthorized('Token inválido ou expirado.');
    request.currentUser = user;
  }

  app.decorate('authenticate', authenticate);
  app.decorate('requireAdmin', async (request: FastifyRequest) => {
    await authenticate(request);
    if (request.currentUser.role !== 'ADMIN') {
      throw forbidden('FORBIDDEN', 'Apenas administradores podem fazer isso.');
    }
  });
});
