import { describe, expect, it } from 'vitest';
import { publishChallenge, registerAdmin, registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

async function setup(published = 3) {
  const admin = await registerAdmin(ctx.app);
  const ids: string[] = [];
  for (let i = 0; i < published; i++) {
    ids.push(await publishChallenge(ctx.app, admin.auth, { title: `Desafio ${i + 1}` }));
  }
  const user = await registerUser(ctx.app);
  return { admin, user, ids };
}

const getDaily = (auth: Record<string, string>) => ctx.app.inject({ method: 'GET', url: '/api/daily', headers: auth });

const submit = (auth: Record<string, string>, id: string, marks: unknown) =>
  ctx.app.inject({ method: 'POST', url: `/api/challenges/${id}/submissions`, headers: auth, payload: { marks } });

describe('desafios do dia', () => {
  it('escolhe 2 desafios publicados, iguais para todo mundo, e só o primeiro começa liberado', async () => {
    const { user, ids } = await setup(3);
    const other = await registerUser(ctx.app);

    const res = await getDaily(user.auth);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.date).toBe('2026-10-04');
    expect(body.challenges.map((c: { id: string }) => c.id)).toEqual([ids[0], ids[1]]);
    expect(body.challenges.map((c: { state: string }) => c.state)).toEqual(['AVAILABLE', 'LOCKED']);
    expect(body.challenges[0]).toMatchObject({ position: 1, lineCount: 10, problemCount: 3, points: null });

    const otherDaily = await getDaily(other.auth);
    expect(otherDaily.json().challenges.map((c: { id: string }) => c.id)).toEqual([ids[0], ids[1]]);
  });

  it('não repete desafios já usados no dia seguinte', async () => {
    const { user, ids } = await setup(3);
    await getDaily(user.auth);
    ctx.clock.set('2026-10-05T12:00:00-03:00');
    const next = await getDaily(user.auth);
    expect(next.json().challenges[0].id).toBe(ids[2]);
  });

  it('quando os desafios novos acabam, o dia vem com menos desafios em vez de repetir um já jogado', async () => {
    const { user, ids } = await setup(3);
    await getDaily(user.auth); // 4/10: desafios 1 e 2

    ctx.clock.set('2026-10-05T12:00:00-03:00');
    const day2 = (await getDaily(user.auth)).json();
    expect(day2.challenges.map((c: { id: string }) => c.id)).toEqual([ids[2]]);
    expect(day2.challenges[0].state).toBe('AVAILABLE');

    ctx.clock.set('2026-10-06T12:00:00-03:00');
    expect((await getDaily(user.auth)).json().challenges).toEqual([]);
  });

  it('usa o fuso de Brasília para virar o dia', async () => {
    const { user } = await setup(1);
    ctx.clock.set('2026-10-05T01:30:00Z'); // ainda 4/10, 22h30 em Brasília
    expect((await getDaily(user.auth)).json().date).toBe('2026-10-04');
  });

  it('mostra o código sem gabarito e bloqueia o desafio 2 até o 1 ser enviado', async () => {
    const { user, ids } = await setup(2);
    await getDaily(user.auth);

    const first = await ctx.app.inject({ method: 'GET', url: `/api/challenges/${ids[0]}`, headers: user.auth });
    expect(first.statusCode).toBe(200);
    expect(first.json().code).toContain('S = input()');
    expect(first.json()).not.toHaveProperty('answers');
    expect(first.json()).not.toHaveProperty('cleanCode');

    const second = await ctx.app.inject({ method: 'GET', url: `/api/challenges/${ids[1]}`, headers: user.auth });
    expect(second.statusCode).toBe(403);
    expect(second.json().error.code).toBe('CHALLENGE_LOCKED');
    expect((await submit(user.auth, ids[1], [{ line: 1, category: 'nome_generico' }])).statusCode).toBe(403);

    await submit(user.auth, ids[0], [{ line: 1, category: 'nome_generico' }]);
    const after = await getDaily(user.auth);
    expect(after.json().challenges.map((c: { state: string }) => c.state)).toEqual(['DONE', 'AVAILABLE']);
  });

  it('não mostra desafio que não é de hoje', async () => {
    const { user, ids } = await setup(3);
    await getDaily(user.auth);
    const res = await ctx.app.inject({ method: 'GET', url: `/api/challenges/${ids[2]}`, headers: user.auth });
    expect(res.statusCode).toBe(404);
  });
});

describe('envio da revisão', () => {
  it('corrige linha a linha: acerto, categoria errada, linha sem problema e o que passou batido', async () => {
    const { user, ids } = await setup(1);
    const res = await submit(user.auth, ids[0], [
      { line: 1, category: 'nome_generico' }, // acerto
      { line: 5, category: 'magic_values' }, // linha certa, categoria errada
      { line: 7, category: 'codigo_morto' }, // linha sem problema
    ]);
    expect(res.statusCode).toBe(201);
    const result = res.json();
    expect(result).toMatchObject({ hits: 1, wrong: 2, missed: 1, total: 3, points: 0 });
    expect(result.cleanCode).not.toContain('# print(hikaku)');
    expect(result.lines).toEqual([
      expect.objectContaining({
        line: 1,
        status: 'HIT',
        markedCategory: 'nome_generico',
        correctCategory: 'nome_generico',
      }),
      expect.objectContaining({
        line: 4,
        status: 'MISSED',
        markedCategory: null,
        correctCategory: 'comentario_ruim',
        rule: 'ruff:ERA001',
      }),
      expect.objectContaining({
        line: 5,
        status: 'WRONG',
        markedCategory: 'magic_values',
        correctCategory: 'condicional_confusa',
      }),
      expect.objectContaining({
        line: 7,
        status: 'WRONG',
        markedCategory: 'codigo_morto',
        correctCategory: null,
        explanation: null,
      }),
    ]);
  });

  it('dá 30 pontos para uma revisão perfeita e mostra os pontos no dia', async () => {
    const { user, ids } = await setup(1);
    const res = await submit(user.auth, ids[0], [
      { line: 1, category: 'nome_generico' },
      { line: 4, category: 'comentario_ruim' },
      { line: 5, category: 'condicional_confusa' },
    ]);
    expect(res.json()).toMatchObject({ hits: 3, wrong: 0, missed: 0, points: 30 });
    expect((await getDaily(user.auth)).json().challenges[0]).toMatchObject({ state: 'DONE', points: 30 });
  });

  it('recusa linha inexistente, linha repetida e categoria inválida', async () => {
    const { user, ids } = await setup(1);
    const outOfRange = await submit(user.auth, ids[0], [{ line: 99, category: 'nome_generico' }]);
    expect(outOfRange.statusCode).toBe(400);
    expect(outOfRange.json().error.code).toBe('INVALID_MARKS');

    const repeated = await submit(user.auth, ids[0], [
      { line: 1, category: 'nome_generico' },
      { line: 1, category: 'comentario_ruim' },
    ]);
    expect(repeated.statusCode).toBe(400);

    const badCategory = await submit(user.auth, ids[0], [{ line: 1, category: 'bug' }]);
    expect(badCategory.statusCode).toBe(400);
    expect(badCategory.json().error.code).toBe('VALIDATION_ERROR');

    const empty = await submit(user.auth, ids[0], []);
    expect(empty.statusCode).toBe(400);
  });

  it('aceita um envio só por desafio e deixa reabrir a correção depois', async () => {
    const { user, ids } = await setup(1);
    await submit(user.auth, ids[0], [{ line: 1, category: 'nome_generico' }]);
    const again = await submit(user.auth, ids[0], [{ line: 4, category: 'comentario_ruim' }]);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ALREADY_SUBMITTED');

    ctx.clock.set('2026-10-10T12:00:00-03:00');
    const result = await ctx.app.inject({ method: 'GET', url: `/api/challenges/${ids[0]}/result`, headers: user.auth });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({ hits: 1, points: 10, date: '2026-10-04' });
  });

  it('não mostra a correção de quem ainda não enviou', async () => {
    const { user, ids } = await setup(1);
    const res = await ctx.app.inject({ method: 'GET', url: `/api/challenges/${ids[0]}/result`, headers: user.auth });
    expect(res.statusCode).toBe(404);
  });
});
