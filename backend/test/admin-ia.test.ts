import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createIaClient, type DesafioIa } from '../src/lib/ia.js';
import { MemoryPreferencesStore } from '../src/lib/preferences.js';
import { TestClock, prisma, registerAdmin, registerUser, resetDb } from './helpers.js';
import { DESAFIO_LINHA_DUPLA, DESAFIO_LINHAS_DEMAIS, DESAFIO_OK } from './ia-fixtures.js';

const TOKEN = 'token-do-servico-das-ias';

// Um serviço das IAs falso de verdade (HTTP): o backend fala com ele como falaria com o api.py.
let fila: DesafioIa[] = [];
let pedidos: { method: string; url: string; token?: string; body: string }[] = [];
let server: Server;
let iaUrl = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      pedidos.push({ method: req.method!, url: req.url!, token: req.headers['x-admin-token'] as string, body });
      const send = (status: number, data: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      if (req.url!.startsWith('/v1/admin') && req.headers['x-admin-token'] !== TOKEN)
        return send(401, { erro: 'token inválido' });
      if (req.url === '/v1/saude')
        return send(200, { ok: true, modo: 'real', modelos: { contexto: 'ok', solucao: 'ok', injetora: 'ok' } });
      if (req.url === '/v1/admin/fila') return send(200, fila);
      if (req.url === '/v1/admin/gerar' && req.method === 'GET') return send(200, { rodando: false, gerados: 0 });
      if (req.url === '/v1/admin/gerar')
        return send(200, { rodando: true, pedidos: JSON.parse(body).quantidade, gerados: 0 });
      const rejeicao = req.url!.match(/^\/v1\/admin\/desafios\/(\w+)\/rejeitar$/);
      if (rejeicao) {
        if (!fila.some((d) => d.id === rejeicao[1]))
          return send(404, { erro: `desafio ${rejeicao[1]} não está na fila` });
        fila = fila.filter((d) => d.id !== rejeicao[1]);
        return send(200, { id: rejeicao[1], aprovado: false, em: '2026-10-19 20:00:00', ...JSON.parse(body) });
      }
      return send(404, { erro: 'rota não encontrada' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  iaUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

async function makeIaApp(url = iaUrl, token = TOKEN): Promise<App> {
  const config = loadConfig({
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: 'segredo-de-teste-com-mais-de-16',
    LOG_LEVEL: 'silent',
    AUTH_RATE_LIMIT_MAX: '1000',
    IA_URL: url,
    IA_ADMIN_TOKEN: token,
    IA_TIMEOUT_MS: '2000',
  });
  const app = await buildApp({
    config,
    prisma,
    clock: new TestClock(),
    preferences: new MemoryPreferencesStore(),
    ia: createIaClient(config),
  });
  await app.ready();
  return app;
}

let app: App;
beforeEach(async () => {
  await resetDb();
  fila = [DESAFIO_OK, DESAFIO_LINHA_DUPLA, DESAFIO_LINHAS_DEMAIS];
  pedidos = [];
  if (app) await app.close();
  app = await makeIaApp();
});

describe('gerador de desafios (IA)', () => {
  it('é só para admin', async () => {
    const user = await registerUser(app);
    const res = await app.inject({ method: 'GET', url: '/api/admin/ia/queue', headers: user.auth });
    expect(res.statusCode).toBe(403);
  });

  it('mostra o estado do serviço e dos modelos, mandando o token só para ele', async () => {
    const admin = await registerAdmin(app);
    const res = await app.inject({ method: 'GET', url: '/api/admin/ia/status', headers: admin.auth });
    expect(res.json()).toMatchObject({ online: true, mode: 'real', ready: true, models: { injetora: 'ok' } });
    expect(pedidos.find((p) => p.url === '/v1/admin/gerar')?.token).toBe(TOKEN);
  });

  it('pede uma geração', async () => {
    const admin = await registerAdmin(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/ia/generate',
      headers: admin.auth,
      payload: { quantity: 3 },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ rodando: true, pedidos: 3 });
  });

  it('lista a fila dizendo o que dá para importar e por quê', async () => {
    const admin = await registerAdmin(app);
    const res = await app.inject({ method: 'GET', url: '/api/admin/ia/queue', headers: admin.auth });
    const items = res.json().items;
    expect(items.map((i: { id: string; importable: boolean }) => [i.id, i.importable])).toEqual([
      ['aaa111', true],
      ['bbb222', false],
      ['ccc333', false],
    ]);
    expect(items[1]).toMatchObject({ mandatoryReview: true, attention: expect.stringContaining('consensus') });
    expect(items[1].reason).toContain('mais de uma categoria');
    expect(items[0].challenge).toMatchObject({ title: 'Remove duplicates from a given tuple', lineCount: 13 });
  });

  it('importa como rascunho de origem IA, pula o que não cabe e não importa duas vezes', async () => {
    const admin = await registerAdmin(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/ia/import',
      headers: admin.auth,
      payload: { ids: ['aaa111', 'bbb222', 'zzz999'] },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.count).toBe(1);
    expect(body.skipped.map((s: { id: string }) => s.id)).toEqual(['bbb222', 'zzz999']);

    const created = await app.inject({
      method: 'GET',
      url: `/api/admin/challenges/${body.ids[0]}`,
      headers: admin.auth,
    });
    expect(created.json()).toMatchObject({ status: 'DRAFT', origin: 'IA', source: 'revcode-ia', sourceId: 'aaa111' });
    expect(created.json().answers.map((a: { line: number }) => a.line)).toEqual([1, 4, 10]);

    const again = await app.inject({
      method: 'POST',
      url: '/api/admin/ia/import',
      headers: admin.auth,
      payload: { ids: ['aaa111'] },
    });
    expect(again.json()).toMatchObject({ count: 0, skipped: [{ id: 'aaa111', reason: 'Já foi importado.' }] });
    const queue = await app.inject({ method: 'GET', url: '/api/admin/ia/queue', headers: admin.auth });
    expect(queue.json().items[0]).toMatchObject({ importable: false, importedAs: body.ids[0] });
  });

  it('traz o contexto completo e o gabarito do gerador para a revisão', async () => {
    const admin = await registerAdmin(app);
    const item = (await app.inject({ method: 'GET', url: '/api/admin/ia/queue', headers: admin.auth })).json().items[1];
    expect(item.fullContext).toContain('Signature:');
    expect(item.generatorAnswers).toHaveLength(5);
    expect(item.challenge).toMatchObject({ cleanCode: expect.stringContaining('def unique_List'), lineCount: 13 });
  });

  it('rejeita com o nome do revisor e o motivo, e o desafio sai da fila', async () => {
    const admin = await registerAdmin(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/ia/queue/bbb222/reject',
      headers: admin.auth,
      payload: { reason: 'O enunciado contradiz os exemplos.' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: 'bbb222',
      aprovado: false,
      revisor: admin.name,
      motivo: 'O enunciado contradiz os exemplos.',
    });
    const ids = (await app.inject({ method: 'GET', url: '/api/admin/ia/queue', headers: admin.auth }))
      .json()
      .items.map((i: { id: string }) => i.id);
    expect(ids).toEqual(['aaa111', 'ccc333']);

    const semMotivo = await app.inject({
      method: 'POST',
      url: '/api/admin/ia/queue/aaa111/reject',
      headers: admin.auth,
      payload: { reason: ' ' },
    });
    expect(semMotivo.statusCode).toBe(400);
    const inexistente = await app.inject({
      method: 'POST',
      url: '/api/admin/ia/queue/zzz999/reject',
      headers: admin.auth,
      payload: { reason: 'x' },
    });
    expect(inexistente.statusCode).toBe(404);
  });

  it('o rascunho importado publica e entra no jogo como os outros', async () => {
    const admin = await registerAdmin(app);
    const { ids } = (
      await app.inject({
        method: 'POST',
        url: '/api/admin/ia/import',
        headers: admin.auth,
        payload: { ids: ['aaa111'] },
      })
    ).json();
    const published = await app.inject({
      method: 'POST',
      url: `/api/admin/challenges/${ids[0]}/publish`,
      headers: admin.auth,
    });
    expect(published.json().status).toBe('PUBLISHED');
  });

  it('serviço fora do ar: status diz offline e a fila responde 503', async () => {
    await app.close();
    app = await makeIaApp('http://127.0.0.1:9/v1');
    const admin = await registerAdmin(app);
    const status = await app.inject({ method: 'GET', url: '/api/admin/ia/status', headers: admin.auth });
    expect(status.json()).toMatchObject({ online: false, message: expect.stringContaining('fora do ar') });
    const queue = await app.inject({ method: 'GET', url: '/api/admin/ia/queue', headers: admin.auth });
    expect(queue.statusCode).toBe(503);
    expect(queue.json().error.code).toBe('IA_UNAVAILABLE');
  });

  it('token errado do serviço das IAs vira 502 (configuração), não 401 do admin', async () => {
    await app.close();
    app = await makeIaApp(iaUrl, 'token-errado');
    const admin = await registerAdmin(app);
    const res = await app.inject({ method: 'GET', url: '/api/admin/ia/queue', headers: admin.auth });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('IA_TOKEN_INVALID');
  });
});
