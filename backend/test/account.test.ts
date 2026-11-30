import { describe, expect, it } from 'vitest';
import { registerAdmin, registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

describe('conta', () => {
  it('altera nome e e-mail', async () => {
    const u = await registerUser(ctx.app);
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: u.auth,
      payload: { name: 'Novo Nome', email: 'Novo@Exemplo.com' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: 'Novo Nome', email: 'novo@exemplo.com' });
  });

  it('não deixa trocar para um e-mail de outra pessoa', async () => {
    const a = await registerUser(ctx.app);
    const b = await registerUser(ctx.app);
    const res = await ctx.app.inject({ method: 'PATCH', url: '/api/me', headers: b.auth, payload: { email: a.email } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('EMAIL_IN_USE');
  });

  it('troca a senha só com a senha atual certa, e a nova passa a valer no login', async () => {
    const u = await registerUser(ctx.app, { password: 'senha-antiga-1' });
    const wrong = await ctx.app.inject({
      method: 'PUT',
      url: '/api/me/password',
      headers: u.auth,
      payload: { currentPassword: 'nao-e-essa', newPassword: 'senha-nova-123' },
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe('INVALID_PASSWORD');

    const ok = await ctx.app.inject({
      method: 'PUT',
      url: '/api/me/password',
      headers: u.auth,
      payload: { currentPassword: 'senha-antiga-1', newPassword: 'senha-nova-123' },
    });
    expect(ok.statusCode).toBe(200);

    // o token antigo deixa de valer (outros aparelhos saem); o novo, devolvido na troca, continua valendo
    const oldToken = await ctx.app.inject({ method: 'GET', url: '/api/me', headers: u.auth });
    expect(oldToken.statusCode).toBe(401);
    const newToken = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: `Bearer ${ok.json().token}` },
    });
    expect(newToken.statusCode).toBe(200);

    const oldLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: u.email, password: 'senha-antiga-1' },
    });
    const newLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: u.email, password: 'senha-nova-123' },
    });
    expect(oldLogin.statusCode).toBe(401);
    expect(newLogin.statusCode).toBe(200);
  });

  it('exclui a conta com a senha certa e o token deixa de valer', async () => {
    const u = await registerUser(ctx.app);
    const wrong = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: u.auth,
      payload: { password: 'errada-123' },
    });
    expect(wrong.statusCode).toBe(400);

    const res = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: u.auth,
      payload: { password: u.password },
    });
    expect(res.statusCode).toBe(204);

    const me = await ctx.app.inject({ method: 'GET', url: '/api/me', headers: u.auth });
    expect(me.statusCode).toBe(401);
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: u.email, password: u.password },
    });
    expect(login.statusCode).toBe(401);
  });

  it('não deixa o único administrador excluir a própria conta', async () => {
    const admin = await registerAdmin(ctx.app);
    const sozinho = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: admin.auth,
      payload: { password: admin.password },
    });
    expect(sozinho.statusCode).toBe(409);
    expect(sozinho.json().error.code).toBe('LAST_ADMIN');

    await registerAdmin(ctx.app);
    const comOutro = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: admin.auth,
      payload: { password: admin.password },
    });
    expect(comOutro.statusCode).toBe(204);
  });
});
