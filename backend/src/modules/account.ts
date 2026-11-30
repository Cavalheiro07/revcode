import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { PreferencesEraser } from '../lib/preferences.js';
import { z } from 'zod';
import { badRequest, conflict } from '../lib/errors.js';
import { EmailSchema, NameSchema, PasswordSchema } from '../lib/schemas.js';
import {
  assertKeepsAnAdmin,
  checkPassword,
  hashPassword,
  isUniqueViolation,
  publicUser,
  tokenPayload,
} from '../lib/users.js';

export const accountRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma } = app.deps;
  // Daqui só sai a limpeza das preferências de quem é excluído.
  const preferences: PreferencesEraser = app.deps.preferences;
  const security = [{ bearerAuth: [] }];

  app.get(
    '/me',
    { onRequest: app.authenticate, schema: { tags: ['conta'], summary: 'Dados da conta', security } },
    async (request) => publicUser(request.currentUser),
  );

  app.patch(
    '/me',
    {
      onRequest: app.authenticate,
      schema: {
        tags: ['conta'],
        summary: 'Altera nome e/ou e-mail',
        security,
        body: z
          .object({ name: NameSchema.optional(), email: EmailSchema.optional() })
          .refine((b) => b.name !== undefined || b.email !== undefined, 'Informe nome ou e-mail.'),
      },
    },
    async (request) => {
      try {
        const user = await prisma.user.update({ where: { id: request.currentUser.id }, data: request.body });
        return publicUser(user);
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict('EMAIL_IN_USE', 'Este e-mail já está em uso.');
        throw err;
      }
    },
  );

  app.put(
    '/me/password',
    {
      onRequest: app.authenticate,
      schema: {
        tags: ['conta'],
        summary: 'Troca a senha e devolve um token novo (os emitidos antes deixam de valer)',
        security,
        body: z.object({ currentPassword: z.string().min(1), newPassword: PasswordSchema }),
      },
    },
    async (request) => {
      const { currentPassword, newPassword } = request.body;
      if (!(await checkPassword(currentPassword, request.currentUser.passwordHash))) {
        throw badRequest('INVALID_PASSWORD', 'A senha atual está incorreta.');
      }
      const user = await prisma.user.update({
        where: { id: request.currentUser.id },
        data: { passwordHash: await hashPassword(newPassword) },
      });
      return { token: app.jwt.sign(tokenPayload(user)), user: publicUser(user) };
    },
  );

  app.delete(
    '/me',
    {
      onRequest: app.authenticate,
      schema: {
        tags: ['conta'],
        summary: 'Exclui a conta e todos os dados',
        security,
        body: z.object({ password: z.string().min(1) }),
      },
    },
    async (request, reply) => {
      if (!(await checkPassword(request.body.password, request.currentUser.passwordHash))) {
        throw badRequest('INVALID_PASSWORD', 'A senha está incorreta.');
      }
      await assertKeepsAnAdmin(prisma, request.currentUser);
      await prisma.user.delete({ where: { id: request.currentUser.id } });
      await preferences.remove(request.currentUser.id);
      return reply.status(204).send();
    },
  );
};
