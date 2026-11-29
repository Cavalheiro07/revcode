import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { createIaClient, type DesafioIa, type IaClient } from '../lib/ia.js';
import { SOURCE_IA, convertFromIa, titleOf } from '../lib/ia-conversao.js';
import { IdParams, lineCount } from '../lib/schemas.js';

const MAX_GENERATE = 50;
const MAX_IMPORT = 100;

// Ponte com o gerador de desafios (serviço das IAs). O que vem de lá entra sempre como rascunho com origem IA:
// um humano revisa e publica pelo painel de desafios, como qualquer outro.
export const adminIaRoutes: FastifyPluginAsyncZod<{ ia?: IaClient }> = async (app, options) => {
  const { prisma, config } = app.deps;
  const ia = options.ia ?? createIaClient(config);
  const common = { onRequest: app.requireAdmin };
  const security = [{ bearerAuth: [] }];
  const tags = ['admin', 'ia'];

  async function importedIds(queue: DesafioIa[]) {
    const rows = await prisma.challenge.findMany({
      where: { source: SOURCE_IA, sourceId: { in: queue.map((d) => d.id) } },
      select: { id: true, sourceId: true },
    });
    return new Map(rows.map((r) => [r.sourceId!, r.id]));
  }

  app.get(
    '/ia/status',
    { ...common, schema: { tags, security, summary: 'Estado do serviço das IAs, dos modelos e da geração' } },
    async () => {
      try {
        const [health, generation] = await Promise.all([ia.saude(), ia.andamento()]);
        return { online: true, mode: health.modo, ready: health.ok, models: health.modelos ?? null, generation };
      } catch (err) {
        if (err instanceof AppError) return { online: false, message: err.message };
        throw err;
      }
    },
  );

  app.post(
    '/ia/generate',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Pede desafios novos ao gerador (roda em segundo plano)',
        body: z.object({ quantity: z.number().int().min(1).max(MAX_GENERATE).default(5) }),
      },
    },
    async (request, reply) => reply.status(202).send(await ia.gerar(request.body.quantity)),
  );

  app.get(
    '/ia/queue',
    { ...common, schema: { tags, security, summary: 'Desafios gerados, com o que dá ou não para importar' } },
    async () => {
      const queue = await ia.fila();
      const imported = await importedIds(queue);
      return {
        items: queue.map((desafio) => {
          const conversion = convertFromIa(desafio);
          return {
            id: desafio.id,
            createdAt: desafio.meta?.criado_em ?? null,
            attention: desafio.meta?.atencao || null,
            mandatoryReview: desafio.status === 'revisao_obrigatoria',
            categories: desafio.categorias,
            requested: desafio.meta?.pedidas ?? [],
            importable: conversion.ok && !imported.has(desafio.id),
            reason: conversion.ok ? null : conversion.reason,
            importedAs: imported.get(desafio.id) ?? null,
            // Para a revisão: o contexto como a IA 1 escreveu (com assinatura e exemplos), o gabarito do
            // gerador (pode ter mais de um item por linha) e as suspeitas que o auditor não confirmou.
            fullContext: desafio.contexto,
            generatorAnswers: desafio.gabarito,
            suggestions: desafio.sugestoes ?? [],
            challenge: conversion.ok
              ? { ...conversion.challenge, lineCount: lineCount(conversion.challenge.code) }
              : {
                  title: titleOf(desafio.contexto),
                  code: desafio.codigo_exibido,
                  cleanCode: desafio.codigo_limpo,
                  lineCount: lineCount(desafio.codigo_exibido),
                },
          };
        }),
      };
    },
  );

  app.post(
    '/ia/queue/:id/reject',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Rejeita um desafio gerado: ele sai da fila do gerador',
        params: IdParams,
        body: z.object({ reason: z.string().trim().min(1, 'Diga por que o desafio foi rejeitado.').max(500) }),
      },
    },
    async (request) => ia.rejeitar(request.params.id, request.currentUser.name, request.body.reason),
  );

  app.post(
    '/ia/import',
    {
      ...common,
      schema: {
        tags,
        security,
        summary: 'Importa desafios gerados como rascunho (os que não cabem no jogo são pulados, com o motivo)',
        body: z.object({
          ids: z
            .array(z.string().min(1))
            .min(1)
            .max(MAX_IMPORT)
            .refine((ids) => new Set(ids).size === ids.length, 'Não repita ids.'),
        }),
      },
    },
    async (request, reply) => {
      const queue = new Map((await ia.fila()).map((d) => [d.id, d]));
      const imported = await importedIds([...queue.values()]);
      const skipped: { id: string; reason: string }[] = [];
      const toCreate = [];
      for (const id of request.body.ids) {
        const desafio = queue.get(id);
        if (!desafio) {
          skipped.push({ id, reason: 'Não está mais na fila do gerador.' });
          continue;
        }
        if (imported.has(id)) {
          skipped.push({ id, reason: 'Já foi importado.' });
          continue;
        }
        const conversion = convertFromIa(desafio);
        if (!conversion.ok) {
          skipped.push({ id, reason: conversion.reason });
          continue;
        }
        toCreate.push(conversion.challenge);
      }
      const created = await prisma.$transaction(
        toCreate.map(({ answers, ...fields }) =>
          prisma.challenge.create({
            data: { ...fields, status: 'DRAFT', answers: { create: answers } },
            select: { id: true },
          }),
        ),
      );
      return reply.status(201).send({ count: created.length, ids: created.map((c) => c.id), skipped });
    },
  );
};
