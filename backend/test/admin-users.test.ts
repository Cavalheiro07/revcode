import { describe, expect, it } from 'vitest';
import { publishChallenge, registerAdmin, registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

const playFirstLine = (auth: Record<string, string>, id: string) =>
  ctx.app.inject({
    method: 'POST',
    url: `/api/challenges/${id}/submissions`,
    headers: auth,
    payload: { marks: [{ line: 1, category: 'nome_generico' }] },
  });

describe('usuários (admin)', () => {
  it('busca por nome ou e-mail, filtra por papel e pagina', async () => {
    const admin = await registerAdmin(ctx.app);
    await registerUser(ctx.app, { name: 'Maria Souza', email: 'maria@exemplo.com' });
    await registerUser(ctx.app, { name: 'João', email: 'joao.souza@exemplo.com' });
    await registerUser(ctx.app, { name: 'Ana', email: 'ana@exemplo.com' });

    const search = await ctx.app.inject({ method: 'GET', url: '/api/admin/users?q=SOUZA', headers: admin.auth });
    expect(search.json().total).toBe(2);

    const admins = await ctx.app.inject({ method: 'GET', url: '/api/admin/users?role=ADMIN', headers: admin.auth });
    expect(admins.json().items.map((u: { id: string }) => u.id)).toEqual([admin.user.id]);

    const page = await ctx.app.inject({
      method: 'GET',
      url: '/api/admin/users?pageSize=3&page=2',
      headers: admin.auth,
    });
    expect(page.json()).toMatchObject({ total: 4, page: 2 });
    expect(page.json().items).toHaveLength(1);
  });

  it('mostra o resumo de um usuário', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const id = await publishChallenge(ctx.app, admin.auth);
    await playFirstLine(user.auth, id);

    const res = await ctx.app.inject({ method: 'GET', url: `/api/admin/users/${user.user.id}`, headers: admin.auth });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      submissionCount: 1,
      totalPoints: 10,
      precision: 33,
      lastPlayedAt: '2026-10-04',
    });
    expect(res.json()).not.toHaveProperty('passwordHash');

    const missing = await ctx.app.inject({ method: 'GET', url: '/api/admin/users/nao-existe', headers: admin.auth });
    expect(missing.statusCode).toBe(404);
  });

  it('edita nome, e-mail e papel, e o novo admin já acessa o painel', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const other = await registerUser(ctx.app);

    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${user.user.id}`,
      headers: admin.auth,
      payload: { name: 'Nome Novo', role: 'ADMIN' },
    });
    expect(res.json()).toMatchObject({ name: 'Nome Novo', role: 'ADMIN' });
    const asNewAdmin = await ctx.app.inject({ method: 'GET', url: '/api/admin/overview', headers: user.auth });
    expect(asNewAdmin.statusCode).toBe(200);

    const taken = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${user.user.id}`,
      headers: admin.auth,
      payload: { email: other.email },
    });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().error.code).toBe('EMAIL_IN_USE');
  });

  it('não deixa o sistema sem administrador', async () => {
    const admin = await registerAdmin(ctx.app);
    const demote = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${admin.user.id}`,
      headers: admin.auth,
      payload: { role: 'USER' },
    });
    expect(demote.statusCode).toBe(409);
    expect(demote.json().error.code).toBe('LAST_ADMIN');

    const second = await registerAdmin(ctx.app);
    const ok = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${admin.user.id}`,
      headers: second.auth,
      payload: { role: 'USER' },
    });
    expect(ok.json().role).toBe('USER');
  });

  it('redefine a senha de um usuário', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const res = await ctx.app.inject({
      method: 'PUT',
      url: `/api/admin/users/${user.user.id}/password`,
      headers: admin.auth,
      payload: { newPassword: 'senha-nova-123' },
    });
    expect(res.statusCode).toBe(204);
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: user.email, password: 'senha-nova-123' },
    });
    expect(login.statusCode).toBe(200);
  });

  it('exclui um usuário, mas não a própria conta por aqui', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);

    const self = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${admin.user.id}`,
      headers: admin.auth,
    });
    expect(self.statusCode).toBe(400);

    const del = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${user.user.id}`,
      headers: admin.auth,
    });
    expect(del.statusCode).toBe(204);
    const me = await ctx.app.inject({ method: 'GET', url: '/api/me', headers: user.auth });
    expect(me.statusCode).toBe(401);
  });

  it('recusa usuário comum', async () => {
    const user = await registerUser(ctx.app);
    const res = await ctx.app.inject({ method: 'GET', url: `/api/admin/users/${user.user.id}`, headers: user.auth });
    expect(res.statusCode).toBe(403);
  });
});

describe('painel geral', () => {
  it('conta usuários, desafios por situação, envios e dias de estoque', async () => {
    const admin = await registerAdmin(ctx.app);
    const user = await registerUser(ctx.app);
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await publishChallenge(ctx.app, admin.auth, { title: `D${i}` }));
    await playFirstLine(user.auth, ids[0]);

    const res = await ctx.app.inject({ method: 'GET', url: '/api/admin/overview', headers: admin.auth });
    expect(res.json()).toEqual({
      users: 2,
      admins: 1,
      challenges: { DRAFT: 0, PUBLISHED: 5, ARCHIVED: 0 },
      submissions: 1,
      submissionsToday: 1,
      unusedPublished: 3,
      daysOfStock: 1,
    });
  });
});
