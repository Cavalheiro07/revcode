import type { Challenge, ChallengeAnswer, Submission, SubmissionMark, User } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  countBonusPool,
  dailyStates,
  resolveBonus,
  resolveDaily,
  todayOf,
  type DailyRow,
  type DailyState,
} from '../lib/daily.js';
import { localizeExplanation } from '../lib/explanations.js';
import type { Language, PreferencesReader } from '../lib/preferences.js';
import { ymdToDate } from '../lib/dates.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { evaluate } from '../lib/scoring.js';
import { CategorySchema, IdParams, lineCount } from '../lib/schemas.js';
import { isUniqueViolation } from '../lib/users.js';

type FullChallenge = Challenge & { answers: ChallengeAnswer[] };

export function challengeSummary(c: FullChallenge) {
  return {
    id: c.id,
    title: c.title,
    context: c.context,
    format: c.format,
    difficulty: c.difficulty,
    fileName: c.fileName,
    lineCount: lineCount(c.code),
    problemCount: c.answers.length,
  };
}

function buildResult(
  challenge: FullChallenge,
  submission: Submission & { marks: SubmissionMark[] },
  language: Language,
) {
  const evaluation = evaluate(
    challenge.answers,
    submission.marks.map((m) => ({ line: m.line, category: m.category })),
  );
  return {
    challengeId: challenge.id,
    title: challenge.title,
    fileName: challenge.fileName,
    date: submission.date.toISOString().slice(0, 10),
    points: submission.points,
    hits: submission.hits,
    wrong: submission.wrong,
    missed: submission.missed,
    total: submission.total,
    code: challenge.code,
    cleanCode: challenge.cleanCode,
    lines: evaluation.lines.map((l) => ({ ...l, explanation: localizeExplanation(l.explanation, language) })),
  };
}

export const challengeRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma } = app.deps;
  // Este módulo só lê as preferências (idioma e plano): depende da leitura, não do armazenamento inteiro.
  const preferences: PreferencesReader = app.deps.preferences;
  const security = [{ bearerAuth: [] }];

  /** Idioma das explicações da pessoa (português até ela escolher outro). */
  async function languageOf(user: User): Promise<Language> {
    return (await preferences.get(user.id)).language ?? 'pt';
  }

  /** Os desafios de hoje para a pessoa: os do dia e, se for premium, os extras. */
  async function todayFor(
    user: User,
  ): Promise<{ today: ReturnType<typeof todayOf>; rows: DailyRow[]; premium: boolean }> {
    const today = todayOf(app);
    const daily = await resolveDaily(prisma, today);
    const premium = (await preferences.get(user.id)).premium.active;
    if (!premium) return { today, rows: daily, premium };
    const bonus = await resolveBonus(
      prisma,
      today,
      user.id,
      daily.map((r) => r.challenge.id),
    );
    return { today, rows: [...daily, ...bonus], premium };
  }

  /** Estado do desafio para o usuário: feito (em qualquer dia), ou do dia de hoje. */
  async function access(challengeId: string, user: User) {
    const challenge = await prisma.challenge.findUnique({ where: { id: challengeId }, include: { answers: true } });
    if (!challenge) throw notFound('Desafio não encontrado.');

    const submission = await prisma.submission.findUnique({
      where: { userId_challengeId: { userId: user.id, challengeId } },
      include: { marks: true },
    });
    if (submission) return { challenge, submission, state: 'DONE' as DailyState };

    const { today, rows } = await todayFor(user);
    if (!rows.some((r) => r.challenge.id === challengeId)) throw notFound('Desafio não encontrado.');
    const done = await prisma.submission.findMany({
      where: { userId: user.id, challengeId: { in: rows.map((r) => r.challenge.id) } },
      select: { challengeId: true },
    });
    const state = dailyStates(rows, new Set(done.map((d) => d.challengeId))).get(challengeId)!;
    return { challenge, submission: null, state, today };
  }

  app.get(
    '/daily',
    { onRequest: app.authenticate, schema: { tags: ['desafios'], summary: 'Desafios de hoje', security } },
    async (request) => {
      const { today, rows, premium } = await todayFor(request.currentUser);
      const bonusAvailable = premium ? 0 : await countBonusPool(prisma, request.currentUser.id);
      const submissions = await prisma.submission.findMany({
        where: { userId: request.currentUser.id, challengeId: { in: rows.map((r) => r.challenge.id) } },
      });
      const byChallenge = new Map(submissions.map((s) => [s.challengeId, s]));
      const states = dailyStates(rows, new Set(byChallenge.keys()));
      return {
        date: today,
        premium,
        /** Para quem não é premium: quantos desafios extras teria hoje. */
        bonusAvailable,
        challenges: rows.map((r) => ({
          position: r.position,
          bonus: r.bonus,
          state: states.get(r.challenge.id),
          points: byChallenge.get(r.challenge.id)?.points ?? null,
          ...challengeSummary(r.challenge),
        })),
      };
    },
  );

  app.get(
    '/challenges/:id',
    {
      onRequest: app.authenticate,
      schema: { tags: ['desafios'], summary: 'Desafio sem o gabarito', security, params: IdParams },
    },
    async (request) => {
      const { challenge, state } = await access(request.params.id, request.currentUser);
      if (state === 'LOCKED') throw forbidden('CHALLENGE_LOCKED', 'Termine o desafio anterior para liberar este.');
      return { ...challengeSummary(challenge), state, code: challenge.code };
    },
  );

  app.post(
    '/challenges/:id/submissions',
    {
      onRequest: app.authenticate,
      schema: {
        tags: ['desafios'],
        summary: 'Envia a revisão (linhas + motivo) e devolve a correção',
        security,
        params: IdParams,
        body: z.object({
          marks: z
            .array(z.object({ line: z.number().int().positive(), category: CategorySchema }))
            .min(1, 'Aponte pelo menos uma linha.')
            .max(500),
        }),
      },
    },
    async (request, reply) => {
      const user = request.currentUser;
      const { challenge, state } = await access(request.params.id, user);
      if (state === 'DONE') throw conflict('ALREADY_SUBMITTED', 'Você já enviou a revisão deste desafio.');
      if (state === 'LOCKED') throw forbidden('CHALLENGE_LOCKED', 'Termine o desafio anterior para liberar este.');

      const { marks } = request.body;
      const lines = lineCount(challenge.code);
      const seen = new Set<number>();
      for (const m of marks) {
        if (m.line > lines) throw badRequest('INVALID_MARKS', `A linha ${m.line} não existe no código.`);
        if (seen.has(m.line)) throw badRequest('INVALID_MARKS', `A linha ${m.line} foi marcada mais de uma vez.`);
        seen.add(m.line);
      }

      const evaluation = evaluate(challenge.answers, marks);
      const resultByLine = new Map(evaluation.lines.map((l) => [l.line, l.status]));
      try {
        const submission = await prisma.submission.create({
          data: {
            userId: user.id,
            challengeId: challenge.id,
            date: ymdToDate(todayOf(app)),
            hits: evaluation.hits,
            wrong: evaluation.wrong,
            missed: evaluation.missed,
            total: evaluation.total,
            points: evaluation.points,
            marks: {
              create: marks.map((m) => ({
                line: m.line,
                category: m.category,
                result: resultByLine.get(m.line) === 'HIT' ? 'HIT' : 'WRONG',
              })),
            },
          },
          include: { marks: true },
        });
        return reply.status(201).send(buildResult(challenge, submission, await languageOf(user)));
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict('ALREADY_SUBMITTED', 'Você já enviou a revisão deste desafio.');
        throw err;
      }
    },
  );

  app.get(
    '/challenges/:id/result',
    {
      onRequest: app.authenticate,
      schema: { tags: ['desafios'], summary: 'Correção de um desafio já enviado', security, params: IdParams },
    },
    async (request) => {
      const challenge = await prisma.challenge.findUnique({
        where: { id: request.params.id },
        include: { answers: true },
      });
      const submission = challenge
        ? await prisma.submission.findUnique({
            where: { userId_challengeId: { userId: request.currentUser.id, challengeId: challenge.id } },
            include: { marks: true },
          })
        : null;
      if (!challenge || !submission) throw notFound('Você ainda não enviou a revisão deste desafio.');
      return buildResult(challenge, submission, await languageOf(request.currentUser));
    },
  );
};
