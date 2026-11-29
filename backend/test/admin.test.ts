import { describe, expect, it } from 'vitest';
import { challengeInput, publishChallenge, registerAdmin, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

const createChallenge = (auth: Record<string, string>, overrides: Record<string, unknown> = {}) =>
  ctx.app.inject({ method: 'POST', url: '/api/admin/challenges', headers: auth, payload: challengeInput(overrides) });

describe('banco de desafios', () => {
  it('cria como rascunho, mostra o gabarito para o admin e publica', async () => {
    const admin = await registerAdmin(ctx.app);
    const created = await createChallenge(admin.auth, { source: 'codenet', sourceId: 'p02993' });
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body).toMatchObject({ status: 'DRAFT', origin: 'MANUAL', source: 'codenet' });
    expect(body.answers.map((a: { line: number }) => a.line)).toEqual([1, 4, 5]);

    const published = await ctx.app.inject({
      method: 'POST',
      url: `/api/admin/challenges/${body.id}/publish`,
      headers: admin.auth,
    });
    expect(published.json().status).toBe('PUBLISHED');

    const list = await ctx.app.inject({
      method: 'GET',
      url: '/api/admin/challenges?status=PUBLISHED',
      headers: admin.auth,
    });
    expect(list.json().items).toEqual([
      expect.objectContaining({ id: body.id, answerCount: 3, submissionCount: 0, lineCount: 10 }),
    ]);
  });

  it('recusa gabarito com menos de 3 itens, linha fora do código ou linha repetida', async () => {
    const admin = await registerAdmin(ctx.app);
    const base = challengeInput().answers;

    const tooFew = await createChallenge(admin.auth, { answers: base.slice(0, 2) });
    expect(tooFew.statusCode).toBe(400);

    const outOfRange = await createChallenge(admin.auth, { answers: [...base.slice(0, 2), { ...base[2], line: 50 }] });
    expect(outOfRange.statusCode).toBe(400);
    expect(outOfRange.json().error.code).toBe('INVALID_ANSWERS');

    const repeated = await createChallenge(admin.auth, { answers: [...base.slice(0, 2), { ...base[2], line: 1 }] });
    expect(repeated.statusCode).toBe(400);
    expect(repeated.json().error.code).toBe('INVALID_ANSWERS');
  });

  it('edita um rascunho, inclusive o gabarito', async () => {
    const admin = await registerAdmin(ctx.app);
    const id = (await createChallenge(admin.auth)).json().id;
    const answers = challengeInput().answers.map((a) => (a.line === 5 ? { ...a, line: 6 } : a));
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/challenges/${id}`,
      headers: admin.auth,
      payload: { title: 'Título novo', answers },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().title).toBe('Título novo');
    expect(res.json().answers.map((a: { line: number }) => a.line)).toEqual([1, 4, 6]);
  });

  it('exclui um rascunho que nunca foi usado', async () => {
    const admin = await registerAdmin(ctx.app);
    const id = (await createChallenge(admin.auth)).json().id;
    const del = await ctx.app.inject({ method: 'DELETE', url: `/api/admin/challenges/${id}`, headers: admin.auth });
    expect(del.statusCode).toBe(204);
    const get = await ctx.app.inject({ method: 'GET', url: `/api/admin/challenges/${id}`, headers: admin.auth });
    expect(get.statusCode).toBe(404);
  });
});

describe('busca, paginação e importação', () => {
  it('pagina e busca desafios pelo título, sem diferenciar maiúsculas', async () => {
    const admin = await registerAdmin(ctx.app);
    for (const title of ['Somar dígitos', 'Contar vogais', 'Somar lista']) await createChallenge(admin.auth, { title });

    const page1 = await ctx.app.inject({ method: 'GET', url: '/api/admin/challenges?pageSize=2', headers: admin.auth });
    expect(page1.json()).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(page1.json().items).toHaveLength(2);
    const page2 = await ctx.app.inject({
      method: 'GET',
      url: '/api/admin/challenges?pageSize=2&page=2',
      headers: admin.auth,
    });
    expect(page2.json().items).toHaveLength(1);

    const search = await ctx.app.inject({ method: 'GET', url: '/api/admin/challenges?q=SOMAR', headers: admin.auth });
    expect(
      search
        .json()
        .items.map((c: { title: string }) => c.title)
        .sort(),
    ).toEqual(['Somar dígitos', 'Somar lista']);
  });

  it('não importa nada se um desafio do lote for inválido', async () => {
    const admin = await registerAdmin(ctx.app);
    const bad = challengeInput({
      answers: challengeInput().answers.map((a) => ({ ...a, line: a.line === 5 ? 99 : a.line })),
    });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/challenges/import',
      headers: admin.auth,
      payload: { challenges: [challengeInput(), bad] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/^Desafio 2:/);

    const list = await ctx.app.inject({ method: 'GET', url: '/api/admin/challenges', headers: admin.auth });
    expect(list.json().total).toBe(0);
  });
});

describe('calendário', () => {
  const putDaily = (auth: Record<string, string>, date: string, challengeIds: string[]) =>
    ctx.app.inject({ method: 'PUT', url: `/api/admin/daily/${date}`, headers: auth, payload: { challengeIds } });
  it('não deixa um desafio cair em dois dias', async () => {
    const admin = await registerAdmin(ctx.app);
    const a = await publishChallenge(ctx.app, admin.auth);
    await putDaily(admin.auth, '2026-10-05', [a]);
    const again = await putDaily(admin.auth, '2026-10-06', [a]);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('CHALLENGE_ALREADY_SCHEDULED');
  });
});
