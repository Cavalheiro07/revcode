import { describe, expect, it } from 'vitest';
import { MongoPreferencesStore } from '../src/lib/preferences.js';
import { prisma, registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

describe('preferências', () => {
  it('exige login', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/me/preferences' });
    expect(res.statusCode).toBe(401);
  });

  it('começa sem tema escolhido e sem premium', async () => {
    const u = await registerUser(ctx.app);
    const res = await ctx.app.inject({ method: 'GET', url: '/api/me/preferences', headers: u.auth });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ theme: null, language: null, premium: { active: false, plan: null, since: null } });
  });

  it('guarda o tema escolhido e recusa valores inválidos', async () => {
    const u = await registerUser(ctx.app);
    const ok = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/preferences',
      headers: u.auth,
      payload: { theme: 'dark' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().theme).toBe('dark');
    const again = await ctx.app.inject({ method: 'GET', url: '/api/me/preferences', headers: u.auth });
    expect(again.json().theme).toBe('dark');

    const bad = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/preferences',
      headers: u.auth,
      payload: { theme: 'roxo' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('cada pessoa tem as próprias preferências', async () => {
    const a = await registerUser(ctx.app);
    const b = await registerUser(ctx.app);
    await ctx.app.inject({ method: 'PATCH', url: '/api/me/preferences', headers: a.auth, payload: { theme: 'dark' } });
    await ctx.app.inject({ method: 'PUT', url: '/api/me/premium', headers: a.auth, payload: { plan: 'YEARLY' } });
    const res = await ctx.app.inject({ method: 'GET', url: '/api/me/preferences', headers: b.auth });
    expect(res.json()).toEqual({ theme: null, language: null, premium: { active: false, plan: null, since: null } });
  });
});

describe('plano premium', () => {
  it('assina, troca de plano e cancela, sem mexer no tema', async () => {
    const u = await registerUser(ctx.app);
    await ctx.app.inject({ method: 'PATCH', url: '/api/me/preferences', headers: u.auth, payload: { theme: 'light' } });

    const sub = await ctx.app.inject({
      method: 'PUT',
      url: '/api/me/premium',
      headers: u.auth,
      payload: { plan: 'MONTHLY' },
    });
    expect(sub.statusCode).toBe(200);
    expect(sub.json()).toMatchObject({
      theme: 'light',
      premium: { active: true, plan: 'MONTHLY', since: ctx.clock.now().toISOString() },
    });

    const swap = await ctx.app.inject({
      method: 'PUT',
      url: '/api/me/premium',
      headers: u.auth,
      payload: { plan: 'YEARLY' },
    });
    expect(swap.json().premium.plan).toBe('YEARLY');

    const cancel = await ctx.app.inject({ method: 'DELETE', url: '/api/me/premium', headers: u.auth });
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json()).toEqual({
      theme: 'light',
      language: null,
      premium: { active: false, plan: null, since: null },
    });
  });

  it('recusa um plano que não existe', async () => {
    const u = await registerUser(ctx.app);
    const res = await ctx.app.inject({
      method: 'PUT',
      url: '/api/me/premium',
      headers: u.auth,
      payload: { plan: 'GRATIS' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('exportar o histórico em CSV é só para premium', async () => {
    const u = await registerUser(ctx.app);
    const denied = await ctx.app.inject({ method: 'GET', url: '/api/me/history/export', headers: u.auth });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('PREMIUM_REQUIRED');

    await ctx.app.inject({ method: 'PUT', url: '/api/me/premium', headers: u.auth, payload: { plan: 'MONTHLY' } });
    const ok = await ctx.app.inject({ method: 'GET', url: '/api/me/history/export', headers: u.auth });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['content-type']).toContain('text/csv');
    expect(ok.headers['content-disposition']).toContain('revcode-historico.csv');
    expect(ok.body).toContain('data,desafio,formato,acertos,total,pontos');
  });

  it('o CSV não deixa um título virar fórmula de planilha', async () => {
    const u = await registerUser(ctx.app);
    const challenge = await prisma.challenge.create({
      data: {
        title: '=HYPERLINK("http://x","clique")',
        context: 'c',
        format: 'SCRIPT',
        difficulty: 1,
        fileName: 'a.py',
        code: 'x = 1',
        cleanCode: 'x = 1',
        status: 'PUBLISHED',
      },
    });
    await prisma.submission.create({
      data: {
        userId: u.user.id,
        challengeId: challenge.id,
        date: new Date('2026-10-04T00:00:00Z'),
        hits: 1,
        wrong: 0,
        missed: 0,
        total: 1,
        points: 10,
      },
    });
    await ctx.app.inject({ method: 'PUT', url: '/api/me/premium', headers: u.auth, payload: { plan: 'MONTHLY' } });
    const res = await ctx.app.inject({ method: 'GET', url: '/api/me/history/export', headers: u.auth });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain(`"'=HYPERLINK(""http://x"",""clique"")"`);
  });

  it('excluir a conta apaga as preferências', async () => {
    const u = await registerUser(ctx.app);
    await ctx.app.inject({ method: 'PUT', url: '/api/me/premium', headers: u.auth, payload: { plan: 'MONTHLY' } });
    const del = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: u.auth,
      payload: { password: u.password },
    });
    expect(del.statusCode).toBe(204);
    expect(await ctx.app.deps.preferences.get(u.user.id)).toEqual({
      theme: null,
      language: null,
      premium: { active: false, plan: null, since: null },
    });
  });
});

// Contra um MongoDB de verdade: só roda com MONGO_TEST_URL (ex.: mongodb://mongo:27017).
describe.skipIf(!process.env.MONGO_TEST_URL)('MongoPreferencesStore', () => {
  it('persiste tema e plano e esquece quem foi removido', async () => {
    const store = await MongoPreferencesStore.connect(process.env.MONGO_TEST_URL!, 'revcode_test');
    const id = `teste-${Date.now()}`;
    try {
      expect(await store.get(id)).toEqual({
        theme: null,
        language: null,
        premium: { active: false, plan: null, since: null },
      });
      await store.setTheme(id, 'dark');
      expect((await store.setLanguage(id, 'en')).language).toBe('en');
      const subscribed = await store.subscribe(id, 'YEARLY', new Date('2026-10-04T15:00:00Z'));
      expect(subscribed).toEqual({
        theme: 'dark',
        language: 'en',
        premium: { active: true, plan: 'YEARLY', since: '2026-10-04T15:00:00.000Z' },
      });
      expect((await store.get(id)).theme).toBe('dark');
      expect((await store.cancel(id)).premium.active).toBe(false);
      await store.remove(id);
      expect((await store.get(id)).theme).toBeNull();
    } finally {
      await store.remove(id);
      await store.close();
    }
  });
});
