import { describe, expect, it } from 'vitest';
import { localizeExplanation } from '../src/lib/explanations.js';
import { publishChallenge, registerAdmin, registerUser, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

const code = (n: number) => `value${n} = ${n}\nprint(value${n})`;

/** Publica um desafio mínimo (3 problemas) com o título dado. */
async function publish(adminAuth: Record<string, string>, title: string) {
  return publishChallenge(ctx.app, adminAuth, {
    title,
    code: `${code(1)}\n${code(2)}\n${code(3)}`,
    cleanCode: code(1),
    fileName: 'x.py',
    answers: [
      {
        line: 1,
        category: 'nome_generico',
        rule: 'ast:nome_variavel',
        explanation: 'The variable name does not describe what it holds.',
      },
      {
        line: 3,
        category: 'nome_generico',
        rule: 'ast:nome_variavel',
        explanation: 'The variable name does not describe what it holds.',
      },
      { line: 5, category: 'codigo_morto', rule: 'ruff:F841', explanation: 'The variable is assigned but never used.' },
    ],
  });
}

async function daily(auth: Record<string, string>) {
  const res = await ctx.app.inject({ method: 'GET', url: '/api/daily', headers: auth });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    premium: boolean;
    bonusAvailable: number;
    challenges: { id: string; title: string; bonus: boolean; position: number; state: string }[];
  };
}

async function submit(auth: Record<string, string>, id: string) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/challenges/${id}/submissions`,
    headers: auth,
    payload: { marks: [{ line: 1, category: 'nome_generico' }] },
  });
}

const goPremium = (auth: Record<string, string>) =>
  ctx.app.inject({ method: 'PUT', url: '/api/me/premium', headers: auth, payload: { plan: 'MONTHLY' } });

describe('desafios extras do premium', () => {
  it('quem não é premium vê só os 2 do dia, e quanto está perdendo', async () => {
    const admin = await registerAdmin(ctx.app);
    for (let i = 1; i <= 6; i += 1) await publish(admin.auth, `Desafio ${i}`);
    const u = await registerUser(ctx.app);
    const d = await daily(u.auth);
    expect(d.premium).toBe(false);
    expect(d.challenges).toHaveLength(2);
    expect(d.challenges.every((c) => !c.bonus)).toBe(true);
    expect(d.bonusAvailable).toBe(2);
  });

  it('o premium ganha 2 extras, que só liberam depois dos do dia', async () => {
    const admin = await registerAdmin(ctx.app);
    for (let i = 1; i <= 6; i += 1) await publish(admin.auth, `Desafio ${i}`);
    const u = await registerUser(ctx.app);
    await goPremium(u.auth);

    const d = await daily(u.auth);
    expect(d.premium).toBe(true);
    expect(d.challenges.map((c) => [c.position, c.bonus, c.state])).toEqual([
      [1, false, 'AVAILABLE'],
      [2, false, 'LOCKED'],
      [3, true, 'LOCKED'],
      [4, true, 'LOCKED'],
    ]);
    // os extras não repetem os do dia
    expect(new Set(d.challenges.map((c) => c.id)).size).toBe(4);

    const [a, b, x, y] = d.challenges;
    const locked = await submit(u.auth, x.id);
    expect(locked.statusCode).toBe(403);
    expect((await submit(u.auth, a.id)).statusCode).toBe(201);
    expect((await submit(u.auth, b.id)).statusCode).toBe(201);
    expect((await submit(u.auth, x.id)).statusCode).toBe(201);
    expect((await submit(u.auth, y.id)).statusCode).toBe(201);

    // depois dos 2 extras, não aparece um terceiro: o teto é por dia
    const after = await daily(u.auth);
    expect(after.challenges).toHaveLength(4);
    expect(after.challenges.every((c) => c.state === 'DONE')).toBe(true);
  });

  it('quem não é premium não consegue abrir um extra', async () => {
    const admin = await registerAdmin(ctx.app);
    for (let i = 1; i <= 6; i += 1) await publish(admin.auth, `Desafio ${i}`);
    const prem = await registerUser(ctx.app);
    await goPremium(prem.auth);
    const bonusId = (await daily(prem.auth)).challenges.find((c) => c.bonus)!.id;

    const free = await registerUser(ctx.app);
    const res = await ctx.app.inject({ method: 'GET', url: `/api/challenges/${bonusId}`, headers: free.auth });
    expect(res.statusCode).toBe(404);
  });

  it('se não sobra desafio, o premium só vê os do dia', async () => {
    const admin = await registerAdmin(ctx.app);
    await publish(admin.auth, 'Único 1');
    await publish(admin.auth, 'Único 2');
    const u = await registerUser(ctx.app);
    await goPremium(u.auth);
    const d = await daily(u.auth);
    expect(d.challenges.filter((c) => c.bonus)).toHaveLength(0);
  });
});

describe('idioma das explicações', () => {
  async function solved() {
    const admin = await registerAdmin(ctx.app);
    const id = await publishChallenge(ctx.app, admin.auth);
    const u = await registerUser(ctx.app);
    const res = await submit(u.auth, id);
    expect(res.statusCode).toBe(201);
    return { u, id, first: res.json() as { lines: { line: number; explanation: string | null }[] } };
  }

  it('mostra em português por padrão', async () => {
    const { first } = await solved();
    const line1 = first.lines.find((l) => l.line === 1)!;
    expect(line1.explanation).toBe('O nome da variável não descreve o que ela guarda.');
  });

  it('volta ao original em inglês quando a pessoa escolhe inglês', async () => {
    const { u, id } = await solved();
    const set = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/preferences',
      headers: u.auth,
      payload: { language: 'en' },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json().language).toBe('en');
    const res = await ctx.app.inject({ method: 'GET', url: `/api/challenges/${id}/result`, headers: u.auth });
    const line1 = (res.json() as { lines: { line: number; explanation: string }[] }).lines.find((l) => l.line === 1)!;
    expect(line1.explanation).toBe('The variable name does not describe what it holds.');
  });

  it('recusa idioma que não existe e corpo vazio', async () => {
    const u = await registerUser(ctx.app);
    const bad = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/preferences',
      headers: u.auth,
      payload: { language: 'fr' },
    });
    expect(bad.statusCode).toBe(400);
    const empty = await ctx.app.inject({ method: 'PATCH', url: '/api/me/preferences', headers: u.auth, payload: {} });
    expect(empty.statusCode).toBe(400);
  });

  it('traduz cada frase de uma explicação com várias regras e mantém o que não conhece', () => {
    const two =
      'Bare `except:` catches everything, even KeyboardInterrupt and SystemExit, and hides the real error. `except ...: pass` silently swallows the error, so failures go unnoticed.';
    expect(localizeExplanation(two, 'pt')).toBe(
      '`except:` sem tipo captura tudo, até KeyboardInterrupt e SystemExit, e esconde o erro real. `except ...: pass` engole o erro em silêncio, e as falhas passam despercebidas.',
    );
    expect(localizeExplanation('Explicação escrita pelo admin.', 'pt')).toBe('Explicação escrita pelo admin.');
    expect(localizeExplanation('The import is never used.', 'en')).toBe('The import is never used.');
    expect(localizeExplanation(null, 'pt')).toBeNull();
  });
});
