import type { User } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { conflict, unauthorized } from '../lib/errors.js';
import { EmailSchema, NameSchema, PasswordSchema } from '../lib/schemas.js';
import { checkPassword, hashPassword, isUniqueViolation, publicUser } from '../lib/users.js';

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma, config } = app.deps;
  const rateLimit = { max: config.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' };

  const issueToken = (user: User) => app.jwt.sign({ sub: user.id, role: user.role });

  app.post(
    '/auth/register',
    {
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Cria uma conta e devolve um token',
        body: z.object({ name: NameSchema, email: EmailSchema, password: PasswordSchema }),
      },
    },
    async (request, reply) => {
      const { name, email, password } = request.body;
      try {
        const user = await prisma.user.create({
          data: { name, email, passwordHash: await hashPassword(password) },
        });
        return reply.status(201).send({ token: issueToken(user), user: publicUser(user) });
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict('EMAIL_IN_USE', 'Este e-mail já está em uso.');
        throw err;
      }
    },
  );

  app.post(
    '/auth/login',
    {
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Entra com e-mail e senha',
        body: z.object({ email: EmailSchema, password: z.string().min(1) }),
      },
    },
    async (request) => {
      const { email, password } = request.body;
      const user = await prisma.user.findUnique({ where: { email } });
      // Mesma resposta para e-mail inexistente e senha errada.
      if (!user || !(await checkPassword(password, user.passwordHash))) {
        throw unauthorized('E-mail ou senha incorretos.');
      }
      return { token: issueToken(user), user: publicUser(user) };
    },
  );
};
