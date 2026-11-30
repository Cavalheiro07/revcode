import { PrismaClient, type Category } from '@prisma/client';
import { afterAll, beforeEach } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Clock } from '../src/lib/clock.js';
import { createIaClient } from '../src/lib/ia.js';
import { MemoryPreferencesStore } from '../src/lib/preferences.js';

export const prisma = new PrismaClient();

// Relógio controlável. Começa num sábado, 4/10/2026, meio-dia em Brasília.
export class TestClock implements Clock {
  private current = new Date('2026-10-04T12:00:00-03:00');
  now() {
    return new Date(this.current);
  }
  set(iso: string) {
    this.current = new Date(iso);
  }
}

export async function resetDb() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
}

export async function makeApp(overrides: Record<string, string> = {}) {
  const clock = new TestClock();
  const config = loadConfig({
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: 'segredo-de-teste-com-mais-de-16',
    LOG_LEVEL: 'silent',
    AUTH_RATE_LIMIT_MAX: '1000',
    ...overrides,
  });
  const app = await buildApp({
    config,
    prisma,
    clock,
    preferences: new MemoryPreferencesStore(),
    ia: createIaClient(config),
  });
  await app.ready();
  return { app, clock };
}

/** Prepara um app novo e um banco vazio para cada teste do arquivo. */
export function setupTestApp(overrides: Record<string, string> = {}) {
  const ctx = {} as { app: App; clock: TestClock };
  beforeEach(async () => {
    await resetDb();
    if (ctx.app) await ctx.app.close();
    Object.assign(ctx, await makeApp(overrides));
  });
  afterAll(async () => {
    if (ctx.app) await ctx.app.close();
    await prisma.$disconnect();
  });
  return ctx;
}

let userSeq = 0;

export async function registerUser(app: App, data: Partial<{ name: string; email: string; password: string }> = {}) {
  userSeq += 1;
  const body = {
    name: data.name ?? `Pessoa ${userSeq}`,
    email: data.email ?? `pessoa${userSeq}@exemplo.com`,
    password: data.password ?? 'senha-segura-123',
  };
  const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: body });
  if (res.statusCode !== 201) throw new Error(`cadastro falhou: ${res.statusCode} ${res.body}`);
  const json = res.json() as { token: string; user: { id: string } };
  return { ...json, ...body, auth: { authorization: `Bearer ${json.token}` } };
}

export async function registerAdmin(app: App) {
  const user = await registerUser(app);
  await prisma.user.update({ where: { id: user.user.id }, data: { role: 'ADMIN' } });
  return user;
}

export const SECURITY_CODE = `S = input()
for i in range(9):
    hikaku = str(i) + str(i)
    # print(hikaku)
    if (hikaku in S) == True:
        result = "Bad"
        break
    else:
        result = "Good"
print(result)`;

export function challengeInput(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Verificar se um código de 4 dígitos é seguro',
    context: 'Leia um código de 4 dígitos S e diga se ele é "Bad" ou "Good".',
    format: 'SCRIPT',
    difficulty: 2,
    fileName: 'seguranca.py',
    code: SECURITY_CODE,
    cleanCode: SECURITY_CODE.replace('    # print(hikaku)\n', ''),
    answers: [
      {
        line: 1,
        category: 'nome_generico' as Category,
        rule: 'ast:nome_variavel',
        explanation: 'The variable name does not describe what it holds.',
      },
      {
        line: 4,
        category: 'comentario_ruim' as Category,
        rule: 'ruff:ERA001',
        explanation: 'Commented-out code is noise.',
      },
      {
        line: 5,
        category: 'condicional_confusa' as Category,
        rule: 'ruff:E712',
        explanation: 'Comparing with True is redundant.',
      },
    ],
    ...overrides,
  };
}

/** Cria e publica um desafio direto pela API de admin. Devolve o id. */
export async function publishChallenge(
  app: App,
  adminAuth: Record<string, string>,
  overrides: Record<string, unknown> = {},
) {
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/challenges',
    headers: adminAuth,
    payload: challengeInput(overrides),
  });
  if (created.statusCode !== 201) throw new Error(`criar desafio falhou: ${created.statusCode} ${created.body}`);
  const id = (created.json() as { id: string }).id;
  const published = await app.inject({
    method: 'POST',
    url: `/api/admin/challenges/${id}/publish`,
    headers: adminAuth,
  });
  if (published.statusCode !== 200) throw new Error(`publicar falhou: ${published.statusCode} ${published.body}`);
  return id;
}
