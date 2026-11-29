import { describe, expect, it } from 'vitest';
import { challengeInput, publishChallenge, registerAdmin, registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

const createChallenge = (auth: Record<string, string>, overrides: Record<string, unknown> = {}) =>
  ctx.app.inject({ method: 'POST', url: '/api/admin/challenges', headers: auth, payload: challengeInput(overrides) });

describe('permissões', () => {
  it('recusa usuário comum e visitante nas rotas de admin', async () => {
    const user = await registerUser(ctx.app);
    const asUser = await ctx.app.inject({ method: 'GET', url: '/api/admin/challenges', headers: user.auth });
    expect(asUser.statusCode).toBe(403);
    expect(asUser.json().error.code).toBe('FORBIDDEN');

    const anonymous = await ctx.app.inject({ method: 'GET', url: '/api/admin/users' });
    expect(anonymous.statusCode).toBe(401);
  });
});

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

  it('bloqueia mudar código ou gabarito e excluir depois que alguém jogou, mas deixa arquivar', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const id = await publishChallenge(ctx.app, admin.auth);
    await ctx.app.inject({
      method: 'POST',
      url: `/api/challenges/${id}/submissions`,
      headers: user.auth,
      payload: { marks: [{ line: 1, category: 'nome_generico' }] },
    });

    const edit = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/challenges/${id}`,
      headers: admin.auth,
      payload: { code: 'print(1)\nprint(2)\nprint(3)\nprint(4)\nprint(5)' },
    });
    expect(edit.statusCode).toBe(409);
    expect(edit.json().error.code).toBe('CHALLENGE_IN_USE');

    const titleOnly = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/challenges/${id}`,
      headers: admin.auth,
      payload: { title: 'Só o título' },
    });
    expect(titleOnly.statusCode).toBe(200);

    const del = await ctx.app.inject({ method: 'DELETE', url: `/api/admin/challenges/${id}`, headers: admin.auth });
    expect(del.statusCode).toBe(409);

    const archived = await ctx.app.inject({
      method: 'POST',
      url: `/api/admin/challenges/${id}/archive`,
      headers: admin.auth,
    });
    expect(archived.json().status).toBe('ARCHIVED');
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

describe('calendário', () => {
  it('define os desafios de uma data na ordem escolhida, e é isso que os usuários recebem', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const a = await publishChallenge(ctx.app, admin.auth, { title: 'A' });
    const b = await publishChallenge(ctx.app, admin.auth, { title: 'B' });

    const put = await ctx.app.inject({
      method: 'PUT',
      url: '/api/admin/daily/2026-10-04',
      headers: admin.auth,
      payload: { challengeIds: [b, a] },
    });
    expect(put.statusCode).toBe(200);

    const daily = await ctx.app.inject({ method: 'GET', url: '/api/daily', headers: user.auth });
    expect(daily.json().challenges.map((c: { title: string }) => c.title)).toEqual(['B', 'A']);
  });

  it('recusa desafio não publicado, data inválida e mudança depois que alguém jogou', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const draft = (await createChallenge(admin.auth)).json().id;
    const pub = await publishChallenge(ctx.app, admin.auth);

    const notPublished = await ctx.app.inject({
      method: 'PUT',
      url: '/api/admin/daily/2026-10-04',
      headers: admin.auth,
      payload: { challengeIds: [draft] },
    });
    expect(notPublished.statusCode).toBe(400);

    const badDate = await ctx.app.inject({
      method: 'PUT',
      url: '/api/admin/daily/04-10-2026',
      headers: admin.auth,
      payload: { challengeIds: [pub] },
    });
    expect(badDate.statusCode).toBe(400);
    expect(badDate.json().error.code).toBe('INVALID_DATE');

    await ctx.app.inject({
      method: 'POST',
      url: `/api/challenges/${pub}/submissions`,
      headers: user.auth,
      payload: { marks: [{ line: 1, category: 'nome_generico' }] },
    });
    const afterPlay = await ctx.app.inject({
      method: 'PUT',
      url: '/api/admin/daily/2026-10-04',
      headers: admin.auth,
      payload: { challengeIds: [pub] },
    });
    expect(afterPlay.statusCode).toBe(409);
  });

  it('lista os usuários', async () => {
    const admin = await registerAdmin(ctx.app);
    await registerUser(ctx.app, { email: 'aluno@exemplo.com' });
    const res = await ctx.app.inject({ method: 'GET', url: '/api/admin/users', headers: admin.auth });
    expect(res.statusCode).toBe(200);
    const emails = res.json().items.map((u: { email: string }) => u.email);
    expect(emails).toContain('aluno@exemplo.com');
    expect(res.json().items[0]).not.toHaveProperty('passwordHash');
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

  it('importa um lote já publicado, que entra na fila do desafio diário', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/challenges/import',
      headers: admin.auth,
      payload: {
        publish: true,
        challenges: [challengeInput({ title: 'IA 1', origin: 'IA' }), challengeInput({ title: 'IA 2', origin: 'IA' })],
      },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().count).toBe(2);

    const daily = await ctx.app.inject({ method: 'GET', url: '/api/daily', headers: user.auth });
    expect(daily.json().challenges.map((c: { title: string }) => c.title)).toEqual(['IA 1', 'IA 2']);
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
  const play = (auth: Record<string, string>, id: string) =>
    ctx.app.inject({
      method: 'POST',
      url: `/api/challenges/${id}/submissions`,
      headers: auth,
      payload: { marks: [{ line: 1, category: 'nome_generico' }] },
    });

  it('lista o período com os desafios e quantos envios cada dia teve', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const a = await publishChallenge(ctx.app, admin.auth, { title: 'A' });
    const b = await publishChallenge(ctx.app, admin.auth, { title: 'B' });
    const c = await publishChallenge(ctx.app, admin.auth, { title: 'C' });
    await putDaily(admin.auth, '2026-10-04', [a, b]);
    await putDaily(admin.auth, '2026-10-06', [c]);
    await play(user.auth, a);

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/admin/daily?from=2026-10-01&to=2026-10-31',
      headers: admin.auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().days).toEqual([
      {
        date: '2026-10-04',
        submissionCount: 1,
        challenges: [
          { position: 1, id: a, title: 'A', status: 'PUBLISHED' },
          { position: 2, id: b, title: 'B', status: 'PUBLISHED' },
        ],
      },
      { date: '2026-10-06', submissionCount: 0, challenges: [{ position: 1, id: c, title: 'C', status: 'PUBLISHED' }] },
    ]);

    const tooLong = await ctx.app.inject({
      method: 'GET',
      url: '/api/admin/daily?from=2026-01-01&to=2026-12-31',
      headers: admin.auth,
    });
    expect(tooLong.statusCode).toBe(400);
  });

  it('não deixa um desafio cair em dois dias', async () => {
    const admin = await registerAdmin(ctx.app);
    const a = await publishChallenge(ctx.app, admin.auth);
    await putDaily(admin.auth, '2026-10-05', [a]);
    const again = await putDaily(admin.auth, '2026-10-06', [a]);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('CHALLENGE_ALREADY_SCHEDULED');
  });

  it('limpa uma data ainda não jogada, e a API volta a escolher sozinha', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const a = await publishChallenge(ctx.app, admin.auth, { title: 'A' });
    const b = await publishChallenge(ctx.app, admin.auth, { title: 'B' });
    await putDaily(admin.auth, '2026-10-04', [b]);

    const del = await ctx.app.inject({ method: 'DELETE', url: '/api/admin/daily/2026-10-04', headers: admin.auth });
    expect(del.statusCode).toBe(204);
    const daily = await ctx.app.inject({ method: 'GET', url: '/api/daily', headers: user.auth });
    expect(daily.json().challenges.map((c: { id: string }) => c.id)).toEqual([a, b]);

    await play(user.auth, a);
    const played = await ctx.app.inject({ method: 'DELETE', url: '/api/admin/daily/2026-10-04', headers: admin.auth });
    expect(played.statusCode).toBe(409);
  });
});
