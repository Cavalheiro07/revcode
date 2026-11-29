import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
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

// Cadastro de desafios do painel de admin: criar, importar, editar, publicar, arquivar e excluir.
// O calendário do desafio diário fica em admin-calendar.ts.

const MIN_ANSWERS = 3;
const MAX_ANSWERS = 6;
const MAX_IMPORT = 100;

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

export const adminChallengeRoutes: FastifyPluginAsyncZod = async (app) => {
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
};
