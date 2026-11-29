import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { addDays, dateToYmd, isValidYmd, ymdToDate } from '../lib/dates.js';
import { DAILY_SIZE } from '../lib/daily.js';
import { badRequest, conflict } from '../lib/errors.js';

// Calendário do desafio diário no painel de admin: consultar um período, definir e limpar os desafios de
// uma data. O cadastro dos desafios fica em admin-challenges.ts.

const MAX_CALENDAR_DAYS = 92;

const DateParams = z.object({ date: z.string() });

function parseDate(date: string) {
  if (!isValidYmd(date)) throw badRequest('INVALID_DATE', 'Use a data no formato AAAA-MM-DD.');
  return ymdToDate(date);
}

export const adminCalendarRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma } = app.deps;
  const common = { onRequest: app.requireAdmin };
  const security = [{ bearerAuth: [] }];
  const tags = ['admin'];

  app.get(
    '/daily',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: `Calendário de um período (até ${MAX_CALENDAR_DAYS} dias)`,
        querystring: z.object({ from: z.string(), to: z.string() }),
      },
    },
    async (request) => {
      const from = parseDate(request.query.from);
      const to = parseDate(request.query.to);
      if (from > to) throw badRequest('INVALID_DATE', 'A data inicial precisa vir antes da final.');
      if (addDays(request.query.from, MAX_CALENDAR_DAYS - 1) < request.query.to) {
        throw badRequest('INVALID_DATE', `O período pode ter no máximo ${MAX_CALENDAR_DAYS} dias.`);
      }
      const rows = await prisma.dailyChallenge.findMany({
        where: { date: { gte: from, lte: to } },
        orderBy: [{ date: 'asc' }, { position: 'asc' }],
        include: { challenge: { select: { id: true, title: true, status: true } } },
      });
      const plays = await prisma.submission.groupBy({
        by: ['date'],
        where: { date: { gte: from, lte: to } },
        _count: { _all: true },
      });
      const playsByDay = new Map(plays.map((p) => [dateToYmd(p.date), p._count._all]));
      const days = new Map<string, { date: string; submissionCount: number; challenges: DailyItem[] }>();
      for (const r of rows) {
        const date = dateToYmd(r.date);
        const day = days.get(date) ?? { date, submissionCount: playsByDay.get(date) ?? 0, challenges: [] };
        day.challenges.push({ position: r.position, ...pick(r.challenge) });
        days.set(date, day);
      }
      return { from: request.query.from, to: request.query.to, days: [...days.values()] };
    },
  );

  app.get(
    '/daily/:date',
    { ...common, schema: { tags, security, summary: 'Desafios definidos para uma data', params: DateParams } },
    async (request) => {
      const rows = await prisma.dailyChallenge.findMany({
        where: { date: parseDate(request.params.date) },
        orderBy: { position: 'asc' },
        include: { challenge: { select: { id: true, title: true, status: true } } },
      });
      return {
        date: request.params.date,
        challenges: rows.map((r) => ({ position: r.position, ...pick(r.challenge) })),
      };
    },
  );

  app.put(
    '/daily/:date',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Define os desafios de uma data (na ordem)',
        params: DateParams,
        body: z.object({
          challengeIds: z
            .array(z.string().min(1))
            .min(1)
            .max(DAILY_SIZE)
            .refine((ids) => new Set(ids).size === ids.length, 'Não repita desafios.'),
        }),
      },
    },
    async (request) => {
      const date = parseDate(request.params.date);
      const { challengeIds } = request.body;

      const found = await prisma.challenge.findMany({ where: { id: { in: challengeIds }, status: 'PUBLISHED' } });
      if (found.length !== challengeIds.length) {
        throw badRequest('INVALID_CHALLENGES', 'Todos os desafios precisam existir e estar publicados.');
      }
      // Um desafio cai num dia só: quem já jogou em outra data veria ele como feito.
      const elsewhere = await prisma.dailyChallenge.findFirst({
        where: { challengeId: { in: challengeIds }, date: { not: date } },
      });
      if (elsewhere) {
        throw conflict(
          'CHALLENGE_ALREADY_SCHEDULED',
          `O desafio ${elsewhere.challengeId} já está no dia ${dateToYmd(elsewhere.date)}.`,
        );
      }
      await assertNotPlayed(date);

      await prisma.$transaction([
        prisma.dailyChallenge.deleteMany({ where: { date } }),
        prisma.dailyChallenge.createMany({
          data: challengeIds.map((challengeId, i) => ({ date, position: i + 1, challengeId })),
        }),
      ]);
      return {
        date: request.params.date,
        challenges: challengeIds.map((id, i) => ({ position: i + 1, ...pick(found.find((c) => c.id === id)!) })),
      };
    },
  );

  app.delete(
    '/daily/:date',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Limpa os desafios de uma data (a API volta a escolher sozinha)',
        params: DateParams,
      },
    },
    async (request, reply) => {
      const date = parseDate(request.params.date);
      await assertNotPlayed(date);
      await prisma.dailyChallenge.deleteMany({ where: { date } });
      return reply.status(204).send();
    },
  );

  async function assertNotPlayed(date: Date) {
    const played = await prisma.submission.count({ where: { date } });
    if (played > 0) throw conflict('DAILY_IN_USE', 'Alguém já jogou os desafios desta data.');
  }
};

type DailyItem = { position: number; id: string; title: string; status: string };

function pick(c: { id: string; title: string; status: string }) {
  return { id: c.id, title: c.title, status: c.status };
}
