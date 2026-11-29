import type { Category } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { todayOf } from '../lib/daily.js';
import { addDays, dateToYmd, startOfWeek, type Ymd } from '../lib/dates.js';

const WEEKS = 12;
const ACTIVITY_DAYS = 105;

/** Dias seguidos com pelo menos um envio, contando de hoje (ou de ontem, se hoje ainda não jogou). */
function currentStreak(days: Set<Ymd>, today: Ymd) {
  let day = days.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

function bestStreak(days: Set<Ymd>) {
  let best = 0;
  for (const day of days) {
    if (days.has(addDays(day, -1))) continue; // só começa a contar no início de uma sequência
    let length = 1;
    while (days.has(addDays(day, length))) length += 1;
    best = Math.max(best, length);
  }
  return best;
}

export const statsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma } = app.deps;
  const security = [{ bearerAuth: [] }];

  app.get(
    '/me/stats',
    {
      onRequest: app.authenticate,
      schema: { tags: ['evolução'], summary: 'Pontos, streak, precisão, categorias e atividade', security },
    },
    async (request) => {
      const today = todayOf(app);
      const submissions = await prisma.submission.findMany({
        where: { userId: request.currentUser.id },
        include: { marks: true, challenge: { select: { answers: { select: { category: true } } } } },
      });

      const withDay = submissions.map((s) => ({ ...s, day: dateToYmd(s.date) }));
      const days = new Set(withDay.map((s) => s.day));
      const weekStart = startOfWeek(today);

      const weeklyPrecision = Array.from({ length: WEEKS }, (_, i) => {
        const start = addDays(weekStart, -7 * (WEEKS - 1 - i));
        const end = addDays(start, 6);
        const inWeek = withDay.filter((s) => s.day >= start && s.day <= end);
        const total = inWeek.reduce((sum, s) => sum + s.total, 0);
        const hits = inWeek.reduce((sum, s) => sum + s.hits, 0);
        return { weekStart: start, precision: total === 0 ? null : Math.round((hits / total) * 100) };
      });

      const totals = new Map<Category, { found: number; total: number }>();
      for (const s of submissions) {
        for (const a of s.challenge.answers) {
          const entry = totals.get(a.category) ?? { found: 0, total: 0 };
          entry.total += 1;
          totals.set(a.category, entry);
        }
        for (const m of s.marks) {
          if (m.result === 'HIT') totals.get(m.category)!.found += 1;
        }
      }
      const byCategory = [...totals.entries()]
        .map(([category, { found, total }]) => ({ category, found, total, pct: Math.round((found / total) * 100) }))
        .sort((a, b) => a.pct - b.pct || a.category.localeCompare(b.category));

      const perDay = new Map<Ymd, number>();
      for (const s of withDay) perDay.set(s.day, (perDay.get(s.day) ?? 0) + 1);
      const activity = Array.from({ length: ACTIVITY_DAYS }, (_, i) => {
        const date = addDays(today, i - (ACTIVITY_DAYS - 1));
        return { date, count: perDay.get(date) ?? 0 };
      });

      return {
        totalPoints: withDay.reduce((sum, s) => sum + s.points, 0),
        weekPoints: withDay.filter((s) => s.day >= weekStart).reduce((sum, s) => sum + s.points, 0),
        streak: currentStreak(days, today),
        bestStreak: bestStreak(days),
        challengesDone: submissions.length,
        weeklyPrecision,
        byCategory,
        activity,
      };
    },
  );

  app.get(
    '/me/history',
    {
      onRequest: app.authenticate,
      schema: {
        tags: ['evolução'],
        summary: 'Histórico de desafios, do mais recente ao mais antigo',
        security,
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(50).default(20),
          cursor: z.string().optional(),
        }),
      },
    },
    async (request) => {
      const { limit, cursor } = request.query;
      const rows = await prisma.submission.findMany({
        where: { userId: request.currentUser.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { challenge: { select: { title: true, format: true } } },
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map((s) => ({
          id: s.id,
          challengeId: s.challengeId,
          date: dateToYmd(s.date),
          title: s.challenge.title,
          format: s.challenge.format,
          found: s.hits,
          total: s.total,
          points: s.points,
        })),
        nextCursor: rows.length > limit ? page[page.length - 1].id : null,
      };
    },
  );
};
