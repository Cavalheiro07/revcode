import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { addDays, dateToYmd, isValidYmd, ymdToDate } from '../lib/dates.js';
import { DAILY_SIZE } from '../lib/daily.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import {
  CategorySchema,
  FormatSchema,
  IdParams,
  OriginSchema,
  PageQuery,
  StatusSchema,
  lineCount,
} from '../lib/schemas.js';

const MIN_ANSWERS = 3;
const MAX_ANSWERS = 6;
const MAX_IMPORT = 100;
const MAX_CALENDAR_DAYS = 92;

const AnswerSchema = z.object({
  line: z.number().int().positive(),
  category: CategorySchema,
  rule: z.string().trim().min(1).max(120),
  explanation: z.string().trim().min(1).max(1000),
});

const AnswersSchema = z
  .array(AnswerSchema)
  .min(MIN_ANSWERS, `O gabarito precisa ter pelo menos ${MIN_ANSWERS} itens.`)
  .max(MAX_ANSWERS, `O gabarito pode ter no máximo ${MAX_ANSWERS} itens.`);

const ChallengeFields = z.object({
  title: z.string().trim().min(1).max(160),
  context: z.string().trim().min(1).max(2000),
  format: FormatSchema,
  difficulty: z.number().int().min(1).max(5),
  fileName: z.string().trim().min(1).max(80),
  code: z.string().min(1),
  cleanCode: z.string().min(1),
  origin: OriginSchema.default('MANUAL'),
  source: z.string().trim().max(40).nullish(),
  sourceId: z.string().trim().max(80).nullish(),
});

const DateParams = z.object({ date: z.string() });

/** Gabarito indiscutível: cada linha existe no código e aparece uma vez só. */
function checkAnswers(code: string, answers: { line: number }[]) {
  const lines = lineCount(code);
  const seen = new Set<number>();
  for (const a of answers) {
    if (a.line > lines) throw badRequest('INVALID_ANSWERS', `A linha ${a.line} do gabarito não existe no código.`);
    if (seen.has(a.line)) throw badRequest('INVALID_ANSWERS', `A linha ${a.line} aparece duas vezes no gabarito.`);
    seen.add(a.line);
  }
}

function parseDate(date: string) {
  if (!isValidYmd(date)) throw badRequest('INVALID_DATE', 'Use a data no formato AAAA-MM-DD.');
  return ymdToDate(date);
}

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma } = app.deps;
  const common = { onRequest: app.requireAdmin };
  const security = [{ bearerAuth: [] }];
  const tags = ['admin'];

  const findFull = (id: string) =>
    prisma.challenge.findUnique({
      where: { id },
      include: { answers: { orderBy: { line: 'asc' } }, _count: { select: { submissions: true, dailies: true } } },
    });

  async function getOr404(id: string) {
    const challenge = await findFull(id);
    if (!challenge) throw notFound('Desafio não encontrado.');
    return challenge;
  }

  app.get(
    '/challenges',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Lista desafios',
        querystring: PageQuery.extend({
          status: StatusSchema.optional(),
          format: FormatSchema.optional(),
          origin: OriginSchema.optional(),
          difficulty: z.coerce.number().int().min(1).max(5).optional(),
          q: z.string().trim().max(160).optional(),
        }),
      },
    },
    async (request) => {
      const { page, pageSize, q, ...filters } = request.query;
      const where = { ...filters, ...(q ? { title: { contains: q, mode: 'insensitive' as const } } : {}) };
      const [total, items] = await prisma.$transaction([
        prisma.challenge.count({ where }),
        prisma.challenge.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: { _count: { select: { answers: true, submissions: true } } },
        }),
      ]);
      return {
        total,
        page,
        pageSize,
        items: items.map(({ _count, code, cleanCode, ...c }) => ({
          ...c,
          lineCount: lineCount(code),
          answerCount: _count.answers,
          submissionCount: _count.submissions,
        })),
      };
    },
  );

  app.post(
    '/challenges',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Cria um desafio (rascunho)',
        body: ChallengeFields.extend({ answers: AnswersSchema }),
      },
    },
    async (request, reply) => {
      const { answers, ...fields } = request.body;
      checkAnswers(fields.code, answers);
      const created = await prisma.challenge.create({ data: { ...fields, answers: { create: answers } } });
      return reply.status(201).send(await findFull(created.id));
    },
  );

  // Porta de entrada do gerador de desafios (IA): tudo ou nada, para não deixar lote pela metade.
  app.post(
    '/challenges/import',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Importa desafios em lote (tudo ou nada)',
        body: z.object({
          publish: z.boolean().default(false),
          challenges: z
            .array(ChallengeFields.extend({ answers: AnswersSchema }))
            .min(1)
            .max(MAX_IMPORT),
        }),
      },
    },
    async (request, reply) => {
      const { publish, challenges } = request.body;
      challenges.forEach((c, i) => {
        try {
          checkAnswers(c.code, c.answers);
        } catch (err) {
          if (err instanceof AppError) throw badRequest(err.code, `Desafio ${i + 1}: ${err.message}`);
          throw err;
        }
      });
      const status = publish ? 'PUBLISHED' : 'DRAFT';
      const created = await prisma.$transaction(
        challenges.map(({ answers, ...fields }) =>
          prisma.challenge.create({ data: { ...fields, status, answers: { create: answers } }, select: { id: true } }),
        ),
      );
      return reply.status(201).send({ count: created.length, ids: created.map((c) => c.id) });
    },
  );

  app.get(
    '/challenges/:id',
    { ...common, schema: { tags, security, summary: 'Desafio completo, com gabarito', params: IdParams } },
    async (request) => getOr404(request.params.id),
  );

  app.patch(
    '/challenges/:id',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Edita um desafio',
        params: IdParams,
        body: ChallengeFields.partial().extend({ answers: AnswersSchema.optional() }),
      },
    },
    async (request) => {
      const current = await getOr404(request.params.id);
      const { answers, ...fields } = request.body;
      const touchesAnswerKey = answers !== undefined || fields.code !== undefined || fields.cleanCode !== undefined;
      if (touchesAnswerKey && current._count.submissions > 0) {
        throw conflict('CHALLENGE_IN_USE', 'Este desafio já recebeu revisões: código e gabarito não podem mudar.');
      }
      checkAnswers(fields.code ?? current.code, answers ?? current.answers);

      await prisma.$transaction(async (tx) => {
        await tx.challenge.update({ where: { id: current.id }, data: fields });
        if (answers) {
          await tx.challengeAnswer.deleteMany({ where: { challengeId: current.id } });
          await tx.challengeAnswer.createMany({ data: answers.map((a) => ({ ...a, challengeId: current.id })) });
        }
      });
      return getOr404(current.id);
    },
  );

  app.delete(
    '/challenges/:id',
    { ...common, schema: { tags, security, summary: 'Exclui um desafio nunca usado', params: IdParams } },
    async (request, reply) => {
      const current = await getOr404(request.params.id);
      if (current._count.submissions > 0 || current._count.dailies > 0) {
        throw conflict('CHALLENGE_IN_USE', 'Este desafio já foi usado. Arquive em vez de excluir.');
      }
      await prisma.challenge.delete({ where: { id: current.id } });
      return reply.status(204).send();
    },
  );

  for (const [action, status] of [
    ['publish', 'PUBLISHED'],
    ['archive', 'ARCHIVED'],
  ] as const) {
    app.post(
      `/challenges/:id/${action}`,
      {
        ...common,
        schema: { tags, security, summary: action === 'publish' ? 'Publica' : 'Arquiva', params: IdParams },
      },
      async (request) => {
        const current = await getOr404(request.params.id);
        if (status === 'PUBLISHED' && (current.answers.length < MIN_ANSWERS || current.answers.length > MAX_ANSWERS)) {
          throw badRequest(
            'INVALID_ANSWERS',
            `Para publicar, o gabarito precisa ter de ${MIN_ANSWERS} a ${MAX_ANSWERS} itens.`,
          );
        }
        await prisma.challenge.update({ where: { id: current.id }, data: { status } });
        return getOr404(current.id);
      },
    );
  }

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
