import { describe, expect, it } from 'vitest';
import { registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

describe('cadastro', () => {
  it('cria a conta e já devolve um token que dá acesso a /me', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Guilherme', email: 'Gui@Exemplo.com', password: 'senha-segura-123' },
    });
    expect(res.statusCode).toBe(201);
    const { token, user } = res.json();
    expect(user).toMatchObject({ name: 'Guilherme', email: 'gui@exemplo.com', role: 'USER' });
    expect(user).not.toHaveProperty('passwordHash');

    const me = await ctx.app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email: 'gui@exemplo.com' });
  });

  it('recusa e-mail já usado, ignorando maiúsculas', async () => {
    await registerUser(ctx.app, { email: 'repetido@exemplo.com' });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Outra', email: 'REPETIDO@exemplo.com', password: 'senha-segura-123' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('EMAIL_IN_USE');
  });

  it('recusa senha curta e e-mail inválido', async () => {
    const short = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'A', email: 'a@exemplo.com', password: '123' },
    });
    expect(short.statusCode).toBe(400);
    expect(short.json().error.code).toBe('VALIDATION_ERROR');

    const bad = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'A', email: 'nao-e-email', password: 'senha-segura-123' },
    });
    expect(bad.statusCode).toBe(400);
  });
});

describe('login', () => {
  it('entra com e-mail e senha certos', async () => {
    await registerUser(ctx.app, { email: 'login@exemplo.com', password: 'minha-senha-1' });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'LOGIN@exemplo.com', password: 'minha-senha-1' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toEqual(expect.any(String));
    expect(res.json().user.email).toBe('login@exemplo.com');
  });

  it('dá a mesma resposta para senha errada e e-mail inexistente', async () => {
    await registerUser(ctx.app, { email: 'existe@exemplo.com', password: 'minha-senha-1' });
    const wrongPassword = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'existe@exemplo.com', password: 'outra-senha-1' },
    });
    const unknownEmail = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'nao-existe@exemplo.com', password: 'outra-senha-1' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownEmail.json());
  });

  it('recusa token ausente ou inválido', async () => {
    const none = await ctx.app.inject({ method: 'GET', url: '/api/me' });
    expect(none.statusCode).toBe(401);
    const bad = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer abc.def.ghi' },
    });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('UNAUTHORIZED');
  });
});

describe('limite de tentativas', () => {
  const limited = setupTestApp({ AUTH_RATE_LIMIT_MAX: '2' });

  it('bloqueia o login depois de muitas tentativas seguidas', async () => {
    const attempt = () =>
      limited.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'x@exemplo.com', password: 'qualquer-senha' },
      });
    await attempt();
    await attempt();
    const third = await attempt();
    expect(third.statusCode).toBe(429);
    expect(third.json().error.code).toBe('RATE_LIMITED');
  });
});
