import type { Prisma, User } from '@prisma/client';
import type { PreferencesEraser } from '../lib/preferences.js';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { DAILY_SIZE, todayOf } from '../lib/daily.js';
import { dateToYmd, ymdToDate } from '../lib/dates.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { EmailSchema, IdParams, NameSchema, PageQuery, PasswordSchema } from '../lib/schemas.js';
import { hashPassword, isUniqueViolation, publicUser } from '../lib/users.js';

const RoleSchema = z.enum(['USER', 'ADMIN']);

export const adminUserRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma } = app.deps;
  // Daqui só sai a limpeza das preferências de quem é excluído.
  const preferences: PreferencesEraser = app.deps.preferences;
  const common = { onRequest: app.requireAdmin };
  const security = [{ bearerAuth: [] }];
  const tags = ['admin'];

  async function getOr404(id: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw notFound('Usuário não encontrado.');
    return user;
  }

  /** Nunca deixa o sistema sem nenhum administrador. */
  async function assertKeepsAnAdmin(user: User) {
    if (user.role !== 'ADMIN') return;
    const admins = await prisma.user.count({ where: { role: 'ADMIN' } });
    if (admins <= 1) throw conflict('LAST_ADMIN', 'Este é o único administrador: promova outra pessoa antes.');
  }

  app.get('/overview', { ...common, schema: { tags, security, summary: 'Números gerais da plataforma' } }, async () => {
    const today = ymdToDate(todayOf(app));
    const [users, admins, byStatus, submissions, submissionsToday, scheduled] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: 'ADMIN' } }),
      prisma.challenge.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.submission.count(),
      prisma.submission.count({ where: { date: today } }),
      prisma.dailyChallenge.findMany({ select: { challengeId: true }, distinct: ['challengeId'] }),
    ]);
    const unused = await prisma.challenge.count({
      where: { status: 'PUBLISHED', id: { notIn: scheduled.map((s) => s.challengeId) } },
    });
    const challenges = { DRAFT: 0, PUBLISHED: 0, ARCHIVED: 0 };
    for (const row of byStatus) challenges[row.status] = row._count._all;
    return {
      users,
      admins,
      challenges,
      submissions,
      submissionsToday,
      // Desafios publicados que ainda não caíram em nenhum dia: o "estoque" do desafio diário.
      unusedPublished: unused,
      daysOfStock: Math.floor(unused / DAILY_SIZE),
    };
  });

  app.get(
    '/users',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Lista usuários (busca por nome ou e-mail)',
        querystring: PageQuery.extend({ q: z.string().trim().max(254).optional(), role: RoleSchema.optional() }),
      },
    },
    async (request) => {
      const { page, pageSize, q, role } = request.query;
      const where: Prisma.UserWhereInput = {
        ...(role ? { role } : {}),
        ...(q
          ? {
              OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }],
            }
          : {}),
      };
      const [total, users] = await prisma.$transaction([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: { _count: { select: { submissions: true } } },
        }),
      ]);
      return {
        total,
        page,
        pageSize,
        items: users.map(({ _count, ...u }) => ({ ...publicUser(u), submissionCount: _count.submissions })),
      };
    },
  );

  app.get(
    '/users/:id',
    { ...common, schema: { tags, security, summary: 'Detalhes de um usuário', params: IdParams } },
    async (request) => {
      const user = await getOr404(request.params.id);
      const [agg, last] = await Promise.all([
        prisma.submission.aggregate({
          where: { userId: user.id },
          _count: { _all: true },
          _sum: { points: true, hits: true, total: true },
        }),
        prisma.submission.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } }),
      ]);
      const total = agg._sum.total ?? 0;
      return {
        ...publicUser(user),
        submissionCount: agg._count._all,
        totalPoints: agg._sum.points ?? 0,
        precision: total === 0 ? null : Math.round(((agg._sum.hits ?? 0) / total) * 100),
        lastPlayedAt: last ? dateToYmd(last.date) : null,
      };
    },
  );

  app.patch(
    '/users/:id',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Edita nome, e-mail ou papel',
        params: IdParams,
        body: z
          .object({ name: NameSchema.optional(), email: EmailSchema.optional(), role: RoleSchema.optional() })
          .refine((b) => Object.values(b).some((v) => v !== undefined), 'Informe ao menos um campo.'),
      },
    },
    async (request) => {
      const user = await getOr404(request.params.id);
      if (request.body.role === 'USER') await assertKeepsAnAdmin(user);
      try {
        return publicUser(await prisma.user.update({ where: { id: user.id }, data: request.body }));
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict('EMAIL_IN_USE', 'Este e-mail já está em uso.');
        throw err;
      }
    },
  );

  app.put(
    '/users/:id/password',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Define uma nova senha para o usuário',
        params: IdParams,
        body: z.object({ newPassword: PasswordSchema }),
      },
    },
    async (request, reply) => {
      const user = await getOr404(request.params.id);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(request.body.newPassword) },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/users/:id',
    { ...common, schema: { tags, security, summary: 'Exclui um usuário e todo o histórico dele', params: IdParams } },
    async (request, reply) => {
      const user = await getOr404(request.params.id);
      if (user.id === request.currentUser.id) {
        throw badRequest('USE_ACCOUNT_ROUTE', 'Para excluir a própria conta, use DELETE /api/me.');
      }
      await assertKeepsAnAdmin(user);
      await prisma.user.delete({ where: { id: user.id } });
      await preferences.remove(user.id);
      return reply.status(204).send();
    },
  );
};
