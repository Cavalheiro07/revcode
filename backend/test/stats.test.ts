import { describe, expect, it } from 'vitest';
import { publishChallenge, registerAdmin, registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

const PERFECT = [
  { line: 1, category: 'nome_generico' },
  { line: 4, category: 'comentario_ruim' },
  { line: 5, category: 'condicional_confusa' },
];
const ONLY_NAME = [{ line: 1, category: 'nome_generico' }];

/** Publica um desafio por dia e faz o usuário jogar o desafio 1 em cada data. */
async function playDays(days: string[], marks: unknown[] = PERFECT) {
  const admin = await registerAdmin(ctx.app);
  const user = await registerUser(ctx.app);
  for (const day of days) {
    const id = await publishChallenge(ctx.app, admin.auth);
    const put = await ctx.app.inject({
      method: 'PUT',
      url: `/api/admin/daily/${day}`,
      headers: admin.auth,
      payload: { challengeIds: [id] },
    });
    expect(put.statusCode).toBe(200);
    ctx.clock.set(`${day}T12:00:00-03:00`);
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/challenges/${id}/submissions`,
      headers: user.auth,
      payload: { marks },
    });
    expect(res.statusCode).toBe(201);
  }
  return user;
}

const stats = async (auth: Record<string, string>) =>
  (await ctx.app.inject({ method: 'GET', url: '/api/me/stats', headers: auth })).json();

describe('streak', () => {
  it('conta os dias seguidos até hoje', async () => {
    const user = await playDays(['2026-10-02', '2026-10-03', '2026-10-04']);
    expect(await stats(user.auth)).toMatchObject({ streak: 3, bestStreak: 3, challengesDone: 3 });
  });

  it('não zera de manhã se a pessoa jogou ontem e ainda não jogou hoje', async () => {
    const user = await playDays(['2026-10-02', '2026-10-03']);
    ctx.clock.set('2026-10-04T08:00:00-03:00');
    expect((await stats(user.auth)).streak).toBe(2);
  });

  it('quebra quando a pessoa pula um dia, mas guarda o recorde', async () => {
    const user = await playDays(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-03']);
    ctx.clock.set('2026-10-05T12:00:00-03:00');
    expect(await stats(user.auth)).toMatchObject({ streak: 0, bestStreak: 3 });
  });
});

describe('pontos, precisão e categorias', () => {
  it('soma os pontos totais e os da semana (domingo a sábado)', async () => {
    // 3/10 é sábado; 4/10 é domingo e começa uma semana nova.
    const user = await playDays(['2026-10-03', '2026-10-04'], ONLY_NAME);
    expect(await stats(user.auth)).toMatchObject({ totalPoints: 20, weekPoints: 10 });
  });

  it('calcula a precisão da semana e quanto a pessoa encontra de cada categoria', async () => {
    const user = await playDays(['2026-10-04'], ONLY_NAME);
    const body = await stats(user.auth);

    expect(body.weeklyPrecision).toHaveLength(12);
    expect(body.weeklyPrecision[11]).toEqual({ weekStart: '2026-10-04', precision: 33 });
    expect(body.weeklyPrecision[10].precision).toBeNull();

    expect(body.byCategory).toEqual([
      { category: 'comentario_ruim', found: 0, total: 1, pct: 0 },
      { category: 'condicional_confusa', found: 0, total: 1, pct: 0 },
      { category: 'nome_generico', found: 1, total: 1, pct: 100 },
    ]);
  });

  it('mostra a atividade dos últimos 105 dias terminando hoje', async () => {
    const user = await playDays(['2026-10-03']);
    ctx.clock.set('2026-10-04T12:00:00-03:00');
    const { activity } = await stats(user.auth);
    expect(activity).toHaveLength(105);
    expect(activity[104]).toEqual({ date: '2026-10-04', count: 0 });
    expect(activity[103]).toEqual({ date: '2026-10-03', count: 1 });
  });

  it('começa zerado para quem nunca jogou', async () => {
    const user = await registerUser(ctx.app);
    expect(await stats(user.auth)).toMatchObject({
      totalPoints: 0,
      weekPoints: 0,
      streak: 0,
      bestStreak: 0,
      challengesDone: 0,
      byCategory: [],
    });
  });
});

describe('histórico', () => {
  it('lista do mais recente ao mais antigo, com paginação', async () => {
    const user = await playDays(['2026-10-02', '2026-10-03', '2026-10-04'], ONLY_NAME);
    const first = await ctx.app.inject({ method: 'GET', url: '/api/me/history?limit=2', headers: user.auth });
    const page1 = first.json();
    expect(page1.items.map((i: { date: string }) => i.date)).toEqual(['2026-10-04', '2026-10-03']);
    expect(page1.items[0]).toMatchObject({ found: 1, total: 3, points: 10, format: 'SCRIPT' });
    expect(page1.nextCursor).toEqual(expect.any(String));

    const second = await ctx.app.inject({
      method: 'GET',
      url: `/api/me/history?limit=2&cursor=${page1.nextCursor}`,
      headers: user.auth,
    });
    expect(second.json().items.map((i: { date: string }) => i.date)).toEqual(['2026-10-02']);
    expect(second.json().nextCursor).toBeNull();
  });
});
