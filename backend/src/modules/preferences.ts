import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { dateToYmd } from '../lib/dates.js';
import { forbidden } from '../lib/errors.js';
import { LANGUAGES, PLANS, THEMES, type PreferencesReader, type PreferencesWriter } from '../lib/preferences.js';

// Aspas, vírgulas e quebras de linha viram um campo CSV válido; "=", "+", "-" e "@" no começo viram texto
// (evita que a planilha trate o título como fórmula).
function csvField(value: string | number) {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const preferencesRoutes: FastifyPluginAsyncZod = async (app) => {
  const { prisma, clock } = app.deps;
  // Lê e escreve, mas não apaga nem fecha o armazenamento: depende só dessas duas interfaces.
  const store: PreferencesReader & PreferencesWriter = app.deps.preferences;
  const security = [{ bearerAuth: [] }];

  app.get(
    '/me/preferences',
    { onRequest: app.authenticate, schema: { tags: ['preferências'], summary: 'Tema e plano da conta', security } },
    async (request) => store.get(request.currentUser.id),
  );

  app.patch(
    '/me/preferences',
    {
      onRequest: app.authenticate,
      schema: {
        tags: ['preferências'],
        summary: 'Escolhe o tema (claro, escuro ou do sistema) e/ou o idioma das explicações (pt ou en)',
        security,
        body: z
          .object({ theme: z.enum(THEMES).optional(), language: z.enum(LANGUAGES).optional() })
          .refine((b) => b.theme !== undefined || b.language !== undefined, 'Informe o tema ou o idioma.'),
      },
    },
    async (request) => {
      const { theme, language } = request.body;
      const id = request.currentUser.id;
      let prefs = await store.get(id);
      if (theme) prefs = await store.setTheme(id, theme);
      if (language) prefs = await store.setLanguage(id, language);
      return prefs;
    },
  );

  app.put(
    '/me/premium',
    {
      onRequest: app.authenticate,
      schema: {
        tags: ['preferências'],
        summary: 'Assina (ou troca) o plano premium. Simulado: não há cobrança',
        security,
        body: z.object({ plan: z.enum(PLANS) }),
      },
    },
    async (request) => store.subscribe(request.currentUser.id, request.body.plan, clock.now()),
  );

  app.delete(
    '/me/premium',
    {
      onRequest: app.authenticate,
      schema: { tags: ['preferências'], summary: 'Cancela o plano premium', security },
    },
    async (request) => store.cancel(request.currentUser.id),
  );

  // Benefício premium: o histórico inteiro em CSV.
  app.get(
    '/me/history/export',
    {
      onRequest: app.authenticate,
      schema: { tags: ['preferências'], summary: 'Exporta o histórico em CSV (premium)', security },
    },
    async (request, reply) => {
      const prefs = await store.get(request.currentUser.id);
      if (!prefs.premium.active) {
        throw forbidden('PREMIUM_REQUIRED', 'Exportar o histórico é um benefício do plano premium.');
      }
      const rows = await prisma.submission.findMany({
        where: { userId: request.currentUser.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { challenge: { select: { title: true, format: true } } },
      });
      const lines = [
        'data,desafio,formato,acertos,total,pontos',
        ...rows.map((s) =>
          [dateToYmd(s.date), s.challenge.title, s.challenge.format, s.hits, s.total, s.points].map(csvField).join(','),
        ),
      ];
      // O BOM (U+FEFF) no começo faz o Excel abrir o CSV como UTF-8, com os acentos certos.
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="revcode-historico.csv"')
        .send(`\uFEFF${lines.join('\r\n')}\r\n`);
    },
  );
};
